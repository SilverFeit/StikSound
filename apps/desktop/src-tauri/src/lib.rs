mod library;
mod protocol;

use std::borrow::Cow;
use std::collections::HashMap;
#[cfg(target_os = "windows")]
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use stiksound_audio_engine::{
    compute_waveform_peaks, encode_wav_pcm16, probe_audio, render_synced_pcm_48k, AudioProbeInfo,
};
use stiksound_image_engine::{
    decode_gif_frames_512, encode_animated_webp_under_500kb, probe_image, validate_whatsapp_webp,
    ImageProbeInfo, RgbaFrame512Timed, ValidatedWebpInfo,
};
use stiksound_project_store::atomic_publish_file;
use stiksound_social_import::{
    build_dns_pinned_client, classify_social_url, retrieve_instagram_public_photo,
    retrieve_local_video, retrieve_social_video_via_ytdlp, sniff_video_container,
    ExtractorToolStatus, ImportProgressEvent, JobState, JobWorkspace, SocialImportError,
    SocialPlatform, SocialVideoMetadata, TemporaryWorkspaceManager, ToolManager,
    MAX_SOURCE_VIDEO_BYTES,
};
use stiksound_video_engine::{
    analyze_video_file, extract_original_audio_wav, extract_rgba_frames_512,
    render_social_video_export, try_resolve_ffmpeg_binaries, SocialVideoEditSpec, VideoAnalysis,
    VideoContainerProfile,
};
use tauri::{
    ipc::{Channel, InvokeBody, Request, Response},
    Manager, State,
};
use url::Url;

use crate::protocol::{
    build_job_media_url, handle_job_protocol, ActiveJobRecord, ActiveJobRegistry,
};

const MAX_MYINSTANTS_BYTES: usize = 25 * 1024 * 1024;
const MAX_MYINSTANTS_REDIRECTS: usize = 2;
const MAX_REPLACEMENT_AUDIO_BYTES: usize = 25 * 1024 * 1024;
const STAGED_REPLACEMENT_AUDIO_FILE: &str = "replacement_audio.bin";

/// Decodes a percent-encoded ASCII/UTF-8 IPC header value (e.g. from JS `encodeURIComponent`).
fn decode_percent_header(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(h), Some(l)) = (hi, lo) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| raw.to_string())
}

fn decode_ipc_body<'a>(body: &'a InvokeBody) -> Result<Cow<'a, [u8]>, String> {
    match body {
        InvokeBody::Raw(bytes) => Ok(Cow::Borrowed(bytes.as_slice())),
        InvokeBody::Json(value) => match value {
            serde_json::Value::Array(items) => {
                let mut out = Vec::with_capacity(items.len());
                for item in items {
                    let b = item
                        .as_u64()
                        .and_then(|n| u8::try_from(n).ok())
                        .ok_or_else(|| "encode-failed: Invalid byte in JSON IPC array".to_string())?;
                    out.push(b);
                }
                Ok(Cow::Owned(out))
            }
            serde_json::Value::Object(map) => {
                let mut out = vec![0u8; map.len()];
                let mut seen = 0usize;
                for (k, v) in map {
                    let idx: usize = k.parse().map_err(|_| {
                        "encode-failed: Expected binary IPC payload".to_string()
                    })?;
                    if idx >= out.len() {
                        return Err("encode-failed: Out-of-bounds byte index in IPC payload".to_string());
                    }
                    let b = v
                        .as_u64()
                        .and_then(|n| u8::try_from(n).ok())
                        .ok_or_else(|| "encode-failed: Invalid byte value in IPC payload".to_string())?;
                    out[idx] = b;
                    seen += 1;
                }
                if seen != out.len() {
                    return Err("encode-failed: Incomplete typed-array IPC payload".to_string());
                }
                Ok(Cow::Owned(out))
            }
            _ => Err("encode-failed: Expected binary IPC payload".to_string()),
        },
    }
}

fn extract_raw_ipc_bytes<'a>(request: &'a Request<'_>) -> Result<Cow<'a, [u8]>, String> {
    decode_ipc_body(request.body())
}

fn extract_ipc_header(request: &Request<'_>, name: &str) -> Option<String> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(decode_percent_header)
        .filter(|s| !s.trim().is_empty())
}

/// Chooses the RGBA frame decode rate matching `image-engine`'s Animated WebP ladder (`EXP-04`):
/// clips `<= 5.2 s` decode at 15 fps so the 15 fps ladder steps have true 15 fps frames;
/// longer clips (`> 5.2 s`, up to 10 s) decode at 12 fps to stay under the frame memory cap.
pub(crate) fn target_animated_webp_decode_fps(duration_ms: u32) -> u32 {
    if duration_ms <= 5_200 {
        15
    } else {
        12
    }
}

pub(crate) fn sanitize_clipboard_filename(file_name: &str) -> Result<String, String> {
    let raw_name = PathBuf::from(file_name)
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Invalid file name".to_string())?
        .to_string();
    let safe_name: String = raw_name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if safe_name.is_empty() {
        return Err("Empty sanitized file name".to_string());
    }
    Ok(safe_name)
}

struct AppImportState {
    workspace_mgr: TemporaryWorkspaceManager,
    tool_mgr: ToolManager,
    jobs: ActiveJobRegistry,
    cancel_flags: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
    import_semaphore: Arc<tokio::sync::Semaphore>,
    resource_dir: Option<PathBuf>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportedVideoJobDto {
    pub job_id: String,
    pub preview_url: String,
    pub audio_url: Option<String>,
    pub analysis: VideoAnalysis,
    pub metadata: SocialVideoMetadata,
    pub waveform_mins: Option<Vec<f32>>,
    pub waveform_maxs: Option<Vec<f32>>,
    pub source_size_bytes: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub media_kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image_bytes: Option<Vec<u8>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image_file_name: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CommitVideoStickerRequest {
    pub job_id: String,
    pub start_ms: u32,
    pub end_ms: u32,
    pub crop_x: f32,
    pub crop_y: f32,
    pub crop_zoom: f32,
    pub audio_mode: String, // "original" | "replace" | "none"
    pub volume: f32,
    pub audio_start_ms: Option<u32>,
    pub audio_end_ms: Option<u32>,
    pub audio_offset_ms: Option<u32>,
    pub replacement_audio_bytes: Option<Vec<u8>>,
    #[serde(default)]
    pub use_staged_replacement_audio: bool,
    pub cleanup_after: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct CommittedVideoStickerDto {
    pub webp_bytes: Vec<u8>,
    pub webp_info: ValidatedWebpInfo,
    pub audio_wav_bytes: Option<Vec<u8>>,
    pub duration_ms: u32,
    pub audio_mode: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ExportVideoJobRequest {
    pub job_id: String,
    pub profile: VideoContainerProfile,
    pub start_ms: u32,
    pub end_ms: u32,
    pub crop_x: f32,
    pub crop_y: f32,
    pub crop_zoom: f32,
    pub matte_color_hex: String,
    pub audio_mode: String, // "original" | "replace" | "none"
    pub volume: f32,
    pub audio_start_ms: Option<u32>,
    pub audio_end_ms: Option<u32>,
    pub audio_offset_ms: Option<u32>,
    pub replacement_audio_bytes: Option<Vec<u8>>,
    #[serde(default)]
    pub use_staged_replacement_audio: bool,
    pub cleanup_after: bool,
}

fn validate_myinstants_url(raw: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw.trim()).map_err(|_| "url-rejected: malformed URL".to_string())?;
    if parsed.scheme() != "https" {
        return Err("url-rejected: only https allowed".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("url-rejected: userinfo forbidden".to_string());
    }
    if let Some(port) = parsed.port() {
        if port != 443 {
            return Err("url-rejected: non-443 port forbidden".to_string());
        }
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "url-rejected: missing host".to_string())?
        .to_ascii_lowercase();
    if host != "www.myinstants.com" && host != "myinstants.com" {
        return Err(format!("url-rejected: host not allowed ({host})"));
    }
    Ok(parsed)
}

#[tauri::command]
async fn cmd_fetch_myinstants(url: String) -> Result<Response, String> {
    // Use DNS-pinned reqwest client so the IP validated at lookup time is the exact IP connected to
    // (prevents DNS rebinding TOCTOU).
    let client = build_dns_pinned_client(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) StikSound/2.0",
        Duration::from_secs(20),
    )
    .map_err(|e| e.to_string())?;
    let mut current = validate_myinstants_url(&url)?;

    for hop in 0..=MAX_MYINSTANTS_REDIRECTS {
        let resp = client
            .get(current.as_str())
            .send()
            .await
            .map_err(|e| {
                let msg = e.to_string();
                if msg.contains("url-rejected") || msg.contains("private") || msg.contains("reserved") {
                    format!("url-rejected: {msg}")
                } else {
                    format!("remote-unavailable: {msg}")
                }
            })?;

        let status = resp.status();
        if status.is_redirection() {
            if hop == MAX_MYINSTANTS_REDIRECTS {
                return Err("url-rejected: too many redirects".to_string());
            }
            let loc = resp
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| "url-rejected: missing redirect location".to_string())?;
            let next_url = current
                .join(loc)
                .map_err(|_| "url-rejected: invalid redirect location".to_string())?;
            current = validate_myinstants_url(next_url.as_str())?;
            continue;
        }

        if !status.is_success() {
            return Err(format!("remote-unavailable: HTTP {}", status.as_u16()));
        }

        if let Some(len) = resp.content_length() {
            if len as usize > MAX_MYINSTANTS_BYTES {
                return Err("file-too-large: remote response exceeds 25 MB".to_string());
            }
        }

        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("remote-unavailable: {e}"))?;
        if bytes.len() > MAX_MYINSTANTS_BYTES {
            return Err("file-too-large: remote body exceeds 25 MB".to_string());
        }
        return Ok(Response::new(bytes.to_vec()));
    }

    Err("url-rejected: redirect limit exceeded".to_string())
}

#[tauri::command]
fn cmd_probe_image(request: Request<'_>) -> Result<ImageProbeInfo, String> {
    let bytes = extract_raw_ipc_bytes(&request)?;
    probe_image(bytes.as_ref()).map_err(|e| e.to_string())
}

#[tauri::command]
fn cmd_probe_audio(request: Request<'_>) -> Result<AudioProbeInfo, String> {
    let bytes = extract_raw_ipc_bytes(&request)?;
    probe_audio(bytes.as_ref()).map_err(|e| e.to_string())
}

fn resolve_ffmpeg_for_app_with_source(
    resource_dir: Option<&Path>,
    tool_mgr: &ToolManager,
) -> Option<(PathBuf, PathBuf, &'static str)> {
    let ff_name = if cfg!(target_os = "windows") { "ffmpeg.exe" } else { "ffmpeg" };
    let fp_name = if cfg!(target_os = "windows") { "ffprobe.exe" } else { "ffprobe" };

    // 1. Explicit user override (LGPL user-replaceability)
    if let Ok(explicit) = std::env::var("STIKSOUND_FFMPEG") {
        let p = PathBuf::from(explicit.trim());
        if p.is_file() {
            let probe = std::env::var("STIKSOUND_FFPROBE")
                .ok()
                .map(|s| PathBuf::from(s.trim()))
                .filter(|q| q.is_file())
                .unwrap_or_else(|| p.with_file_name(fp_name));
            if probe.is_file() {
                return Some((p, probe, "env"));
            }
        }
    }

    // 2. Bundled LGPL sidecars inside Tauri resource_dir/binaries/
    if let Some(dir) = resource_dir {
        let sidecar_ff = dir.join("binaries").join(ff_name);
        let sidecar_fp = dir.join("binaries").join(fp_name);
        if sidecar_ff.is_file() && sidecar_fp.is_file() {
            return Some((sidecar_ff, sidecar_fp, "bundled"));
        }
    }

    // 3. Managed opt-in LGPL installation under app_data_dir/tools/ffmpeg/
    if let Some((ff, fp)) = tool_mgr.resolve_managed_ffmpeg_binaries() {
        return Some((ff, fp, "managed"));
    }

    // 4. Executable-adjacent sidecar, PATH, or standard OS locations
    try_resolve_ffmpeg_binaries().map(|(ff, fp)| (ff, fp, "system"))
}

fn resolve_ffmpeg_for_app(
    resource_dir: Option<&Path>,
    tool_mgr: &ToolManager,
) -> Result<(PathBuf, PathBuf), String> {
    resolve_ffmpeg_for_app_with_source(resource_dir, tool_mgr)
        .map(|(ff, fp, _)| (ff, fp))
        .ok_or_else(|| {
            "ffmpeg-unavailable: FFmpeg/FFprobe binaries were not found. Click Install in the video import dialog or install FFmpeg on your system."
                .to_string()
        })
}

fn container_to_mime(container: &str) -> &'static str {
    match container {
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        _ => "video/mp4",
    }
}

async fn finalize_imported_video_job(
    state: &AppImportState,
    workspace: JobWorkspace,
    source_path: PathBuf,
    container: &str,
    size_bytes: u64,
    metadata: SocialVideoMetadata,
    ffmpeg_bin: &Path,
    ffprobe_bin: &Path,
) -> Result<ImportedVideoJobDto, String> {
    let analysis = match analyze_video_file(ffprobe_bin, &source_path).await {
        Ok(a) => a,
        Err(e) => {
            let _ = state.workspace_mgr.cleanup_job(&workspace.job_id);
            return Err(e.to_string());
        }
    };

    let (original_audio_wav, waveform_mins, waveform_maxs) = if analysis.has_audio {
        let wav_path = workspace.processing_dir.join("original_audio.wav");
        match extract_original_audio_wav(
            ffmpeg_bin,
            &source_path,
            0,
            analysis.duration_ms.min(180_000),
            &wav_path,
        )
        .await
        {
            Ok(()) => {
                let peaks = tokio::fs::read(&wav_path)
                    .await
                    .ok()
                    .and_then(|b| compute_waveform_peaks(&b).ok());
                let (mins, maxs) = match peaks {
                    Some(p) => (Some(p.mins), Some(p.maxs)),
                    None => (None, None),
                };
                (Some(wav_path), mins, maxs)
            }
            Err(_) => {
                // If audio stream was unreadable, treat gracefully without fabricating silence
                (None, None, None)
            }
        }
    } else {
        // Scenario B: NEVER generate artificial silent audio for audio-less videos
        (None, None, None)
    };

    let _ = workspace.persist_state(
        JobState::ReadyForEditing,
        Some(format!("source/source.{container}")),
        size_bytes,
    );

    let job_id = workspace.job_id.clone();
    let preview_url = build_job_media_url(&job_id, "preview");
    let audio_url = original_audio_wav
        .as_ref()
        .map(|_| build_job_media_url(&job_id, "audio"));

    let record = ActiveJobRecord {
        workspace,
        source_path,
        source_mime: container_to_mime(container).to_string(),
        original_audio_wav,
        analysis: analysis.clone(),
        source_size_bytes: size_bytes,
    };

    if let Ok(mut map) = state.jobs.lock() {
        map.insert(job_id.clone(), record);
    }

    Ok(ImportedVideoJobDto {
        job_id,
        preview_url,
        audio_url,
        analysis,
        metadata,
        waveform_mins,
        waveform_maxs,
        source_size_bytes: size_bytes,
        media_kind: Some("video".to_string()),
        image_bytes: None,
        image_file_name: None,
    })
}

#[tauri::command]
async fn cmd_extractor_status(
    state: State<'_, AppImportState>,
) -> Result<ExtractorToolStatus, String> {
    let mut status = state.tool_mgr.status().await;
    status.ffmpeg_auto_installable = cfg!(target_os = "windows");
    match resolve_ffmpeg_for_app_with_source(state.resource_dir.as_deref(), &state.tool_mgr) {
        Some((_, _, src)) => {
            status.ffmpeg_available = true;
            status.ffmpeg_source = Some(src.to_string());
        }
        None => {
            status.ffmpeg_available = false;
            status.ffmpeg_source = Some("missing".to_string());
        }
    }
    Ok(status)
}

#[tauri::command]
async fn cmd_install_extractor(
    state: State<'_, AppImportState>,
) -> Result<ExtractorToolStatus, String> {
    let current = state.tool_mgr.status().await;
    let mut installed_ytdlp = false;
    if !current.available {
        state
            .tool_mgr
            .install_managed_ytdlp()
            .await
            .map_err(|e| e.to_string())?;
        installed_ytdlp = true;
    }

    if resolve_ffmpeg_for_app_with_source(state.resource_dir.as_deref(), &state.tool_mgr).is_none()
    {
        if cfg!(target_os = "windows") || !installed_ytdlp {
            state
                .tool_mgr
                .install_managed_ffmpeg()
                .await
                .map_err(|e| e.to_string())?;
        }
    }

    cmd_extractor_status(state).await
}

#[tauri::command]
async fn cmd_import_social_video(
    state: State<'_, AppImportState>,
    url: String,
    on_progress: Channel<ImportProgressEvent>,
) -> Result<ImportedVideoJobDto, String> {
    let initial = classify_social_url(&url).map_err(|e| e.to_string())?;
    let (ytdlp_bin, _) = state.tool_mgr.resolve_ytdlp_binary().ok_or_else(|| {
        "extractor-unavailable: Social video extractor (yt-dlp) is not installed yet".to_string()
    })?;
    let (ffmpeg_bin, ffprobe_bin) =
        resolve_ffmpeg_for_app(state.resource_dir.as_deref(), &state.tool_mgr)?;

    let _permit = state
        .import_semaphore
        .clone()
        .acquire_owned()
        .await
        .map_err(|_| "import-cancelled: import queue closed".to_string())?;

    let workspace = state.workspace_mgr.create_job().map_err(|e| e.to_string())?;
    let job_id = workspace.job_id.clone();
    let cancel = Arc::new(AtomicBool::new(false));
    if let Ok(mut flags) = state.cancel_flags.lock() {
        flags.insert(job_id.clone(), cancel.clone());
    }

    let _ = on_progress.send(ImportProgressEvent {
        job_id: job_id.clone(),
        state: "PENDING".to_string(),
        downloaded_bytes: 0,
        total_bytes: None,
        percent: Some(0.0),
        eta_seconds: None,
        message: Some("Preparing isolated workspace".to_string()),
    });

    let progress_cb = |ev: ImportProgressEvent| {
        let _ = on_progress.send(ev);
    };

    let retrieved = match retrieve_social_video_via_ytdlp(
        &ytdlp_bin,
        Some(&ffmpeg_bin),
        &initial,
        &workspace,
        cancel.clone(),
        progress_cb,
    )
    .await
    {
        Ok(r) => r,
        Err(SocialImportError::UnsupportedResource(orig_msg))
            if initial.platform == SocialPlatform::Instagram =>
        {
            let _ = on_progress.send(ImportProgressEvent {
                job_id: job_id.clone(),
                state: "DOWNLOADING".to_string(),
                downloaded_bytes: 0,
                total_bytes: None,
                percent: Some(50.0),
                eta_seconds: None,
                message: Some("Loading public Instagram photo".to_string()),
            });
            let photo_res = retrieve_instagram_public_photo(&initial).await;
            if let Ok(mut flags) = state.cancel_flags.lock() {
                flags.remove(&job_id);
            }
            let _ = state.workspace_mgr.cleanup_job(&job_id);
            match photo_res {
                Ok(photo) => {
                    let size_bytes = photo.bytes.len() as u64;
                    let _ = on_progress.send(ImportProgressEvent {
                        job_id: job_id.clone(),
                        state: "VALIDATING".to_string(),
                        downloaded_bytes: size_bytes,
                        total_bytes: Some(size_bytes),
                        percent: Some(100.0),
                        eta_seconds: Some(0),
                        message: Some("Photo ready".to_string()),
                    });
                    return Ok(ImportedVideoJobDto {
                        job_id,
                        preview_url: String::new(),
                        audio_url: None,
                        analysis: VideoAnalysis {
                            container: "image".to_string(),
                            duration_ms: 0,
                            coded_width: 0,
                            coded_height: 0,
                            rotation_deg: 0,
                            display_width: 0,
                            display_height: 0,
                            aspect_ratio: 1.0,
                            fps_num: 0,
                            fps_den: 1,
                            effective_fps: 0.0,
                            is_vfr: false,
                            pix_fmt: "rgb24".to_string(),
                            video_codec: "image".to_string(),
                            bitrate_bps: None,
                            has_audio: false,
                            audio_streams_count: 0,
                            audio_codec: None,
                            audio_sample_rate: None,
                            audio_duration_ms: None,
                        },
                        metadata: photo.metadata,
                        waveform_mins: None,
                        waveform_maxs: None,
                        source_size_bytes: size_bytes,
                        media_kind: Some("image".to_string()),
                        image_bytes: Some(photo.bytes),
                        image_file_name: Some(photo.file_name),
                    });
                }
                Err(_) => {
                    return Err(SocialImportError::UnsupportedResource(orig_msg).to_string());
                }
            }
        }
        Err(e) => {
            if let Ok(mut flags) = state.cancel_flags.lock() {
                flags.remove(&job_id);
            }
            let _ = state.workspace_mgr.cleanup_job(&job_id);
            return Err(e.to_string());
        }
    };

    if let Ok(mut flags) = state.cancel_flags.lock() {
        flags.remove(&job_id);
    }

    let _ = on_progress.send(ImportProgressEvent {
        job_id: job_id.clone(),
        state: "VALIDATING".to_string(),
        downloaded_bytes: retrieved.size_bytes,
        total_bytes: Some(retrieved.size_bytes),
        percent: Some(100.0),
        eta_seconds: Some(0),
        message: Some("Analyzing video streams".to_string()),
    });

    finalize_imported_video_job(
        &state,
        workspace,
        retrieved.source_path,
        &retrieved.container,
        retrieved.size_bytes,
        retrieved.metadata,
        &ffmpeg_bin,
        &ffprobe_bin,
    )
    .await
}

#[tauri::command]
async fn cmd_import_local_video_bytes(
    state: State<'_, AppImportState>,
    request: Request<'_>,
) -> Result<ImportedVideoJobDto, String> {
    let bytes = extract_raw_ipc_bytes(&request)?;
    let file_name = extract_ipc_header(&request, "x-file-name")
        .unwrap_or_else(|| "local-video.mp4".to_string());
    if bytes.is_empty() {
        return Err("unsupported-video: Selected video file is empty".to_string());
    }
    if (bytes.len() as u64) > MAX_SOURCE_VIDEO_BYTES {
        return Err("file-too-large: Video exceeds 100 MiB size limit".to_string());
    }
    let container = sniff_video_container(bytes.as_ref()).ok_or_else(|| {
        "unsupported-video: Unrecognized video container bytes (expected MP4, MOV, or WebM)"
            .to_string()
    })?;
    let (ffmpeg_bin, ffprobe_bin) =
        resolve_ffmpeg_for_app(state.resource_dir.as_deref(), &state.tool_mgr)?;

    let workspace = state.workspace_mgr.create_job().map_err(|e| e.to_string())?;
    let source_path = workspace.source_dir.join(format!("source.{container}"));
    if let Err(e) = tokio::fs::write(&source_path, bytes.as_ref()).await {
        let _ = state.workspace_mgr.cleanup_job(&workspace.job_id);
        return Err(format!("encode-failed: Failed to stage local video: {e}"));
    }

    let title = Path::new(&file_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .map(|s| s.chars().take(120).collect());

    let metadata = SocialVideoMetadata {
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
    };

    finalize_imported_video_job(
        &state,
        workspace,
        source_path,
        container,
        bytes.len() as u64,
        metadata,
        &ffmpeg_bin,
        &ffprobe_bin,
    )
    .await
}

#[tauri::command]
async fn cmd_stage_job_replacement_audio(
    state: State<'_, AppImportState>,
    request: Request<'_>,
) -> Result<(), String> {
    let bytes = extract_raw_ipc_bytes(&request)?;
    if bytes.is_empty() {
        return Err("audio-missing: Replacement audio is empty".to_string());
    }
    if bytes.len() > MAX_REPLACEMENT_AUDIO_BYTES {
        return Err("file-too-large: Replacement audio exceeds 25 MiB limit".to_string());
    }
    let job_id = extract_ipc_header(&request, "x-job-id")
        .ok_or_else(|| "package-invalid: Missing x-job-id header".to_string())?;
    let job = {
        let jobs = state
            .jobs
            .lock()
            .map_err(|_| "Internal lock poisoned".to_string())?;
        jobs.get(&job_id)
            .cloned()
            .ok_or_else(|| "package-invalid: Video job not found or already cleaned up".to_string())?
    };
    let dest = job.workspace.processing_dir.join(STAGED_REPLACEMENT_AUDIO_FILE);
    tokio::fs::write(&dest, bytes.as_ref())
        .await
        .map_err(|e| format!("encode-failed: Failed to stage replacement audio: {e}"))?;
    Ok(())
}

#[tauri::command]
async fn cmd_import_local_video_path(
    state: State<'_, AppImportState>,
    path: String,
    on_progress: Channel<ImportProgressEvent>,
) -> Result<ImportedVideoJobDto, String> {
    let (ffmpeg_bin, ffprobe_bin) =
        resolve_ffmpeg_for_app(state.resource_dir.as_deref(), &state.tool_mgr)?;
    let workspace = state.workspace_mgr.create_job().map_err(|e| e.to_string())?;
    let job_id = workspace.job_id.clone();
    let cancel = Arc::new(AtomicBool::new(false));
    if let Ok(mut flags) = state.cancel_flags.lock() {
        flags.insert(job_id.clone(), cancel.clone());
    }

    let retrieved = match retrieve_local_video(
        Path::new(&path),
        &workspace,
        cancel,
        |ev| {
            let _ = on_progress.send(ev);
        },
    )
    .await
    {
        Ok(r) => r,
        Err(e) => {
            if let Ok(mut flags) = state.cancel_flags.lock() {
                flags.remove(&job_id);
            }
            let _ = state.workspace_mgr.cleanup_job(&job_id);
            return Err(e.to_string());
        }
    };

    if let Ok(mut flags) = state.cancel_flags.lock() {
        flags.remove(&job_id);
    }

    finalize_imported_video_job(
        &state,
        workspace,
        retrieved.source_path,
        &retrieved.container,
        retrieved.size_bytes,
        retrieved.metadata,
        &ffmpeg_bin,
        &ffprobe_bin,
    )
    .await
}

#[tauri::command]
async fn cmd_cancel_video_job(
    state: State<'_, AppImportState>,
    job_id: String,
) -> Result<(), String> {
    if job_id == "active" {
        if let Ok(flags) = state.cancel_flags.lock() {
            for flag in flags.values() {
                flag.store(true, Ordering::Relaxed);
            }
        }
        return Ok(());
    }

    if let Ok(flags) = state.cancel_flags.lock() {
        if let Some(flag) = flags.get(&job_id) {
            flag.store(true, Ordering::Relaxed);
        }
    }
    if let Ok(mut jobs) = state.jobs.lock() {
        jobs.remove(&job_id);
    }
    let _ = state.workspace_mgr.cleanup_job(&job_id);
    Ok(())
}

#[tauri::command]
async fn cmd_cleanup_all_video_jobs(state: State<'_, AppImportState>) -> Result<usize, String> {
    if let Ok(flags) = state.cancel_flags.lock() {
        for flag in flags.values() {
            flag.store(true, Ordering::Relaxed);
        }
    }
    let job_ids: Vec<String> = {
        let mut jobs = state
            .jobs
            .lock()
            .map_err(|_| "Internal lock poisoned".to_string())?;
        jobs.drain().map(|(id, _)| id).collect()
    };
    let mut cleaned = 0usize;
    for id in job_ids {
        if state.workspace_mgr.cleanup_job(&id).is_ok() {
            cleaned += 1;
        }
    }
    Ok(cleaned)
}

async fn prepare_synced_audio_wav(
    ffmpeg_bin: &Path,
    job: &ActiveJobRecord,
    audio_mode: &str,
    start_ms: u32,
    duration_ms: u32,
    volume: f32,
    audio_start_ms: Option<u32>,
    audio_end_ms: Option<u32>,
    audio_offset_ms: Option<u32>,
    replacement_audio_bytes: Option<&[u8]>,
) -> Result<Option<Vec<u8>>, String> {
    match audio_mode {
        "none" => Ok(None),
        "original" => {
            if !job.analysis.has_audio {
                // Scenario B: never fabricate artificial silent WAV
                return Ok(None);
            }
            let tmp_wav = job
                .workspace
                .processing_dir
                .join(format!("trimmed_orig_{}_{}.wav", start_ms, duration_ms));
            extract_original_audio_wav(ffmpeg_bin, &job.source_path, start_ms, duration_ms, &tmp_wav)
                .await
                .map_err(|e| e.to_string())?;
            let raw_wav = tokio::fs::read(&tmp_wav)
                .await
                .map_err(|e| format!("encode-failed: Read extracted audio: {e}"))?;
            let _ = tokio::fs::remove_file(&tmp_wav).await;

            if (volume - 1.0).abs() > 0.005 {
                let probe = probe_audio(&raw_wav).map_err(|e| e.to_string())?;
                let end_clamped = probe.duration_ms.max(100);
                let synced =
                    render_synced_pcm_48k(&raw_wav, 0, end_clamped, volume, 0, duration_ms)
                        .map_err(|e| e.to_string())?;
                Ok(Some(encode_wav_pcm16(&synced)))
            } else {
                Ok(Some(raw_wav))
            }
        }
        "replace" | "replaced" => {
            let Some(rep_bytes) = replacement_audio_bytes else {
                return Err("audio-missing: Replacement audio bytes are required".to_string());
            };
            let probe = probe_audio(rep_bytes).map_err(|e| e.to_string())?;
            let a_start = audio_start_ms.unwrap_or(0).min(probe.duration_ms.saturating_sub(100));
            let default_end = (a_start + duration_ms).min(probe.duration_ms);
            let a_end = audio_end_ms
                .unwrap_or(default_end)
                .min(probe.duration_ms)
                .max(a_start + 100);
            let synced = render_synced_pcm_48k(
                rep_bytes,
                a_start,
                a_end,
                volume,
                audio_offset_ms.unwrap_or(0),
                duration_ms,
            )
            .map_err(|e| e.to_string())?;
            Ok(Some(encode_wav_pcm16(&synced)))
        }
        other => Err(format!("package-invalid: Unknown audio_mode '{other}'")),
    }
}

#[tauri::command]
async fn cmd_commit_video_sticker(
    state: State<'_, AppImportState>,
    req: CommitVideoStickerRequest,
) -> Result<CommittedVideoStickerDto, String> {
    let job = {
        let jobs = state
            .jobs
            .lock()
            .map_err(|_| "Internal lock poisoned".to_string())?;
        jobs.get(&req.job_id)
            .cloned()
            .ok_or_else(|| "package-invalid: Video job not found or already cleaned up".to_string())?
    };

    if req.end_ms <= req.start_ms {
        return Err("trim-out-of-range: end_ms must exceed start_ms".to_string());
    }
    let duration_ms = req.end_ms - req.start_ms;
    let (ffmpeg_bin, _) =
        resolve_ffmpeg_for_app(state.resource_dir.as_deref(), &state.tool_mgr)?;

    let _ = job.workspace.persist_state(
        JobState::Processing,
        Some(job.source_path.to_string_lossy().into_owned()),
        job.source_size_bytes,
    );

    let spec = SocialVideoEditSpec {
        start_ms: req.start_ms,
        end_ms: req.end_ms,
        crop_x: req.crop_x,
        crop_y: req.crop_y,
        crop_zoom: req.crop_zoom,
        matte_color_hex: "#FFFFFF".to_string(),
    };

    let decode_fps = target_animated_webp_decode_fps(duration_ms);
    let (raw_frames, frame_delay_ms) =
        extract_rgba_frames_512(&ffmpeg_bin, &job.source_path, &job.analysis, &spec, decode_fps)
            .await
            .map_err(|e| e.to_string())?;

    let _ = job.workspace.persist_state(
        JobState::GeneratingSticker,
        Some(job.source_path.to_string_lossy().into_owned()),
        job.source_size_bytes,
    );

    let timed_frames: Vec<RgbaFrame512Timed> = raw_frames
        .into_iter()
        .map(|rgba| RgbaFrame512Timed {
            rgba,
            duration_ms: frame_delay_ms,
        })
        .collect();

    // Run CPU-bound libwebp encoding on blocking thread pool
    let (webp_bytes, webp_info) = tokio::task::spawn_blocking(move || {
        let bytes = encode_animated_webp_under_500kb(&timed_frames).map_err(|e| e.to_string())?;
        let info = validate_whatsapp_webp(&bytes, true).map_err(|e| e.to_string())?;
        Ok::<(Vec<u8>, ValidatedWebpInfo), String>((bytes, info))
    })
    .await
    .map_err(|e| format!("encode-failed: Worker join error: {e}"))??;

    let staged_replacement = if req.use_staged_replacement_audio && req.replacement_audio_bytes.is_none() {
        let p = job.workspace.processing_dir.join(STAGED_REPLACEMENT_AUDIO_FILE);
        Some(
            tokio::fs::read(&p)
                .await
                .map_err(|e| format!("audio-missing: Could not read staged replacement audio: {e}"))?,
        )
    } else {
        None
    };
    let effective_replacement = req
        .replacement_audio_bytes
        .as_deref()
        .or(staged_replacement.as_deref());

    let audio_wav_bytes = prepare_synced_audio_wav(
        &ffmpeg_bin,
        &job,
        &req.audio_mode,
        req.start_ms,
        duration_ms,
        req.volume,
        req.audio_start_ms,
        req.audio_end_ms,
        req.audio_offset_ms,
        effective_replacement,
    )
    .await?;

    let effective_audio_mode = if audio_wav_bytes.is_none() {
        "none".to_string()
    } else {
        req.audio_mode.clone()
    };

    if req.cleanup_after {
        if let Ok(mut jobs) = state.jobs.lock() {
            jobs.remove(&req.job_id);
        }
        let _ = state.workspace_mgr.cleanup_job(&req.job_id);
    } else {
        let _ = job.workspace.persist_state(
            JobState::ReadyForEditing,
            Some(job.source_path.to_string_lossy().into_owned()),
            job.source_size_bytes,
        );
    }

    Ok(CommittedVideoStickerDto {
        webp_bytes,
        webp_info,
        audio_wav_bytes,
        duration_ms,
        audio_mode: effective_audio_mode,
    })
}

#[tauri::command]
async fn cmd_export_video_job(
    state: State<'_, AppImportState>,
    req: ExportVideoJobRequest,
) -> Result<Response, String> {
    let job = {
        let jobs = state
            .jobs
            .lock()
            .map_err(|_| "Internal lock poisoned".to_string())?;
        jobs.get(&req.job_id)
            .cloned()
            .ok_or_else(|| "package-invalid: Video job not found or already cleaned up".to_string())?
    };

    if req.end_ms <= req.start_ms {
        return Err("trim-out-of-range: end_ms must exceed start_ms".to_string());
    }
    let duration_ms = req.end_ms - req.start_ms;
    let (ffmpeg_bin, _) =
        resolve_ffmpeg_for_app(state.resource_dir.as_deref(), &state.tool_mgr)?;

    let staged_replacement = if req.use_staged_replacement_audio && req.replacement_audio_bytes.is_none() {
        let p = job.workspace.processing_dir.join(STAGED_REPLACEMENT_AUDIO_FILE);
        Some(
            tokio::fs::read(&p)
                .await
                .map_err(|e| format!("audio-missing: Could not read staged replacement audio: {e}"))?,
        )
    } else {
        None
    };
    let effective_replacement = req
        .replacement_audio_bytes
        .as_deref()
        .or(staged_replacement.as_deref());

    let audio_wav_bytes = prepare_synced_audio_wav(
        &ffmpeg_bin,
        &job,
        &req.audio_mode,
        req.start_ms,
        duration_ms,
        req.volume,
        req.audio_start_ms,
        req.audio_end_ms,
        req.audio_offset_ms,
        effective_replacement,
    )
    .await?;

    let temp_audio_path = if let Some(wav_bytes) = audio_wav_bytes {
        let p = job.workspace.processing_dir.join("export_sync_audio.wav");
        tokio::fs::write(&p, &wav_bytes)
            .await
            .map_err(|e| format!("encode-failed: Write temp audio WAV: {e}"))?;
        Some(p)
    } else {
        None
    };

    let ext = match req.profile {
        VideoContainerProfile::VideoMp4 => "mp4",
        VideoContainerProfile::VideoWebmAlpha => "webm",
    };
    let out_path = job.workspace.output_dir.join(format!("sticker_export.{ext}"));
    let spec = SocialVideoEditSpec {
        start_ms: req.start_ms,
        end_ms: req.end_ms,
        crop_x: req.crop_x,
        crop_y: req.crop_y,
        crop_zoom: req.crop_zoom,
        matte_color_hex: req.matte_color_hex,
    };

    let render_res = render_social_video_export(
        &ffmpeg_bin,
        &job.source_path,
        &job.analysis,
        &spec,
        temp_audio_path.as_deref(),
        req.profile,
        &out_path,
    )
    .await;

    if let Some(p) = &temp_audio_path {
        let _ = tokio::fs::remove_file(p).await;
    }

    render_res.map_err(|e| e.to_string())?;

    let out_bytes = tokio::fs::read(&out_path)
        .await
        .map_err(|e| format!("encode-failed: Read rendered video: {e}"))?;
    let _ = tokio::fs::remove_file(&out_path).await;

    if req.cleanup_after {
        if let Ok(mut jobs) = state.jobs.lock() {
            jobs.remove(&req.job_id);
        }
        let _ = state.workspace_mgr.cleanup_job(&req.job_id);
    }

    Ok(Response::new(out_bytes))
}

#[tauri::command]
async fn cmd_encode_animated_webp_gif(request: Request<'_>) -> Result<Response, String> {
    let bytes = extract_raw_ipc_bytes(&request)?.into_owned();
    let webp = tokio::task::spawn_blocking(move || {
        let gif_frames = decode_gif_frames_512(&bytes).map_err(|e| e.to_string())?;
        let timed: Vec<RgbaFrame512Timed> = gif_frames
            .into_iter()
            .map(|f| RgbaFrame512Timed {
                rgba: f.rgba,
                duration_ms: f.delay_ms.max(8),
            })
            .collect();
        let webp = encode_animated_webp_under_500kb(&timed).map_err(|e| e.to_string())?;
        let _ = validate_whatsapp_webp(&webp, true).map_err(|e| e.to_string())?;
        Ok::<Vec<u8>, String>(webp)
    })
    .await
    .map_err(|e| format!("encode-failed: Worker join error: {e}"))??;
    Ok(Response::new(webp))
}

#[tauri::command]
fn cmd_save_export_to_downloads(
    app: tauri::AppHandle,
    request: Request<'_>,
) -> Result<String, String> {
    let bytes = extract_raw_ipc_bytes(&request)?;
    let file_name = extract_ipc_header(&request, "x-file-name")
        .ok_or_else(|| "Invalid file name".to_string())?;
    let safe_name = PathBuf::from(&file_name)
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Invalid file name".to_string())?
        .to_string();

    let downloads_dir = app
        .path()
        .download_dir()
        .map_err(|e| e.to_string())?
        .join("StikSound");
    let dest = downloads_dir.join(&safe_name);
    atomic_publish_file(&dest, bytes.as_ref()).map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().into_owned())
}

#[tauri::command]
fn cmd_copy_artifact_to_clipboard(request: Request<'_>) -> Result<String, String> {
    let bytes = extract_raw_ipc_bytes(&request)?;
    let file_name = extract_ipc_header(&request, "x-file-name")
        .ok_or_else(|| "Invalid file name".to_string())?;
    let safe_name = sanitize_clipboard_filename(&file_name)?;

    let clipboard_dir = std::env::temp_dir().join("StikSoundClipboard");
    let dest = clipboard_dir.join(&safe_name);
    atomic_publish_file(&dest, bytes.as_ref()).map_err(|e| e.to_string())?;
    let dest_str = dest.to_string_lossy().into_owned();

    #[cfg(target_os = "windows")]
    {
        let escaped = dest_str.replace('\'', "''");
        let ps_script = format!("Set-Clipboard -LiteralPath '{escaped}'");
        let status = std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &ps_script])
            .status()
            .map_err(|e| format!("Clipboard command failed: {e}"))?;
        if !status.success() {
            return Err("Failed to copy file to Windows clipboard".to_string());
        }
    }

    #[cfg(target_os = "macos")]
    {
        let escaped = dest_str.replace('\\', "\\\\").replace('"', "\\\"");
        let osa_script = format!("set the clipboard to (POSIX file \"{escaped}\")");
        let status = std::process::Command::new("osascript")
            .args(["-e", &osa_script])
            .status()
            .map_err(|e| format!("Clipboard command failed: {e}"))?;
        if !status.success() {
            return Err("Failed to copy file to macOS clipboard".to_string());
        }
    }

    Ok(dest_str)
}

#[cfg(target_os = "windows")]
fn ensure_isolated_webview2_data_dir() {
    if std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_some() {
        return;
    }
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let base = PathBuf::from(local_app_data).join("StikSound").join("wv2");
        let _ = fs::create_dir_all(&base);
        // Best-effort cleanup of old unlocked session folders
        if let Ok(entries) = fs::read_dir(&base) {
            for entry in entries.flatten() {
                let _ = fs::remove_dir_all(entry.path());
            }
        }
        let session_dir = base.join(format!("s_{}", std::process::id()));
        let _ = fs::create_dir_all(&session_dir);
        std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &session_dir);
    }
}

fn extract_video_thumb_jpeg(ffmpeg_bin: &Path, source_path: &Path) -> Option<Vec<u8>> {
    let temp_dir = std::env::temp_dir();
    let thumb_path = temp_dir.join(format!(
        "stiksound-thumb-{}-{}.jpg",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));
    let mut cmd = std::process::Command::new(ffmpeg_bin);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd.args([
        "-y",
        "-ss",
        "0.1",
        "-i",
    ])
    .arg(source_path)
    .args([
        "-vframes",
        "1",
        "-vf",
        "scale=256:256:force_original_aspect_ratio=decrease",
        "-q:v",
        "6",
    ])
    .arg(&thumb_path)
    .stdin(std::process::Stdio::null())
    .stdout(std::process::Stdio::null())
    .stderr(std::process::Stdio::null());

    let ok = cmd.status().map(|s| s.success()).unwrap_or(false);
    let bytes = if ok {
        std::fs::read(&thumb_path).ok().filter(|b| !b.is_empty())
    } else {
        None
    };
    let _ = std::fs::remove_file(&thumb_path);
    bytes
}

#[tauri::command]
async fn library_put_job_source(
    app: tauri::AppHandle,
    state: State<'_, AppImportState>,
    job_id: String,
    source_name: String,
) -> Result<library::LibraryEntryDto, String> {
    if !stiksound_social_import::is_safe_job_id(&job_id) {
        return Err("invalid-job-id".to_string());
    }
    let (source_path, format, width, height, duration_ms) = {
        let jobs = state.jobs.lock().map_err(|_| "library-locked".to_string())?;
        let record = jobs.get(&job_id).ok_or_else(|| "missing-job".to_string())?;
        (
            record.source_path.clone(),
            record.analysis.container.clone(),
            record.analysis.display_width,
            record.analysis.display_height,
            record.analysis.duration_ms,
        )
    };
    let ffmpeg_bin =
        resolve_ffmpeg_for_app(state.resource_dir.as_deref(), &state.tool_mgr)
            .ok()
            .map(|(ff, _)| ff);
    let root = library::data_root(&app);
    tauri::async_runtime::spawn_blocking(move || {
        let thumb_bytes = ffmpeg_bin
            .as_deref()
            .and_then(|ff| extract_video_thumb_jpeg(ff, &source_path));
        let thumb_mime = thumb_bytes.as_ref().map(|_| "image/jpeg".to_string());
        library::put_copied_file(
            &root,
            &source_path,
            library::CopiedFileMeta {
                source_name,
                format,
                width: Some(width),
                height: Some(height),
                duration_ms: Some(duration_ms),
                thumb_bytes,
                thumb_mime,
            },
        )
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
async fn library_open_video_job(
    app: tauri::AppHandle,
    state: State<'_, AppImportState>,
    id: String,
) -> Result<ImportedVideoJobDto, String> {
    let root = library::data_root(&app);
    let lookup_id = id.clone();
    let media = tauri::async_runtime::spawn_blocking(move || {
        library::resolve_media_file(&root, &lookup_id)
    })
    .await
    .map_err(|err| err.to_string())??
    .ok_or_else(|| "missing-library-file".to_string())?;

    if media.kind != "video" {
        return Err("unsupported-video: Selected library entry is not a video".to_string());
    }

    let (ffmpeg_bin, ffprobe_bin) =
        resolve_ffmpeg_for_app(state.resource_dir.as_deref(), &state.tool_mgr)?;

    let workspace = state.workspace_mgr.create_job().map_err(|e| e.to_string())?;
    let container = match media.format.as_str() {
        "mov" => "mov",
        "webm" => "webm",
        _ => "mp4",
    };
    let source_path = workspace.source_dir.join(format!("source.{container}"));
    let size_bytes = match tokio::fs::copy(&media.path, &source_path).await {
        Ok(len) if len > 0 => len,
        Ok(_) => {
            let _ = state.workspace_mgr.cleanup_job(&workspace.job_id);
            return Err("unsupported-video: Selected video file is empty".to_string());
        }
        Err(e) => {
            let _ = state.workspace_mgr.cleanup_job(&workspace.job_id);
            return Err(format!("encode-failed: Failed to stage library video: {e}"));
        }
    };

    let title = Path::new(&media.source_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .map(|s| s.chars().take(120).collect());

    let metadata = SocialVideoMetadata {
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
    };

    finalize_imported_video_job(
        &state,
        workspace,
        source_path,
        container,
        size_bytes,
        metadata,
        &ffmpeg_bin,
        &ffprobe_bin,
    )
    .await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "windows")]
    ensure_isolated_webview2_data_dir();

    let jobs_registry: ActiveJobRegistry = Arc::new(Mutex::new(HashMap::new()));
    let protocol_registry = jobs_registry.clone();

    tauri::Builder::default()
        .register_uri_scheme_protocol("stiksound-job", move |ctx, request| {
            let root = library::data_root(ctx.app_handle());
            handle_job_protocol(&protocol_registry, Some(&root), request)
        })
        .setup(move |app| {
            let cache_base = app
                .path()
                .app_cache_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("StikSound"))
                .join("ephemeral-jobs");
            let tools_base = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("StikSound"))
                .join("tools");
            let resource_dir = app.path().resource_dir().ok();

            let workspace_mgr = TemporaryWorkspaceManager::new(cache_base)
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))?;

            // Crash-recovery janitor: purge orphaned job-* folders from dead PIDs on startup
            let _ = workspace_mgr.recover_stale_jobs();

            let state = AppImportState {
                workspace_mgr,
                tool_mgr: ToolManager::new(tools_base),
                jobs: jobs_registry,
                cancel_flags: Arc::new(Mutex::new(HashMap::new())),
                import_semaphore: Arc::new(tokio::sync::Semaphore::new(1)),
                resource_dir,
            };
            app.manage(state);
            Ok(())
        })
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                if let Some(state) = window.try_state::<AppImportState>() {
                    if let Ok(flags) = state.cancel_flags.lock() {
                        for flag in flags.values() {
                            flag.store(true, Ordering::Relaxed);
                        }
                    }
                    if let Ok(mut jobs) = state.jobs.lock() {
                        for (id, _) in jobs.drain() {
                            let _ = state.workspace_mgr.cleanup_job(&id);
                        }
                    }
                    state.workspace_mgr.remove_process_lock();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            cmd_probe_image,
            cmd_probe_audio,
            cmd_save_export_to_downloads,
            cmd_copy_artifact_to_clipboard,
            cmd_fetch_myinstants,
            cmd_extractor_status,
            cmd_install_extractor,
            cmd_import_social_video,
            cmd_import_local_video_bytes,
            cmd_import_local_video_path,
            cmd_stage_job_replacement_audio,
            cmd_cancel_video_job,
            cmd_cleanup_all_video_jobs,
            cmd_commit_video_sticker,
            cmd_export_video_job,
            cmd_encode_animated_webp_gif,
            library::library_status,
            library::library_set_consent,
            library::library_set_auto_save,
            library::library_list,
            library::library_put,
            library::library_get,
            library::library_touch,
            library::library_delete,
            library::library_toggle_favorite,
            library::library_rename_entry,
            library::library_list_collections,
            library::library_create_collection,
            library::library_rename_collection,
            library::library_delete_collection,
            library::library_set_entry_collections,
            library::library_open_folder,
            library_put_job_source,
            library_open_video_job
        ])
        .run(tauri::generate_context!())
        .expect("error while running StikSound desktop application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_myinstants_urls_strictly() {
        assert!(validate_myinstants_url("https://www.myinstants.com/en/instant/vine-boom/").is_ok());
        assert!(validate_myinstants_url("https://myinstants.com/media/sounds/boom.mp3").is_ok());
        assert!(validate_myinstants_url("http://www.myinstants.com/media/sounds/boom.mp3").is_err());
        assert!(validate_myinstants_url("https://user:pass@www.myinstants.com/a").is_err());
        assert!(validate_myinstants_url("https://www.myinstants.com:8443/a").is_err());
        assert!(validate_myinstants_url("https://evil.example/a.mp3").is_err());
    }

    #[test]
    fn chooses_15fps_decode_for_5s_clips_and_12fps_for_longer_clips() {
        assert_eq!(target_animated_webp_decode_fps(1_000), 15);
        assert_eq!(target_animated_webp_decode_fps(5_000), 15);
        assert_eq!(target_animated_webp_decode_fps(5_200), 15);
        assert_eq!(target_animated_webp_decode_fps(5_201), 12);
        assert_eq!(target_animated_webp_decode_fps(10_000), 12);
    }

    #[test]
    fn decodes_percent_encoded_unicode_ipc_headers() {
        assert_eq!(
            decode_percent_header("mi%20video%20caf%C3%A9.mp4"),
            "mi video café.mp4"
        );
        assert_eq!(decode_percent_header("plain-name_1.webm"), "plain-name_1.webm");
    }

    #[test]
    fn sanitizes_clipboard_filenames_and_maps_container_mimes() {
        assert_eq!(
            sanitize_clipboard_filename("../../my sticker (1).mp4").unwrap(),
            "my_sticker__1_.mp4"
        );
        assert_eq!(container_to_mime("mp4"), "video/mp4");
        assert_eq!(container_to_mime("mov"), "video/quicktime");
        assert_eq!(container_to_mime("webm"), "video/webm");
    }

    #[test]
    fn tauri_csp_allows_binary_ipc_protocol() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let csp = conf["app"]["security"]["csp"].as_str().unwrap();
        let connect_src = csp
            .split(';')
            .map(str::trim)
            .find(|d| d.starts_with("connect-src "))
            .expect("CSP must declare connect-src");
        assert!(
            connect_src.contains("ipc:"),
            "connect-src must allow ipc: for macOS/Linux binary IPC: {connect_src}"
        );
        assert!(
            connect_src.contains("http://ipc.localhost"),
            "connect-src must allow http://ipc.localhost for Windows WebView2 binary IPC: {connect_src}"
        );
        assert!(
            connect_src.contains("https://ipc.localhost"),
            "connect-src must allow https://ipc.localhost: {connect_src}"
        );
    }

    #[test]
    fn decodes_raw_and_json_fallback_ipc_byte_payloads() {
        let raw = InvokeBody::Raw(vec![0x89, 0x50, 0x4E, 0x47]);
        let decoded_raw = decode_ipc_body(&raw).unwrap();
        assert!(matches!(decoded_raw, Cow::Borrowed(_)));
        assert_eq!(decoded_raw.as_ref(), &[0x89, 0x50, 0x4E, 0x47]);

        let json_arr = InvokeBody::Json(serde_json::json!([137, 80, 78, 71]));
        assert_eq!(decode_ipc_body(&json_arr).unwrap().as_ref(), &[0x89, 0x50, 0x4E, 0x47]);

        let json_typed_obj =
            InvokeBody::Json(serde_json::json!({ "0": 137, "1": 80, "2": 78, "3": 71 }));
        assert_eq!(
            decode_ipc_body(&json_typed_obj).unwrap().as_ref(),
            &[0x89, 0x50, 0x4E, 0x47]
        );

        let invalid = InvokeBody::Json(serde_json::json!({ "bad": "payload" }));
        assert!(decode_ipc_body(&invalid).is_err());
    }

    #[test]
    fn macos_info_plist_declares_camera_and_microphone_usage_descriptions() {
        let plist = include_str!("../Info.plist");
        assert!(
            plist.contains("<key>NSCameraUsageDescription</key>"),
            "Info.plist must declare NSCameraUsageDescription for macOS camera capture"
        );
        assert!(
            plist.contains("<key>NSMicrophoneUsageDescription</key>"),
            "Info.plist must declare NSMicrophoneUsageDescription for macOS audio recording"
        );
    }
}
