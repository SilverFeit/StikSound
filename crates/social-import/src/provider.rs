use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use url::Url;

use crate::dns_guard::build_dns_pinned_client;
use crate::error::{ImportProgressEvent, SocialImportError, SocialPlatform, SocialVideoMetadata};
use crate::process::{configure_isolated_command, kill_child_tree, scrub_log_line};
use crate::url_resolver::{resolve_short_link, ResolvedSocialUrl};
use crate::workspace::{JobState, JobWorkspace, MAX_SOURCE_VIDEO_BYTES};

/// Maximum downloaded size for a public Instagram photo fallback (15 MiB).
pub const MAX_SOCIAL_IMAGE_BYTES: usize = 15 * 1024 * 1024;
const MAX_OG_HTML_BYTES: usize = 2 * 1024 * 1024;

/// Sniffs video container magic bytes independently of filename extension.
/// Excludes audio-only MP4 brands (`M4A `, `M4B `, `M4P `).
pub fn sniff_video_container(header: &[u8]) -> Option<&'static str> {
    if header.len() < 12 {
        return None;
    }
    let box_tag = &header[4..8];
    if box_tag == b"ftyp" {
        let brand = &header[8..12];
        if brand == b"M4A " || brand == b"M4B " || brand == b"M4P " {
            return None;
        }
        return if brand == b"qt  " { Some("mov") } else { Some("mp4") };
    }
    if matches!(box_tag, b"moov" | b"mdat" | b"wide" | b"free") {
        return Some("mov");
    }
    if header[0] == 0x1a && header[1] == 0x45 && header[2] == 0xdf && header[3] == 0xa3 {
        return Some("webm");
    }
    None
}

#[derive(Debug, Clone)]
pub struct RetrievedMedia {
    pub source_path: PathBuf,
    pub container: String,
    pub size_bytes: u64,
    pub metadata: SocialVideoMetadata,
    pub download_duration_ms: u64,
}

#[derive(Debug, Clone)]
pub struct RetrievedSocialImage {
    pub bytes: Vec<u8>,
    pub file_name: String,
    pub metadata: SocialVideoMetadata,
}

/// Sniffs image container magic bytes independently of filename extension or Content-Type.
pub fn sniff_image_extension(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("jpg");
    }
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Some("png");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("webp");
    }
    None
}

fn decode_basic_html_entities(raw: &str) -> String {
    raw.replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#x27;", "'")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
}

/// Extracts `content="..."` from an HTML `<meta property="<property>" ...>` tag.
pub fn extract_og_meta_content(html: &str, property: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let prop_lower = property.to_ascii_lowercase();
    let mut cursor = 0usize;
    while let Some(rel_start) = lower[cursor..].find("<meta") {
        let tag_start = cursor + rel_start;
        let tag_end = match lower[tag_start..].find('>') {
            Some(rel_end) => tag_start + rel_end + 1,
            None => break,
        };
        let tag_orig = &html[tag_start..tag_end];
        let tag_low = &lower[tag_start..tag_end];
        let double_pat = format!("property=\"{prop_lower}\"");
        let single_pat = format!("property='{prop_lower}'");
        if tag_low.contains(&double_pat) || tag_low.contains(&single_pat) {
            if let Some(content_rel) = tag_low.find("content=") {
                let val_start = content_rel + "content=".len();
                let rest = &tag_orig[val_start..];
                let quote = rest.as_bytes().first().copied();
                if matches!(quote, Some(b'"') | Some(b'\'')) {
                    let q = quote.unwrap() as char;
                    if let Some(end_q) = rest[1..].find(q) {
                        let raw_val = &rest[1..1 + end_q];
                        let decoded = decode_basic_html_entities(raw_val.trim());
                        if !decoded.is_empty() {
                            return Some(decoded);
                        }
                    }
                }
            }
        }
        cursor = tag_end;
    }
    None
}

/// Validates that an extracted Instagram `og:image` URL is strictly HTTPS on a trusted Meta/IG CDN host.
pub fn is_allowed_instagram_image_url(raw: &str) -> bool {
    let Ok(parsed) = Url::parse(raw.trim()) else {
        return false;
    };
    if parsed.scheme() != "https" {
        return false;
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return false;
    }
    if let Some(port) = parsed.port() {
        if port != 443 {
            return false;
        }
    }
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let h = host.to_ascii_lowercase();
    if h.parse::<std::net::IpAddr>().is_ok() {
        return false;
    }
    h == "instagram.com"
        || h.ends_with(".instagram.com")
        || h.ends_with(".cdninstagram.com")
        || h.ends_with(".fbcdn.net")
}

/// Fallback for public Instagram photo posts (including photo+music posts where Instagram
/// does not expose licensed audio to unauthenticated clients). Downloads the public `og:image`
/// through the SSRF-hardened DNS-pinned client with zero cookies.
pub async fn retrieve_instagram_public_photo(
    initial_url: &ResolvedSocialUrl,
) -> Result<RetrievedSocialImage, SocialImportError> {
    if initial_url.platform != SocialPlatform::Instagram {
        return Err(SocialImportError::UnsupportedResource(
            "Photo fallback is only supported for public Instagram posts".to_string(),
        ));
    }

    let resolved = resolve_short_link(initial_url).await?;
    let client = build_dns_pinned_client(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        Duration::from_secs(12),
    )
    .map_err(|e| {
        SocialImportError::RemoteUnavailable(format!("Failed to initialize HTTP client: {e}"))
    })?;

    let page_resp = client
        .get(&resolved.canonical_url)
        .header(reqwest::header::ACCEPT, "text/html,application/xhtml+xml")
        .send()
        .await
        .map_err(|e| {
            SocialImportError::RemoteUnavailable(format!("Failed to fetch Instagram post page: {e}"))
        })?;

    if !page_resp.status().is_success() {
        return Err(SocialImportError::UnsupportedResource(format!(
            "Instagram post page returned HTTP {}",
            page_resp.status().as_u16()
        )));
    }

    let html_bytes = page_resp.bytes().await.map_err(|e| {
        SocialImportError::RemoteUnavailable(format!("Failed reading Instagram post page: {e}"))
    })?;
    let capped_len = html_bytes.len().min(MAX_OG_HTML_BYTES);
    let html = String::from_utf8_lossy(&html_bytes[..capped_len]);

    let og_image = extract_og_meta_content(&html, "og:image").ok_or_else(|| {
        SocialImportError::UnsupportedResource(
            "Instagram post does not expose a public image".to_string(),
        )
    })?;
    if !is_allowed_instagram_image_url(&og_image) {
        return Err(SocialImportError::UrlRejected(
            "Instagram image URL failed host allowlist check".to_string(),
        ));
    }

    let img_client =
        build_dns_pinned_client("Mozilla/5.0", Duration::from_secs(15)).map_err(|e| {
            SocialImportError::RemoteUnavailable(format!("Failed to initialize image client: {e}"))
        })?;
    let img_resp = img_client
        .get(&og_image)
        .send()
        .await
        .map_err(|e| {
            SocialImportError::RemoteUnavailable(format!("Failed to download Instagram photo: {e}"))
        })?;

    if !img_resp.status().is_success() {
        return Err(SocialImportError::RemoteUnavailable(format!(
            "Instagram photo CDN returned HTTP {}",
            img_resp.status().as_u16()
        )));
    }
    if let Some(len) = img_resp.content_length() {
        if len as usize > MAX_SOCIAL_IMAGE_BYTES {
            return Err(SocialImportError::FileTooLarge(
                "Instagram photo exceeds 15 MiB size limit".to_string(),
            ));
        }
    }

    let bytes = img_resp
        .bytes()
        .await
        .map_err(|e| {
            SocialImportError::RemoteUnavailable(format!("Failed reading Instagram photo bytes: {e}"))
        })?
        .to_vec();

    if bytes.is_empty() {
        return Err(SocialImportError::UnsupportedResource(
            "Downloaded Instagram photo was empty".to_string(),
        ));
    }
    if bytes.len() > MAX_SOCIAL_IMAGE_BYTES {
        return Err(SocialImportError::FileTooLarge(
            "Instagram photo exceeds 15 MiB size limit".to_string(),
        ));
    }

    let ext = sniff_image_extension(&bytes).ok_or_else(|| {
        SocialImportError::UnsupportedResource(
            "Downloaded Instagram asset is not a supported image (JPEG, PNG, or WebP)".to_string(),
        )
    })?;

    let title = extract_og_meta_content(&html, "og:title");
    let safe_id = resolved
        .resource_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(40)
        .collect::<String>();
    let file_name = if safe_id.is_empty() {
        format!("instagram-photo.{ext}")
    } else {
        format!("instagram-{safe_id}.{ext}")
    };

    Ok(RetrievedSocialImage {
        bytes,
        file_name,
        metadata: SocialVideoMetadata {
            platform: SocialPlatform::Instagram,
            original_url: Some(initial_url.original_url.clone()),
            resolved_url: Some(resolved.canonical_url),
            video_id: Some(resolved.resource_id),
            author: None,
            title,
            thumbnail_url: Some(og_image),
            duration_ms: None,
            width: None,
            height: None,
            fps: None,
            video_codec: None,
            has_audio: Some(false),
            audio_codec: None,
            available_heights: vec![],
        },
    })
}

/// Streams a local `.mp4`, `.mov`, or `.webm` file into the isolated ephemeral workspace
/// while validating magic bytes and enforcing the 100 MiB ceiling.
pub async fn retrieve_local_video(
    input_path: &Path,
    workspace: &JobWorkspace,
    cancel: Arc<AtomicBool>,
    mut on_progress: impl FnMut(ImportProgressEvent) + Send,
) -> Result<RetrievedMedia, SocialImportError> {
    let started = Instant::now();
    let meta = tokio::fs::metadata(input_path).await.map_err(|e| {
        SocialImportError::UnsupportedVideo(format!("Could not read local video file: {e}"))
    })?;
    if !meta.is_file() {
        return Err(SocialImportError::UnsupportedVideo(
            "Selected path is not a regular file".to_string(),
        ));
    }
    if meta.len() == 0 {
        return Err(SocialImportError::UnsupportedVideo(
            "Selected video file is empty".to_string(),
        ));
    }
    if meta.len() > MAX_SOURCE_VIDEO_BYTES {
        return Err(SocialImportError::FileTooLarge(
            "Video exceeds 100 MiB size limit".to_string(),
        ));
    }

    let mut src = tokio::fs::File::open(input_path).await.map_err(|e| {
        SocialImportError::UnsupportedVideo(format!("Could not open local video: {e}"))
    })?;

    let mut header = [0u8; 32];
    let n_hdr = src.read(&mut header).await.map_err(|e| {
        SocialImportError::UnsupportedVideo(format!("Could not read video header: {e}"))
    })?;
    let container = sniff_video_container(&header[..n_hdr]).ok_or_else(|| {
        SocialImportError::UnsupportedVideo(
            "Unrecognized video container bytes (expected MP4, MOV, or WebM)".to_string(),
        )
    })?;

    let dest_path = workspace.source_dir.join(format!("source.{container}"));
    workspace.persist_state(
        JobState::Downloading,
        Some(format!("source/source.{container}")),
        0,
    )?;

    let mut dst = tokio::fs::File::create(&dest_path)
        .await
        .map_err(|e| SocialImportError::Internal(format!("Create temp video: {e}")))?;
    dst.write_all(&header[..n_hdr])
        .await
        .map_err(|e| SocialImportError::Internal(format!("Write temp video: {e}")))?;

    let mut copied = n_hdr as u64;
    let total = meta.len();
    let mut buf = vec![0u8; 64 * 1024];

    loop {
        if cancel.load(Ordering::Relaxed) {
            drop(dst);
            let _ = tokio::fs::remove_file(&dest_path).await;
            return Err(SocialImportError::Cancelled("Local import cancelled".to_string()));
        }
        let n = src
            .read(&mut buf)
            .await
            .map_err(|e| SocialImportError::UnsupportedVideo(format!("Read error: {e}")))?;
        if n == 0 {
            break;
        }
        copied = copied.saturating_add(n as u64);
        if copied > MAX_SOURCE_VIDEO_BYTES {
            drop(dst);
            let _ = tokio::fs::remove_file(&dest_path).await;
            return Err(SocialImportError::FileTooLarge(
                "Video stream exceeded 100 MiB limit".to_string(),
            ));
        }
        dst.write_all(&buf[..n])
            .await
            .map_err(|e| SocialImportError::Internal(format!("Write error: {e}")))?;
        on_progress(ImportProgressEvent {
            job_id: workspace.job_id.clone(),
            state: "DOWNLOADING".to_string(),
            downloaded_bytes: copied,
            total_bytes: Some(total),
            percent: Some(((copied as f64 / total.max(1) as f64) * 100.0) as f32),
            eta_seconds: None,
            message: Some("Copying video into isolated workspace".to_string()),
        });
    }
    dst.flush()
        .await
        .map_err(|e| SocialImportError::Internal(format!("Flush error: {e}")))?;

    let title = input_path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(|s| s.chars().take(120).collect());

    workspace.persist_state(
        JobState::Validating,
        Some(format!("source/source.{container}")),
        copied,
    )?;

    Ok(RetrievedMedia {
        source_path: dest_path,
        container: container.to_string(),
        size_bytes: copied,
        metadata: SocialVideoMetadata {
            platform: SocialPlatform::Local,
            original_url: None,
            resolved_url: None,
            video_id: None,
            author: None,
            title,
            thumbnail_url: None,
            duration_ms: None,
            width: None,
            height: None,
            fps: None,
            video_codec: None,
            has_audio: None,
            audio_codec: None,
            available_heights: vec![],
        },
        download_duration_ms: started.elapsed().as_millis() as u64,
    })
}

/// Parses sanitized yt-dlp JSON metadata into `SocialVideoMetadata`.
pub fn parse_ytdlp_metadata_json(
    raw_json: &str,
    platform: SocialPlatform,
    original_url: &str,
) -> Result<SocialVideoMetadata, SocialImportError> {
    let v: serde_json::Value = serde_json::from_str(raw_json)
        .map_err(|e| SocialImportError::RemoteUnavailable(format!("Invalid extractor JSON: {e}")))?;

    let video_id = v.get("id").and_then(|x| x.as_str()).map(|s| s.to_string());
    let resolved_url = v
        .get("webpage_url")
        .and_then(|x| x.as_str())
        .map(|s| crate::url_resolver::redact_url_for_log(s));
    let author = v
        .get("channel")
        .or_else(|| v.get("uploader"))
        .or_else(|| v.get("creator"))
        .and_then(|x| x.as_str())
        .map(|s| s.chars().take(80).collect());
    let title = v
        .get("title")
        .or_else(|| v.get("description"))
        .and_then(|x| x.as_str())
        .map(|s| s.chars().take(120).collect());
    let thumbnail_url = v
        .get("thumbnail")
        .and_then(|x| x.as_str())
        .map(|s| s.to_string());
    let duration_ms = v
        .get("duration")
        .and_then(|x| x.as_f64())
        .filter(|d| d.is_finite() && *d > 0.0)
        .map(|d| (d * 1000.0).round() as u32);
    let width = v.get("width").and_then(|x| x.as_u64()).map(|n| n as u32);
    let height = v.get("height").and_then(|x| x.as_u64()).map(|n| n as u32);
    let fps = v.get("fps").and_then(|x| x.as_f64()).map(|n| n as f32);
    let video_codec = v
        .get("vcodec")
        .and_then(|x| x.as_str())
        .filter(|s| *s != "none")
        .map(|s| s.to_string());
    let audio_codec = v
        .get("acodec")
        .and_then(|x| x.as_str())
        .filter(|s| *s != "none")
        .map(|s| s.to_string());
    let has_audio = v
        .get("acodec")
        .and_then(|x| x.as_str())
        .map(|s| s != "none");

    let mut available_heights = Vec::new();
    if let Some(formats) = v.get("formats").and_then(|f| f.as_array()) {
        for fmt in formats {
            let vcodec = fmt.get("vcodec").and_then(|x| x.as_str()).unwrap_or("");
            if vcodec == "none" || vcodec == "bytevc2" {
                continue;
            }
            if let Some(h) = fmt.get("height").and_then(|x| x.as_u64()) {
                let h32 = h as u32;
                if !available_heights.contains(&h32) {
                    available_heights.push(h32);
                }
            }
        }
        available_heights.sort_unstable();
    }

    Ok(SocialVideoMetadata {
        platform,
        original_url: Some(original_url.to_string()),
        resolved_url,
        video_id,
        author,
        title,
        thumbnail_url,
        duration_ms,
        width,
        height,
        fps,
        video_codec,
        has_audio,
        audio_codec,
        available_heights,
    })
}

/// Classifies yt-dlp stderr lines into actionable, localized StikSound errors.
pub fn classify_ytdlp_stderr(stderr: &str) -> SocialImportError {
    let lower = stderr.to_ascii_lowercase();
    if lower.contains("login page")
        || lower.contains("login required")
        || lower.contains("log in for access")
        || lower.contains("registered users who follow")
        || lower.contains("restricted video")
        || lower.contains("not comfortable for some audiences")
        || lower.contains("private post")
        || lower.contains("private account")
        || lower.contains("status code 10216")
        || lower.contains("status code 10222")
        || lower.contains("exceeded the rate-limit")
        || lower.contains("use --cookies")
    {
        return SocialImportError::AuthRequired(
            "Platform requires sign-in or restricted anonymous access".to_string(),
        );
    }
    if lower.contains("there is no video in this post")
        || lower.contains("unsupported url")
        || lower.contains("no video formats found")
        || lower.contains("is a photo")
        || lower.contains("photo post")
        || lower.contains("image post")
        || lower.contains("only photos")
        || lower.contains("cannot download photo")
        || lower.contains("photo slideshow")
    {
        return SocialImportError::UnsupportedResource(
            "URL does not contain a downloadable public video".to_string(),
        );
    }
    if lower.contains("file is larger than max-filesize") || lower.contains("exceeds") {
        return SocialImportError::FileTooLarge(
            "Remote video exceeds 100 MiB download limit".to_string(),
        );
    }
    SocialImportError::RemoteUnavailable(scrub_log_line(
        stderr
            .lines()
            .rev()
            .find(|l| !l.trim().is_empty())
            .unwrap_or("Extractor process failed"),
    ))
}

/// Builds strict, compliant yt-dlp argv array:
/// - Zero cookies / zero browser credential extraction (`--no-cookies-from-browser`)
/// - Blocks external config and self-updates (`--no-config --no-update`)
/// - Never requests TLS fingerprint impersonation (omits `--impersonate` and blocks external config)
/// - Caps transfer at 100M, single item (`--no-playlist --playlist-items 1`)
/// - Prefers playable H.264 MP4 `<= 1080p` (excluding unplayable `bytevc2`)
pub fn build_ytdlp_download_args(
    canonical_url: &str,
    workspace: &JobWorkspace,
    ffmpeg_bin: Option<&Path>,
) -> Vec<String> {
    let mut args = vec![
        "--no-config".to_string(),
        "--no-update".to_string(),
        "--no-cache-dir".to_string(),
        "--no-cookies-from-browser".to_string(),
        "--no-playlist".to_string(),
        "--playlist-items".to_string(),
        "1".to_string(),
        "--max-filesize".to_string(),
        "100M".to_string(),
        "--socket-timeout".to_string(),
        "15".to_string(),
        "--retries".to_string(),
        "2".to_string(),
        "--newline".to_string(),
        "--no-warnings".to_string(),
        "--write-info-json".to_string(),
        "--progress-template".to_string(),
        "download:STIKSOUND_PROG:%(progress.downloaded_bytes|0)s:%(progress.total_bytes,progress.total_bytes_estimate|0)s:%(progress.eta|0)s".to_string(),
        "-S".to_string(),
        "vcodec:h264,res:1080,ext:mp4:m4a".to_string(),
        "-f".to_string(),
        "best[ext=mp4][vcodec!=none][vcodec!=bytevc2][height<=1080]/best[ext=mp4][vcodec!=none][vcodec!=bytevc2]/bestvideo[ext=mp4][vcodec!=none][vcodec!=bytevc2][height<=1080]+bestaudio[ext=m4a]/bestvideo[vcodec!=none][vcodec!=bytevc2][height<=1080]+bestaudio/best[vcodec!=none][vcodec!=bytevc2]/best[vcodec!=none]".to_string(),
        "--merge-output-format".to_string(),
        "mp4".to_string(),
        "-P".to_string(),
        format!("home:{}", workspace.source_dir.to_string_lossy()),
        "-P".to_string(),
        format!("temp:{}", workspace.processing_dir.to_string_lossy()),
        "-o".to_string(),
        "source.%(ext)s".to_string(),
    ];

    if let Some(ff) = ffmpeg_bin {
        args.push("--ffmpeg-location".to_string());
        args.push(ff.to_string_lossy().into_owned());
    }

    args.push("--".to_string());
    args.push(canonical_url.to_string());
    args
}

/// Executes the managed `yt-dlp` subprocess to download a validated public social URL
/// into `workspace.source_dir`, streaming progress and supporting immediate cancellation.
pub async fn retrieve_social_video_via_ytdlp(
    ytdlp_bin: &Path,
    ffmpeg_bin: Option<&Path>,
    initial_url: &ResolvedSocialUrl,
    workspace: &JobWorkspace,
    cancel: Arc<AtomicBool>,
    mut on_progress: impl FnMut(ImportProgressEvent) + Send,
) -> Result<RetrievedMedia, SocialImportError> {
    let started = Instant::now();
    let resolved = resolve_short_link(initial_url).await?;

    if cancel.load(Ordering::Relaxed) {
        return Err(SocialImportError::Cancelled("Cancelled before download".to_string()));
    }

    workspace.persist_state(JobState::Downloading, None, 0)?;
    on_progress(ImportProgressEvent {
        job_id: workspace.job_id.clone(),
        state: "DOWNLOADING".to_string(),
        downloaded_bytes: 0,
        total_bytes: None,
        percent: Some(0.0),
        eta_seconds: None,
        message: Some("Resolving public video stream".to_string()),
    });

    let args = build_ytdlp_download_args(&resolved.canonical_url, workspace, ffmpeg_bin);
    let mut cmd = configure_isolated_command(ytdlp_bin, &workspace.processing_dir);
    cmd.args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd.spawn().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            SocialImportError::ExtractorUnavailable("yt-dlp binary not found".to_string())
        } else {
            SocialImportError::Internal(format!("Failed to start yt-dlp: {e}"))
        }
    })?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let stderr_handle = tokio::spawn(async move {
        let mut buf = String::new();
        if let Some(se) = stderr {
            let mut reader = BufReader::new(se).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                buf.push_str(&line);
                buf.push('\n');
                if buf.len() > 8192 {
                    let drain_to = buf.len() - 4096;
                    buf.drain(..drain_to);
                }
            }
        }
        buf
    });

    if let Some(so) = stdout {
        let mut lines = BufReader::new(so).lines();
        loop {
            if cancel.load(Ordering::Relaxed) {
                kill_child_tree(&mut child).await;
                return Err(SocialImportError::Cancelled("Download cancelled by user".to_string()));
            }
            let next = tokio::time::timeout(std::time::Duration::from_millis(250), lines.next_line()).await;
            match next {
                Ok(Ok(Some(line))) => {
                    if let Some(rest) = line.strip_prefix("STIKSOUND_PROG:") {
                        let parts: Vec<&str> = rest.split(':').collect();
                        let downloaded = parts.first().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
                        if downloaded > MAX_SOURCE_VIDEO_BYTES {
                            kill_child_tree(&mut child).await;
                            return Err(SocialImportError::FileTooLarge(
                                "Downloaded stream exceeded 100 MiB cap".to_string(),
                            ));
                        }
                        let total = parts
                            .get(1)
                            .and_then(|s| s.parse::<u64>().ok())
                            .filter(|&v| v > 0);
                        let eta = parts
                            .get(2)
                            .and_then(|s| s.parse::<f64>().ok())
                            .filter(|v| v.is_finite() && *v >= 0.0)
                            .map(|v| v.round() as u32);
                        let pct = total.map(|t| ((downloaded as f64 / t as f64) * 100.0).min(100.0) as f32);
                        on_progress(ImportProgressEvent {
                            job_id: workspace.job_id.clone(),
                            state: "DOWNLOADING".to_string(),
                            downloaded_bytes: downloaded,
                            total_bytes: total,
                            percent: pct,
                            eta_seconds: eta,
                            message: None,
                        });
                    }
                }
                Ok(Ok(None)) => break,
                Ok(Err(_)) => break,
                Err(_) => {
                    // Timeout tick solely to poll cancel flag
                    continue;
                }
            }
        }
    }

    if cancel.load(Ordering::Relaxed) {
        kill_child_tree(&mut child).await;
        return Err(SocialImportError::Cancelled("Download cancelled by user".to_string()));
    }

    let status = child
        .wait()
        .await
        .map_err(|e| SocialImportError::Internal(format!("Wait on yt-dlp failed: {e}")))?;
    let stderr_text = stderr_handle.await.unwrap_or_default();

    if !status.success() {
        return Err(classify_ytdlp_stderr(&stderr_text));
    }

    // Locate downloaded video file in workspace.source_dir (ignoring .info.json / .part / non-video sidecars)
    let mut found_video: Option<PathBuf> = None;
    let mut info_json_path: Option<PathBuf> = None;
    if let Ok(entries) = fs::read_dir(&workspace.source_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_file() {
                continue;
            }
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or_default();
            let lower = name.to_ascii_lowercase();
            if lower.ends_with(".info.json") {
                info_json_path = Some(p);
            } else if lower.ends_with(".part")
                || lower.ends_with(".ytdl")
                || lower.ends_with(".m4a")
                || lower.ends_with(".jpg")
                || lower.ends_with(".jpeg")
                || lower.ends_with(".png")
                || lower.ends_with(".webp")
            {
                continue;
            } else if lower.ends_with(".mp4")
                || lower.ends_with(".mov")
                || lower.ends_with(".webm")
                || found_video.is_none()
            {
                found_video = Some(p);
            }
        }
    }

    let source_path = found_video.ok_or_else(|| {
        SocialImportError::UnsupportedResource(
            "Extractor completed without producing a video file".to_string(),
        )
    })?;

    let size_bytes = fs::metadata(&source_path).map(|m| m.len()).unwrap_or(0);
    if size_bytes == 0 {
        return Err(SocialImportError::UnsupportedVideo("Downloaded video file is empty".to_string()));
    }
    if size_bytes > MAX_SOURCE_VIDEO_BYTES {
        return Err(SocialImportError::FileTooLarge("Downloaded video exceeds 100 MiB cap".to_string()));
    }

    let mut hdr = [0u8; 32];
    let n_hdr = {
        let mut f = fs::File::open(&source_path)
            .map_err(|e| SocialImportError::UnsupportedVideo(format!("Open downloaded file: {e}")))?;
        std::io::Read::read(&mut f, &mut hdr).unwrap_or(0)
    };
    let container = sniff_video_container(&hdr[..n_hdr]).ok_or_else(|| {
        SocialImportError::UnsupportedVideo(
            "Downloaded file is not a valid MP4, MOV, or WebM video".to_string(),
        )
    })?;

    let metadata = if let Some(json_p) = info_json_path {
        let raw = fs::read_to_string(&json_p).unwrap_or_default();
        let _ = fs::remove_file(&json_p); // Move/discard sidecar JSON from source_dir
        parse_ytdlp_metadata_json(&raw, resolved.platform, &resolved.original_url).unwrap_or_else(
            |_| SocialVideoMetadata {
                platform: resolved.platform,
                original_url: Some(resolved.original_url.clone()),
                resolved_url: Some(resolved.canonical_url.clone()),
                video_id: Some(resolved.resource_id.clone()),
                author: None,
                title: None,
                thumbnail_url: None,
                duration_ms: None,
                width: None,
                height: None,
                fps: None,
                video_codec: None,
                has_audio: None,
                audio_codec: None,
                available_heights: vec![],
            },
        )
    } else {
        SocialVideoMetadata {
            platform: resolved.platform,
            original_url: Some(resolved.original_url.clone()),
            resolved_url: Some(resolved.canonical_url.clone()),
            video_id: Some(resolved.resource_id.clone()),
            author: None,
            title: None,
            thumbnail_url: None,
            duration_ms: None,
            width: None,
            height: None,
            fps: None,
            video_codec: None,
            has_audio: None,
            audio_codec: None,
            available_heights: vec![],
        }
    };

    workspace.persist_state(
        JobState::Validating,
        Some(format!(
            "source/{}",
            source_path.file_name().and_then(|n| n.to_str()).unwrap_or("source.mp4")
        )),
        size_bytes,
    )?;

    Ok(RetrievedMedia {
        source_path,
        container: container.to_string(),
        size_bytes,
        metadata,
        download_duration_ms: started.elapsed().as_millis() as u64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::TemporaryWorkspaceManager;

    #[test]
    fn sniffs_mp4_mov_webm_and_rejects_m4a_and_garbage() {
        assert_eq!(sniff_video_container(b"\x00\x00\x00\x18ftypisom\x00\x00"), Some("mp4"));
        assert_eq!(sniff_video_container(b"\x00\x00\x00\x14ftypqt  \x00\x00"), Some("mov"));
        assert_eq!(sniff_video_container(b"\x1a\x45\xdf\xa3\x01\x00\x00\x00\x00\x00\x00\x00"), Some("webm"));
        assert_eq!(sniff_video_container(b"\x00\x00\x00\x18ftypM4A \x00\x00"), None);
        assert_eq!(sniff_video_container(b"<html>not video</html>"), None);
    }

    #[test]
    fn parses_recorded_instagram_and_tiktok_json_fixtures() {
        let ig_audio = include_str!("../../../fixtures/social-import/ig_reel_audio.json");
        let m1 = parse_ytdlp_metadata_json(
            ig_audio,
            SocialPlatform::Instagram,
            "https://www.instagram.com/reel/Chunk8-jurw/",
        )
        .unwrap();
        assert_eq!(m1.video_id.as_deref(), Some("Chunk8-jurw"));
        assert_eq!(m1.has_audio, Some(true));
        assert_eq!(m1.duration_ms, Some(8420));

        let ig_silent = include_str!("../../../fixtures/social-import/ig_reel_silent.json");
        let m2 = parse_ytdlp_metadata_json(
            ig_silent,
            SocialPlatform::Instagram,
            "https://www.instagram.com/reel/SilentReel99/",
        )
        .unwrap();
        assert_eq!(m2.has_audio, Some(false));

        let tt_vid = include_str!("../../../fixtures/social-import/tt_video.json");
        let m3 = parse_ytdlp_metadata_json(
            tt_vid,
            SocialPlatform::TikTok,
            "https://www.tiktok.com/@sampleuser/video/7170520270497680683",
        )
        .unwrap();
        assert_eq!(m3.available_heights, vec![1024]); // bytevc2 1920 filtered out!
    }

    #[test]
    fn classifies_auth_unsupported_and_oversize_stderr() {
        assert!(matches!(
            classify_ytdlp_stderr("ERROR: The webpage request was redirected to the login page"),
            SocialImportError::AuthRequired(_)
        ));
        assert!(matches!(
            classify_ytdlp_stderr("ERROR: [Instagram] abc: There is no video in this post"),
            SocialImportError::UnsupportedResource(_)
        ));
        assert!(matches!(
            classify_ytdlp_stderr("ERROR: [TikTok] 123: This URL is a photo post"),
            SocialImportError::UnsupportedResource(_)
        ));
        // Unrelated network/HTTP error containing "photo" (e.g. creator handle) must NOT be misclassified
        assert!(matches!(
            classify_ytdlp_stderr("ERROR: Unable to download webpage for @alex_photo: HTTP Error 503"),
            SocialImportError::RemoteUnavailable(_)
        ));
        assert!(matches!(
            classify_ytdlp_stderr("ERROR: File is larger than max-filesize"),
            SocialImportError::FileTooLarge(_)
        ));
    }

    #[test]
    fn builds_compliant_ytdlp_args_with_no_update_and_no_impersonate() {
        let base = std::env::temp_dir().join(format!("stiksound_ytdlp_args_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let mgr = TemporaryWorkspaceManager::new(base.join("ephemeral")).unwrap();
        let ws = mgr.create_job().unwrap();

        let args = build_ytdlp_download_args("https://www.instagram.com/reel/Abc123/", &ws, None);
        assert!(args.contains(&"--no-config".to_string()));
        assert!(args.contains(&"--no-update".to_string()));
        assert!(args.contains(&"--no-cookies-from-browser".to_string()));
        assert!(args.contains(&"--no-playlist".to_string()));
        assert!(args.contains(&"--max-filesize".to_string()));
        assert!(args.contains(&"100M".to_string()));
        assert!(!args.iter().any(|a| a.contains("impersonate")));
        assert_eq!(args.last().map(String::as_str), Some("https://www.instagram.com/reel/Abc123/"));

        mgr.cleanup_job(&ws.job_id).unwrap();
        let _ = fs::remove_dir_all(&base);
    }

    #[tokio::test]
    async fn streams_local_mp4_into_ephemeral_workspace_and_cleans_up() {
        let base = std::env::temp_dir().join(format!("stiksound_local_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let mgr = TemporaryWorkspaceManager::new(base.join("ephemeral")).unwrap();
        let ws = mgr.create_job().unwrap();

        let fake_mp4 = base.join("input.mp4");
        let mut bytes = b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isommp41".to_vec();
        bytes.extend_from_slice(&vec![0xAB; 2048]);
        fs::write(&fake_mp4, &bytes).unwrap();

        let retrieved = retrieve_local_video(&fake_mp4, &ws, Arc::new(AtomicBool::new(false)), |_| {})
            .await
            .unwrap();
        assert_eq!(retrieved.container, "mp4");
        assert_eq!(retrieved.size_bytes, bytes.len() as u64);
        assert!(retrieved.source_path.exists());

        mgr.cleanup_job(&ws.job_id).unwrap();
        assert!(!ws.root_dir.exists());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn sniffs_jpeg_png_webp_and_rejects_non_images() {
        assert_eq!(sniff_image_extension(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("jpg"));
        assert_eq!(
            sniff_image_extension(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0x00]),
            Some("png")
        );
        assert_eq!(sniff_image_extension(b"RIFF\x24\x00\x00\x00WEBP"), Some("webp"));
        assert_eq!(sniff_image_extension(b"<html>not an image</html>"), None);
    }

    #[test]
    fn extracts_og_image_and_decodes_html_entities() {
        let html = r#"<html><head>
            <meta property="og:type" content="article" />
            <meta property="og:image" content="https://scontent-bog2-2.cdninstagram.com/v/photo.jpg?a=1&amp;b=2" />
            <meta property="og:title" content="Demo &quot;Quote&quot;" />
        </head></html>"#;
        assert_eq!(
            extract_og_meta_content(html, "og:image").as_deref(),
            Some("https://scontent-bog2-2.cdninstagram.com/v/photo.jpg?a=1&b=2")
        );
        assert_eq!(
            extract_og_meta_content(html, "og:title").as_deref(),
            Some("Demo \"Quote\"")
        );
        assert_eq!(extract_og_meta_content(html, "og:video"), None);
    }

    #[test]
    fn validates_instagram_cdn_image_url_allowlist() {
        assert!(is_allowed_instagram_image_url(
            "https://scontent-bog2-2.cdninstagram.com/v/t51.82787-15/pic.jpg"
        ));
        assert!(is_allowed_instagram_image_url(
            "https://instagram.fbog2-1.fna.fbcdn.net/v/pic.jpg"
        ));
        assert!(!is_allowed_instagram_image_url(
            "http://scontent-bog2-2.cdninstagram.com/v/pic.jpg"
        ));
        assert!(!is_allowed_instagram_image_url(
            "https://evil.example.com/pic.jpg"
        ));
        assert!(!is_allowed_instagram_image_url(
            "https://127.0.0.1/pic.jpg"
        ));
    }
}
