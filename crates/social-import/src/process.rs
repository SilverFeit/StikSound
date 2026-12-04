use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::process::Command;
use url::Url;
use zip::ZipArchive;

use crate::dns_guard::build_dns_pinned_client;
use crate::error::SocialImportError;

const MAX_TOOL_ARCHIVE_BYTES: usize = 90 * 1024 * 1024;
const MAX_FFMPEG_ARCHIVE_BYTES: usize = 220 * 1024 * 1024;
/// Official LGPLv2.1+ FFmpeg archived end-of-month release (immutable tag + pinned SHA-256,
/// shared builds with user-replaceable DLLs). Never pulls the floating `latest` tag by default.
pub const PINNED_FFMPEG_RELEASE_TAG: &str = "autobuild-2026-10-31-12-59";
pub const PINNED_FFMPEG_WIN64_ASSET: &str = "ffmpeg-N-128227-g4811625b5f-win64-lgpl-shared.zip";
pub const PINNED_FFMPEG_WIN64_SHA256: &str =
    "df0064c654faad1537cbf31c399cd93d3aaf6147e23de094a62884ecd480a6bf";
pub const PINNED_FFMPEG_WINARM64_ASSET: &str =
    "ffmpeg-N-128227-g4811625b5f-winarm64-lgpl-shared.zip";
pub const PINNED_FFMPEG_WINARM64_SHA256: &str =
    "0f868457e9e56c09d8c1d5d22b66348b69d8f20e558e90e71968dd24639fc5e1";
const FFMPEG_RELEASES_ROOT_URL: &str =
    "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download";
/// Pinned official `yt-dlp` release tag so upstream extractor updates are deliberate and reproducible.
pub const PINNED_YTDLP_VERSION: &str = "2026.11.23";
const ALLOWED_TOOL_HOSTS: &[&str] = &[
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PinnedFfmpegRelease {
    pub tag: String,
    pub asset_name: String,
    pub pinned_sha256: Option<String>,
}

/// Resolves the Windows LGPL FFmpeg release tag, archive filename, and hardcoded SHA-256.
/// Uses the immutable archived release by default; allows deliberate overrides only when BOTH
/// `STIKSOUND_FFMPEG_TAG` and `STIKSOUND_FFMPEG_ASSET` are provided with safe characters.
pub fn resolve_ffmpeg_release(is_arm64: bool) -> PinnedFfmpegRelease {
    if let (Ok(raw_tag), Ok(raw_asset)) = (
        std::env::var("STIKSOUND_FFMPEG_TAG"),
        std::env::var("STIKSOUND_FFMPEG_ASSET"),
    ) {
        let tag = raw_tag.trim();
        let asset = raw_asset.trim();
        let safe_tag = !tag.is_empty()
            && tag.len() <= 64
            && tag != "latest"
            && tag
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'));
        let safe_asset = !asset.is_empty()
            && asset.len() <= 128
            && asset.ends_with(".zip")
            && asset
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'));
        if safe_tag && safe_asset {
            return PinnedFfmpegRelease {
                tag: tag.to_string(),
                asset_name: asset.to_string(),
                pinned_sha256: None,
            };
        }
    }
    if is_arm64 {
        PinnedFfmpegRelease {
            tag: PINNED_FFMPEG_RELEASE_TAG.to_string(),
            asset_name: PINNED_FFMPEG_WINARM64_ASSET.to_string(),
            pinned_sha256: Some(PINNED_FFMPEG_WINARM64_SHA256.to_string()),
        }
    } else {
        PinnedFfmpegRelease {
            tag: PINNED_FFMPEG_RELEASE_TAG.to_string(),
            asset_name: PINNED_FFMPEG_WIN64_ASSET.to_string(),
            pinned_sha256: Some(PINNED_FFMPEG_WIN64_SHA256.to_string()),
        }
    }
}

/// Resolves the `yt-dlp` release version to install, honoring `STIKSOUND_YTDLP_VERSION`
/// when formatted strictly as a dotted numeric release tag (e.g. `2026.11.23`).
pub fn resolve_ytdlp_download_version() -> String {
    if let Ok(raw) = std::env::var("STIKSOUND_YTDLP_VERSION") {
        let trimmed = raw.trim();
        if !trimmed.is_empty()
            && trimmed.len() <= 32
            && trimmed.chars().all(|c| c.is_ascii_digit() || c == '.')
            && !trimmed.starts_with('.')
            && !trimmed.ends_with('.')
        {
            return trimmed.to_string();
        }
    }
    PINNED_YTDLP_VERSION.to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtractorToolStatus {
    pub available: bool,
    pub source: String, // "managed" | "system" | "missing"
    pub path: Option<String>,
    pub version: Option<String>,
    #[serde(default)]
    pub ffmpeg_available: bool,
    #[serde(default)]
    pub ffmpeg_source: Option<String>,
    #[serde(default)]
    pub ffmpeg_auto_installable: bool,
}

/// Computes lowercase hex SHA-256 of bytes.
pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for b in digest {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

/// Parses a `SHA2-256SUMS` file and verifies that `target_filename` matches `bytes`.
pub fn verify_sha256_manifest(
    sums_text: &str,
    target_filename: &str,
    bytes: &[u8],
) -> Result<(), SocialImportError> {
    let expected = sums_text
        .lines()
        .find_map(|line| {
            let mut parts = line.split_whitespace();
            let hash = parts.next()?;
            let name = parts.next()?.trim_start_matches('*');
            if name == target_filename && hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit()) {
                Some(hash.to_ascii_lowercase())
            } else {
                None
            }
        })
        .ok_or_else(|| {
            SocialImportError::RemoteUnavailable(format!(
                "SHA2-256SUMS missing entry for {target_filename}"
            ))
        })?;

    let actual = sha256_hex(bytes);
    if actual != expected {
        return Err(SocialImportError::RemoteUnavailable(format!(
            "SHA-256 mismatch for {target_filename}: expected {expected}, got {actual}"
        )));
    }
    Ok(())
}

/// Scrubs cookies, auth headers, and query strings from diagnostic log lines.
pub fn scrub_log_line(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for token in raw.split_whitespace() {
        if !out.is_empty() {
            out.push(' ');
        }
        let lower = token.to_ascii_lowercase();
        if lower.contains("sessionid=")
            || lower.contains("csrftoken=")
            || lower.contains("cookie:")
            || lower.contains("authorization:")
            || lower.contains("bearer")
        {
            out.push_str("[REDACTED]");
        } else if token.starts_with("http://") || token.starts_with("https://") {
            out.push_str(&crate::url_resolver::redact_url_for_log(token));
        } else {
            out.push_str(token);
        }
    }
    out
}

/// Configures a `tokio::process::Command` with process-group isolation (Unix),
/// `CREATE_NO_WINDOW` (Windows), and a scrubbed temporary working environment.
pub fn configure_isolated_command(binary: &Path, temp_dir: &Path) -> Command {
    let mut cmd = Command::new(binary);
    cmd.kill_on_drop(true);
    cmd.env("TMPDIR", temp_dir);
    cmd.env("TEMP", temp_dir);
    cmd.env("TMP", temp_dir);
    // Explicitly remove proxy/cookie-like overrides if unintended
    cmd.env_remove("YT_DLP_CONFIG");

    #[cfg(unix)]
    {
        cmd.process_group(0);
    }

    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    cmd
}

/// Kills a spawned process and its process group / subtree immediately.
pub async fn kill_child_tree(child: &mut tokio::process::Child) {
    #[cfg(unix)]
    if let Some(pid) = child.id() {
        extern "C" {
            fn kill(pid: i32, sig: i32) -> i32;
        }
        // Negative PID sends SIGKILL to the entire process group created via process_group(0)
        unsafe {
            kill(-(pid as i32), 9);
        }
    }

    #[cfg(windows)]
    if let Some(pid) = child.id() {
        let _ = std::process::Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .status();
    }

    let _ = child.kill().await;
    let _ = child.wait().await;
}

/// Manages discovery and opt-in SHA-256-verified installation of the standalone `--onedir` yt-dlp tool.
#[derive(Debug, Clone)]
pub struct ToolManager {
    tools_root: PathBuf,
}

impl ToolManager {
    pub fn new(tools_root: PathBuf) -> Self {
        Self { tools_root }
    }

    pub fn managed_ytdlp_dir(&self) -> PathBuf {
        self.tools_root.join("yt-dlp")
    }

    pub fn managed_ffmpeg_dir(&self) -> PathBuf {
        self.tools_root.join("ffmpeg")
    }

    pub fn managed_ffmpeg_binaries(&self) -> (PathBuf, PathBuf) {
        let dir = self.managed_ffmpeg_dir();
        if cfg!(target_os = "windows") {
            (dir.join("ffmpeg.exe"), dir.join("ffprobe.exe"))
        } else {
            (dir.join("ffmpeg"), dir.join("ffprobe"))
        }
    }

    pub fn resolve_managed_ffmpeg_binaries(&self) -> Option<(PathBuf, PathBuf)> {
        let (ff, fp) = self.managed_ffmpeg_binaries();
        if ff.is_file() && fp.is_file() {
            Some((ff, fp))
        } else {
            None
        }
    }

    pub fn managed_ytdlp_binary(&self) -> PathBuf {
        let dir = self.managed_ytdlp_dir();
        if cfg!(target_os = "windows") {
            dir.join("yt-dlp.exe")
        } else if cfg!(target_os = "macos") {
            let onedir = dir.join("yt-dlp_macos");
            if onedir.exists() {
                onedir
            } else {
                dir.join("yt-dlp")
            }
        } else {
            dir.join("yt-dlp")
        }
    }

    /// Resolves the `yt-dlp` binary strictly preferring deliberate/pinned installations:
    /// 1. Explicit `STIKSOUND_YTDLP` override (`"env"`)
    /// 2. Managed SHA-256-verified pinned binary under `app_data_dir/tools/yt-dlp` (`"managed"`)
    /// 3. System `PATH` binary (`"system"`) ONLY when `STIKSOUND_ALLOW_SYSTEM_YTDLP=1` is explicitly set,
    ///    so an unpinned ambient `yt-dlp` on PATH never silently preempts installing the pinned release.
    pub fn resolve_ytdlp_binary(&self) -> Option<(PathBuf, &'static str)> {
        if let Ok(explicit) = std::env::var("STIKSOUND_YTDLP") {
            let trimmed = explicit.trim();
            if !trimmed.is_empty() {
                let p = PathBuf::from(trimmed);
                if p.is_file() {
                    return Some((p, "env"));
                }
            }
        }
        let managed = self.managed_ytdlp_binary();
        if managed.is_file() {
            return Some((managed, "managed"));
        }
        let allow_system = std::env::var("STIKSOUND_ALLOW_SYSTEM_YTDLP")
            .ok()
            .map(|v| matches!(v.trim(), "1" | "true" | "TRUE" | "yes"))
            .unwrap_or(false);
        if allow_system {
            if let Some(sys) = find_on_path(if cfg!(target_os = "windows") {
                "yt-dlp.exe"
            } else {
                "yt-dlp"
            }) {
                return Some((sys, "system"));
            }
        }
        None
    }

    pub async fn status(&self) -> ExtractorToolStatus {
        let managed_ffmpeg = self.resolve_managed_ffmpeg_binaries().is_some();
        let ffmpeg_source = Some(if managed_ffmpeg { "managed" } else { "missing" }.to_string());
        let ffmpeg_auto_installable = cfg!(target_os = "windows");

        let Some((bin, source)) = self.resolve_ytdlp_binary() else {
            return ExtractorToolStatus {
                available: false,
                source: "missing".to_string(),
                path: None,
                version: None,
                ffmpeg_available: managed_ffmpeg,
                ffmpeg_source,
                ffmpeg_auto_installable,
            };
        };

        let mut cmd = Command::new(&bin);
        cmd.arg("--version");
        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let ver = cmd
            .output()
            .await
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .filter(|s| !s.is_empty());

        ExtractorToolStatus {
            available: ver.is_some(),
            source: source.to_string(),
            path: Some(bin.to_string_lossy().into_owned()),
            version: ver,
            ffmpeg_available: managed_ffmpeg,
            ffmpeg_source,
            ffmpeg_auto_installable,
        }
    }

    /// Opt-in download of the official yt-dlp `--onedir` archive, verified via `SHA2-256SUMS`.
    pub async fn install_managed_ytdlp(&self) -> Result<ExtractorToolStatus, SocialImportError> {
        let asset_name = if cfg!(target_os = "windows") {
            if cfg!(target_arch = "aarch64") {
                "yt-dlp_win_arm64.zip"
            } else {
                "yt-dlp_win.zip"
            }
        } else if cfg!(target_os = "macos") {
            "yt-dlp_macos.zip"
        } else if cfg!(target_arch = "aarch64") {
            "yt-dlp_linux_aarch64.zip"
        } else {
            "yt-dlp_linux.zip"
        };

        let version = resolve_ytdlp_download_version();
        let sums_url =
            format!("https://github.com/yt-dlp/yt-dlp/releases/download/{version}/SHA2-256SUMS");
        let asset_url =
            format!("https://github.com/yt-dlp/yt-dlp/releases/download/{version}/{asset_name}");

        let sums_bytes =
            download_allowlisted_asset(&sums_url, 256 * 1024, Duration::from_secs(60)).await?;
        let sums_text = String::from_utf8(sums_bytes).map_err(|_| {
            SocialImportError::RemoteUnavailable("Invalid UTF-8 in SHA2-256SUMS".to_string())
        })?;
        let archive_bytes = download_allowlisted_asset(
            &asset_url,
            MAX_TOOL_ARCHIVE_BYTES,
            Duration::from_secs(120),
        )
        .await?;
        verify_sha256_manifest(&sums_text, asset_name, &archive_bytes)?;

        let staging = self.tools_root.join(format!("yt-dlp-staging-{}", std::process::id()));
        let _ = fs::remove_dir_all(&staging);
        fs::create_dir_all(&staging)
            .map_err(|e| SocialImportError::Internal(format!("Create staging dir: {e}")))?;

        extract_safe_tool_zip(&archive_bytes, &staging)?;

        let final_dir = self.managed_ytdlp_dir();
        let backup_dir = self.tools_root.join(format!("yt-dlp-old-{}", std::process::id()));
        let _ = fs::remove_dir_all(&backup_dir);
        if final_dir.exists() {
            let _ = fs::rename(&final_dir, &backup_dir);
        }
        if let Err(e) = fs::rename(&staging, &final_dir) {
            if backup_dir.exists() {
                let _ = fs::rename(&backup_dir, &final_dir);
            }
            let _ = fs::remove_dir_all(&staging);
            return Err(SocialImportError::Internal(format!("Install swap failed: {e}")));
        }
        let _ = fs::remove_dir_all(&backup_dir);

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let bin = self.managed_ytdlp_binary();
            if bin.exists() {
                let _ = fs::set_permissions(&bin, fs::Permissions::from_mode(0o755));
            }
        }

        Ok(self.status().await)
    }

    /// Opt-in download of pinned official LGPLv2.1+ FFmpeg/FFprobe shared binaries on Windows,
    /// verified against both the release `checksums.sha256` manifest and the pinned SHA-256 digest.
    pub async fn install_managed_ffmpeg(&self) -> Result<(PathBuf, PathBuf), SocialImportError> {
        if !cfg!(target_os = "windows") {
            return Err(SocialImportError::FfmpegUnavailable(
                "Automatic FFmpeg download is currently supported on Windows; on macOS install FFmpeg via Homebrew (`brew install ffmpeg`) or set STIKSOUND_FFMPEG"
                    .to_string(),
            ));
        }

        let release = resolve_ffmpeg_release(cfg!(target_arch = "aarch64"));
        let base_url = format!("{FFMPEG_RELEASES_ROOT_URL}/{}", release.tag);
        let sums_url = format!("{base_url}/checksums.sha256");
        let asset_url = format!("{base_url}/{}", release.asset_name);

        let sums_bytes =
            download_allowlisted_asset(&sums_url, 256 * 1024, Duration::from_secs(60)).await?;
        let sums_text = String::from_utf8(sums_bytes).map_err(|_| {
            SocialImportError::RemoteUnavailable("Invalid UTF-8 in checksums.sha256".to_string())
        })?;
        let archive_bytes = download_allowlisted_asset(
            &asset_url,
            MAX_FFMPEG_ARCHIVE_BYTES,
            Duration::from_secs(300),
        )
        .await?;
        verify_sha256_manifest(&sums_text, &release.asset_name, &archive_bytes)?;
        if let Some(pinned_hash) = &release.pinned_sha256 {
            let actual = sha256_hex(&archive_bytes);
            if actual != *pinned_hash {
                return Err(SocialImportError::RemoteUnavailable(format!(
                    "Pinned SHA-256 mismatch for {}: expected {pinned_hash}, got {actual}",
                    release.asset_name
                )));
            }
        }

        let staging = self
            .tools_root
            .join(format!("ffmpeg-staging-{}", std::process::id()));
        let _ = fs::remove_dir_all(&staging);
        fs::create_dir_all(&staging)
            .map_err(|e| SocialImportError::Internal(format!("Create ffmpeg staging dir: {e}")))?;

        extract_safe_ffmpeg_zip(&archive_bytes, &staging)?;

        let final_dir = self.managed_ffmpeg_dir();
        let backup_dir = self
            .tools_root
            .join(format!("ffmpeg-old-{}", std::process::id()));
        let _ = fs::remove_dir_all(&backup_dir);
        if final_dir.exists() {
            let _ = fs::rename(&final_dir, &backup_dir);
        }
        if let Err(e) = fs::rename(&staging, &final_dir) {
            if backup_dir.exists() {
                let _ = fs::rename(&backup_dir, &final_dir);
            }
            let _ = fs::remove_dir_all(&staging);
            return Err(SocialImportError::Internal(format!(
                "FFmpeg install swap failed: {e}"
            )));
        }
        let _ = fs::remove_dir_all(&backup_dir);

        self.resolve_managed_ffmpeg_binaries().ok_or_else(|| {
            SocialImportError::Internal(
                "FFmpeg installation completed without ffmpeg.exe/ffprobe.exe".to_string(),
            )
        })
    }
}

async fn download_allowlisted_asset(
    initial_url: &str,
    max_bytes: usize,
    timeout: Duration,
) -> Result<Vec<u8>, SocialImportError> {
    let client = build_dns_pinned_client("StikSound/2.0", timeout)
        .map_err(|e| SocialImportError::RemoteUnavailable(format!("HTTP client failed: {e}")))?;
    let mut current = Url::parse(initial_url)
        .map_err(|_| SocialImportError::UrlRejected("Malformed tool URL".to_string()))?;

    for hop in 0..=4 {
        let host = current
            .host_str()
            .unwrap_or_default()
            .to_ascii_lowercase();
        if current.scheme() != "https" || !ALLOWED_TOOL_HOSTS.contains(&host.as_str()) {
            return Err(SocialImportError::UrlRejected(format!(
                "Disallowed tool download host: {host}"
            )));
        }
        let resp = client
            .get(current.as_str())
            .send()
            .await
            .map_err(|e| SocialImportError::RemoteUnavailable(format!("Tool download failed: {e}")))?;

        if resp.status().is_redirection() {
            if hop == 4 {
                return Err(SocialImportError::UrlRejected("Too many redirects".to_string()));
            }
            let loc = resp
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| SocialImportError::UrlRejected("Missing Location".to_string()))?;
            current = current
                .join(loc)
                .map_err(|_| SocialImportError::UrlRejected("Invalid redirect".to_string()))?;
            continue;
        }
        if !resp.status().is_success() {
            return Err(SocialImportError::RemoteUnavailable(format!(
                "HTTP {} downloading tool",
                resp.status().as_u16()
            )));
        }
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| SocialImportError::RemoteUnavailable(format!("Read body failed: {e}")))?;
        if bytes.len() > max_bytes {
            return Err(SocialImportError::FileTooLarge("Tool archive exceeds size limit".to_string()));
        }
        return Ok(bytes.to_vec());
    }
    Err(SocialImportError::UrlRejected("Redirect limit exceeded".to_string()))
}

fn extract_safe_tool_zip(zip_bytes: &[u8], dest: &Path) -> Result<(), SocialImportError> {
    let mut archive = ZipArchive::new(Cursor::new(zip_bytes))
        .map_err(|e| SocialImportError::Internal(format!("Invalid tool zip: {e}")))?;
    let mut total_uncompressed: u64 = 0;
    const MAX_EXTRACTED_BYTES: u64 = 250 * 1024 * 1024;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| SocialImportError::Internal(format!("Zip entry read: {e}")))?;
        let rel = entry.name().to_string();
        let rel_path = Path::new(&rel);
        if rel_path.components().any(|c| {
            matches!(
                c,
                Component::ParentDir | Component::RootDir | Component::Prefix(_)
            )
        }) {
            return Err(SocialImportError::Internal(format!(
                "Unsafe zip path in tool archive: {rel}"
            )));
        }
        let out_path = dest.join(rel_path);
        if entry.is_dir() {
            fs::create_dir_all(&out_path)
                .map_err(|e| SocialImportError::Internal(format!("Create dir: {e}")))?;
            continue;
        }
        if let Some(parent) = out_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| SocialImportError::Internal(format!("Create parent: {e}")))?;
        }
        let mut buf = Vec::new();
        let mut limited = (&mut entry).take(MAX_EXTRACTED_BYTES + 1);
        limited
            .read_to_end(&mut buf)
            .map_err(|e| SocialImportError::Internal(format!("Extract read: {e}")))?;
        total_uncompressed = total_uncompressed.saturating_add(buf.len() as u64);
        if total_uncompressed > MAX_EXTRACTED_BYTES {
            return Err(SocialImportError::FileTooLarge(
                "Tool archive expanded beyond 250 MiB limit".to_string(),
            ));
        }
        let mut out_file = fs::File::create(&out_path)
            .map_err(|e| SocialImportError::Internal(format!("Create file: {e}")))?;
        out_file
            .write_all(&buf)
            .map_err(|e| SocialImportError::Internal(format!("Write file: {e}")))?;

        #[cfg(unix)]
        if let Some(mode) = entry.unix_mode() {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&out_path, fs::Permissions::from_mode(mode & 0o777));
        }
    }
    Ok(())
}

/// Safely extracts only runtime binaries (`ffmpeg.exe`, `ffprobe.exe`, `*.dll`) and `LICENSE.txt`
/// from an official LGPL FFmpeg shared zip archive flat into `dest`.
fn extract_safe_ffmpeg_zip(zip_bytes: &[u8], dest: &Path) -> Result<(), SocialImportError> {
    let mut archive = ZipArchive::new(Cursor::new(zip_bytes))
        .map_err(|e| SocialImportError::Internal(format!("Invalid ffmpeg zip: {e}")))?;
    let mut total_uncompressed: u64 = 0;
    const MAX_FFMPEG_EXTRACTED_BYTES: u64 = 350 * 1024 * 1024;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| SocialImportError::Internal(format!("FFmpeg zip entry read: {e}")))?;
        if entry.is_dir() {
            continue;
        }
        let rel = entry.name().to_string();
        let rel_path = Path::new(&rel);
        if rel_path.components().any(|c| {
            matches!(
                c,
                Component::ParentDir | Component::RootDir | Component::Prefix(_)
            )
        }) {
            return Err(SocialImportError::Internal(format!(
                "Unsafe zip path in ffmpeg archive: {rel}"
            )));
        }

        let normalized = rel.replace('\\', "/");
        let segments: Vec<&str> = normalized.split('/').filter(|s| !s.is_empty()).collect();
        let Some(&file_name) = segments.last() else {
            continue;
        };
        let lower_name = file_name.to_ascii_lowercase();
        let in_bin_dir = segments.len() >= 2
            && segments[segments.len() - 2].eq_ignore_ascii_case("bin");
        let is_top_or_nested_license = lower_name == "license.txt" && segments.len() <= 2;

        let target_name = if (in_bin_dir || segments.len() == 1)
            && (lower_name == "ffmpeg.exe"
                || lower_name == "ffprobe.exe"
                || lower_name.ends_with(".dll"))
        {
            file_name
        } else if is_top_or_nested_license {
            "LICENSE.txt"
        } else {
            continue;
        };

        let mut buf = Vec::new();
        let mut limited = (&mut entry).take(MAX_FFMPEG_EXTRACTED_BYTES + 1);
        limited
            .read_to_end(&mut buf)
            .map_err(|e| SocialImportError::Internal(format!("FFmpeg extract read: {e}")))?;
        total_uncompressed = total_uncompressed.saturating_add(buf.len() as u64);
        if total_uncompressed > MAX_FFMPEG_EXTRACTED_BYTES {
            return Err(SocialImportError::FileTooLarge(
                "FFmpeg archive expanded beyond 350 MiB limit".to_string(),
            ));
        }

        let out_path = dest.join(target_name);
        let mut out_file = fs::File::create(&out_path)
            .map_err(|e| SocialImportError::Internal(format!("Create ffmpeg file: {e}")))?;
        out_file
            .write_all(&buf)
            .map_err(|e| SocialImportError::Internal(format!("Write ffmpeg file: {e}")))?;
    }

    if !dest.join("ffmpeg.exe").is_file() || !dest.join("ffprobe.exe").is_file() {
        return Err(SocialImportError::Internal(
            "FFmpeg archive did not contain both ffmpeg.exe and ffprobe.exe".to_string(),
        ));
    }
    Ok(())
}

fn find_on_path(binary_name: &str) -> Option<PathBuf> {
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(binary_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    #[cfg(unix)]
    {
        for dir in ["/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin"] {
            let candidate = Path::new(dir).join(binary_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
        if let Some(home) = std::env::var_os("HOME") {
            let candidate = PathBuf::from(home).join(".local/bin").join(binary_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verifies_sha256_manifest_and_rejects_tampering() {
        let payload = b"stiksound-test-binary";
        let digest = sha256_hex(payload);
        let sums = format!("{digest}  yt-dlp_macos.zip\n");
        assert!(verify_sha256_manifest(&sums, "yt-dlp_macos.zip", payload).is_ok());
        assert!(verify_sha256_manifest(&sums, "yt-dlp_macos.zip", b"tampered").is_err());
        assert!(verify_sha256_manifest(&sums, "missing.zip", payload).is_err());
    }

    #[test]
    fn scrubs_sensitive_tokens_from_logs() {
        let cleaned = scrub_log_line(
            "GET https://www.instagram.com/reel/abc/?igsh=secret Cookie: sessionid=12345 Authorization: Bearer xyz",
        );
        assert!(!cleaned.contains("igsh=secret"));
        assert!(!cleaned.contains("sessionid=12345"));
        assert!(cleaned.contains("[REDACTED]"));
        assert!(cleaned.contains("https://www.instagram.com/reel/abc/"));
    }

    #[test]
    fn resolves_pinned_ytdlp_version_by_default() {
        let resolved = resolve_ytdlp_download_version();
        assert_eq!(resolved, PINNED_YTDLP_VERSION);
        assert!(resolved.chars().all(|c| c.is_ascii_digit() || c == '.'));
    }

    #[test]
    fn resolves_immutable_pinned_ffmpeg_release_with_sha256_not_latest() {
        let win64 = resolve_ffmpeg_release(false);
        assert_eq!(win64.tag, PINNED_FFMPEG_RELEASE_TAG);
        assert_ne!(win64.tag, "latest");
        assert!(!win64.asset_name.contains("latest"));
        assert_eq!(win64.asset_name, PINNED_FFMPEG_WIN64_ASSET);
        assert_eq!(win64.pinned_sha256.as_deref(), Some(PINNED_FFMPEG_WIN64_SHA256));
        assert_eq!(PINNED_FFMPEG_WIN64_SHA256.len(), 64);

        let winarm64 = resolve_ffmpeg_release(true);
        assert_eq!(winarm64.tag, PINNED_FFMPEG_RELEASE_TAG);
        assert_eq!(winarm64.asset_name, PINNED_FFMPEG_WINARM64_ASSET);
        assert_eq!(winarm64.pinned_sha256.as_deref(), Some(PINNED_FFMPEG_WINARM64_SHA256));
        assert_eq!(PINNED_FFMPEG_WINARM64_SHA256.len(), 64);
    }

    #[test]
    fn resolve_ytdlp_prefers_managed_over_ambient_path_by_default() {
        let tmp = std::env::temp_dir().join(format!("stiksound_ytdlp_pin_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let mgr = ToolManager::new(tmp.clone());

        // Without managed binary and without STIKSOUND_ALLOW_SYSTEM_YTDLP, does not silently bind PATH
        if std::env::var_os("STIKSOUND_YTDLP").is_none()
            && std::env::var_os("STIKSOUND_ALLOW_SYSTEM_YTDLP").is_none()
        {
            assert!(mgr.resolve_ytdlp_binary().is_none());
        }

        // Once managed binary exists, it resolves as "managed"
        let managed_bin = mgr.managed_ytdlp_binary();
        fs::create_dir_all(managed_bin.parent().unwrap()).unwrap();
        fs::write(&managed_bin, b"stub").unwrap();
        if std::env::var_os("STIKSOUND_YTDLP").is_none() {
            let (path, source) = mgr.resolve_ytdlp_binary().unwrap();
            assert_eq!(path, managed_bin);
            assert_eq!(source, "managed");
        }
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn extracts_only_runtime_files_from_ffmpeg_zip_and_rejects_traversal() {
        let mut buf = Cursor::new(Vec::new());
        {
            let mut zw = zip::ZipWriter::new(&mut buf);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file("ffmpeg-master-latest-win64-lgpl-shared/bin/ffmpeg.exe", opts).unwrap();
            zw.write_all(b"fake-ffmpeg").unwrap();
            zw.start_file("ffmpeg-master-latest-win64-lgpl-shared/bin/ffprobe.exe", opts).unwrap();
            zw.write_all(b"fake-ffprobe").unwrap();
            zw.start_file("ffmpeg-master-latest-win64-lgpl-shared/bin/avcodec-62.dll", opts).unwrap();
            zw.write_all(b"fake-dll").unwrap();
            zw.start_file("ffmpeg-master-latest-win64-lgpl-shared/bin/ffplay.exe", opts).unwrap();
            zw.write_all(b"skip-me").unwrap();
            zw.start_file("ffmpeg-master-latest-win64-lgpl-shared/doc/readme.html", opts).unwrap();
            zw.write_all(b"skip-doc").unwrap();
            zw.start_file("ffmpeg-master-latest-win64-lgpl-shared/LICENSE.txt", opts).unwrap();
            zw.write_all(b"LGPLv2.1").unwrap();
            zw.finish().unwrap();
        }

        let tmp = std::env::temp_dir().join(format!("stiksound_ffzip_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();

        extract_safe_ffmpeg_zip(buf.get_ref(), &tmp).unwrap();
        assert!(tmp.join("ffmpeg.exe").is_file());
        assert!(tmp.join("ffprobe.exe").is_file());
        assert!(tmp.join("avcodec-62.dll").is_file());
        assert!(tmp.join("LICENSE.txt").is_file());
        assert!(!tmp.join("ffplay.exe").exists());
        assert!(!tmp.join("readme.html").exists());

        let _ = fs::remove_dir_all(&tmp);

        // Reject Zip Slip path traversal
        let mut bad = Cursor::new(Vec::new());
        {
            let mut zw = zip::ZipWriter::new(&mut bad);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file("../evil.dll", opts).unwrap();
            zw.write_all(b"bad").unwrap();
            zw.finish().unwrap();
        }
        let tmp_bad = std::env::temp_dir().join(format!("stiksound_ffzip_bad_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp_bad);
        fs::create_dir_all(&tmp_bad).unwrap();
        assert!(extract_safe_ffmpeg_zip(bad.get_ref(), &tmp_bad).is_err());
        let _ = fs::remove_dir_all(&tmp_bad);
    }

    #[tokio::test]
    async fn status_reports_ffmpeg_auto_installable_and_non_windows_install_returns_ffmpeg_unavailable() {
        let tmp = std::env::temp_dir().join(format!(
            "stiksound_ffmpeg_platform_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let mgr = ToolManager::new(tmp.clone());

        let status = mgr.status().await;
        assert_eq!(status.ffmpeg_auto_installable, cfg!(target_os = "windows"));

        #[cfg(not(target_os = "windows"))]
        {
            let err = mgr.install_managed_ffmpeg().await.unwrap_err();
            assert!(
                matches!(err, SocialImportError::FfmpegUnavailable(_)),
                "Expected FfmpegUnavailable on non-Windows, got: {err:?}"
            );
            assert!(err.to_string().starts_with("ffmpeg-unavailable:"));
            assert_eq!(err.code(), "ffmpeg-unavailable");
        }

        let _ = fs::remove_dir_all(&tmp);
    }
}
