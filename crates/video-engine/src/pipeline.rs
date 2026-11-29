use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::process::Command;

use crate::probe::VideoAnalysis;
use crate::{
    append_mp4_audio_args, parse_ffmpeg_encoders, preferred_h264_encoder_candidates,
    preferred_mp4_audio_encoder_candidates, select_h264_encoders, select_mp4_audio_encoders,
    validate_matte_hex, VideoContainerProfile, VideoEngineError, MAX_STICKER_CLIP_MS,
    MIN_VIDEO_DURATION_MS, STICKER_PX,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SocialVideoEditSpec {
    pub start_ms: u32,
    pub end_ms: u32,
    pub crop_x: f32,
    pub crop_y: f32,
    pub crop_zoom: f32,
    pub matte_color_hex: String,
}

/// Computes `1:1` crop box in post-rotation display coordinates matching TypeScript & `image-engine`.
pub fn compute_video_square_crop(
    display_w: u32,
    display_h: u32,
    crop_x: f32,
    crop_y: f32,
    crop_zoom: f32,
    force_exact_512: bool,
) -> (u32, u32, u32, u32) {
    let base_side = display_w.min(display_h).max(2);
    let zoom = if crop_zoom.is_finite() {
        crop_zoom.clamp(1.0, 4.0)
    } else {
        1.0
    };
    let crop_side = if zoom <= 1.0 {
        base_side - (base_side % 2)
    } else {
        let raw = ((base_side as f32 / zoom).round() as u32).max(2);
        (raw - (raw % 2)).min(base_side)
    }
    .max(2);

    let output_size = if force_exact_512 {
        STICKER_PX
    } else {
        let raw_out = crop_side.min(STICKER_PX);
        if raw_out <= 2 { raw_out } else { raw_out - (raw_out % 2) }
    };
    let nx = if crop_x.is_finite() { crop_x.clamp(0.0, 1.0) } else { 0.5 };
    let ny = if crop_y.is_finite() { crop_y.clamp(0.0, 1.0) } else { 0.5 };
    let src_x = ((display_w.saturating_sub(crop_side)) as f32 * nx).round() as u32;
    let src_y = ((display_h.saturating_sub(crop_side)) as f32 * ny).round() as u32;
    (src_x, src_y, crop_side, output_size)
}

/// Builds the exact FR-014 filter chain:
/// `trim -> setpts -> fps (VFR->CFR) -> crop -> scale=lanczos -> pixel format`.
/// FFmpeg autorotate applies displaymatrix on decode BEFORE filters run.
pub fn build_social_video_vf(
    analysis: &VideoAnalysis,
    spec: &SocialVideoEditSpec,
    exact_trim_offset_ms: u32,
    duration_ms: u32,
    target_fps: u32,
    force_exact_512: bool,
    pix_fmt: &str,
) -> (String, u32) {
    let (sx, sy, cs, out_px) = compute_video_square_crop(
        analysis.display_width,
        analysis.display_height,
        spec.crop_x,
        spec.crop_y,
        spec.crop_zoom,
        force_exact_512,
    );
    let trim_start = format!("{:.3}", f64::from(exact_trim_offset_ms) / 1000.0);
    let trim_dur = format!("{:.3}", f64::from(duration_ms) / 1000.0);
    let vf = format!(
        "trim=start={trim_start}:duration={trim_dur},setpts=PTS-STARTPTS,fps={target_fps}:round=near,crop={cs}:{cs}:{sx}:{sy},scale={out_px}:{out_px}:flags=lanczos,format={pix_fmt}"
    );
    (vf, out_px)
}

/// Decodes the trimmed, cropped `512x512` RGBA frame sequence once via FFmpeg stdout pipe
/// for multi-pass in-memory Animated WebP weight optimization (max 150 frames = ~150 MiB).
pub async fn extract_rgba_frames_512(
    ffmpeg_bin: &Path,
    source_path: &Path,
    analysis: &VideoAnalysis,
    spec: &SocialVideoEditSpec,
    target_fps: u32,
) -> Result<(Vec<Vec<u8>>, u32), VideoEngineError> {
    if spec.end_ms <= spec.start_ms {
        return Err(VideoEngineError::TrimOutOfRange("end_ms must exceed start_ms".to_string()));
    }
    let duration_ms = spec.end_ms - spec.start_ms;
    if !(MIN_VIDEO_DURATION_MS..=MAX_STICKER_CLIP_MS).contains(&duration_ms) {
        return Err(VideoEngineError::TrimOutOfRange(format!(
            "Selected duration {duration_ms}ms outside {MIN_VIDEO_DURATION_MS}..{MAX_STICKER_CLIP_MS}ms"
        )));
    }
    let fps = target_fps.clamp(8, 15);
    let pre_seek_ms = spec.start_ms.saturating_sub(500);
    let exact_offset_ms = spec.start_ms - pre_seek_ms;
    let (vf, _) = build_social_video_vf(analysis, spec, exact_offset_ms, duration_ms, fps, true, "rgba");

    let mut args = vec![
        "-v".to_string(),
        "error".to_string(),
        "-nostdin".to_string(),
    ];
    if pre_seek_ms > 0 {
        args.push("-ss".to_string());
        args.push(format!("{:.3}", f64::from(pre_seek_ms) / 1000.0));
    }
    args.extend([
        "-i".to_string(),
        source_path.to_string_lossy().into_owned(),
        "-vf".to_string(),
        vf,
        "-an".to_string(),
        "-f".to_string(),
        "rawvideo".to_string(),
        "-pix_fmt".to_string(),
        "rgba".to_string(),
        "pipe:1".to_string(),
    ]);

    let output = run_ffmpeg_capture(ffmpeg_bin, &args, 120).await?;
    let frame_bytes = (STICKER_PX as usize) * (STICKER_PX as usize) * 4;
    let frame_count = output.len() / frame_bytes;
    if frame_count < 2 {
        return Err(VideoEngineError::EncodeFailed(
            "Decoded fewer than 2 video frames".to_string(),
        ));
    }
    let delay_ms = (1000.0 / fps as f64).round().max(8.0) as u32;
    let mut frames = Vec::with_capacity(frame_count.min(160));
    for i in 0..frame_count.min(160) {
        let start = i * frame_bytes;
        frames.push(output[start..start + frame_bytes].to_vec());
    }
    Ok((frames, delay_ms))
}

/// Extracts original audio from `source_path` as 48 kHz mono PCM16 WAV with async PTS sync.
pub async fn extract_original_audio_wav(
    ffmpeg_bin: &Path,
    source_path: &Path,
    start_ms: u32,
    duration_ms: u32,
    output_wav: &Path,
) -> Result<(), VideoEngineError> {
    let start_sec = format!("{:.3}", f64::from(start_ms) / 1000.0);
    let dur_sec = format!("{:.3}", f64::from(duration_ms) / 1000.0);
    let args = vec![
        "-v".to_string(),
        "error".to_string(),
        "-y".to_string(),
        "-nostdin".to_string(),
        "-ss".to_string(),
        start_sec,
        "-t".to_string(),
        dur_sec,
        "-i".to_string(),
        source_path.to_string_lossy().into_owned(),
        "-vn".to_string(),
        "-af".to_string(),
        "aresample=48000:async=1:first_pts=0".to_string(),
        "-ac".to_string(),
        "1".to_string(),
        "-ar".to_string(),
        "48000".to_string(),
        "-c:a".to_string(),
        "pcm_s16le".to_string(),
        output_wav.to_string_lossy().into_owned(),
    ];
    let _ = run_ffmpeg_capture(ffmpeg_bin, &args, 60).await?;
    Ok(())
}

/// Renders an MP4 or WebM sticker export directly from `source_path` with optional audio WAV.
/// When `audio_wav` is `None`, encodes cleanly with `-an` (no artificial audio).
pub async fn render_social_video_export(
    ffmpeg_bin: &Path,
    source_path: &Path,
    analysis: &VideoAnalysis,
    spec: &SocialVideoEditSpec,
    audio_wav: Option<&Path>,
    profile: VideoContainerProfile,
    output_path: &Path,
) -> Result<(), VideoEngineError> {
    if spec.end_ms <= spec.start_ms {
        return Err(VideoEngineError::TrimOutOfRange("end_ms must exceed start_ms".to_string()));
    }
    let duration_ms = spec.end_ms - spec.start_ms;
    if !(MIN_VIDEO_DURATION_MS..=MAX_STICKER_CLIP_MS).contains(&duration_ms) {
        return Err(VideoEngineError::TrimOutOfRange(format!(
            "Video duration {duration_ms}ms outside {MIN_VIDEO_DURATION_MS}..{MAX_STICKER_CLIP_MS}ms"
        )));
    }

    let pre_seek_ms = spec.start_ms.saturating_sub(500);
    let exact_offset_ms = spec.start_ms - pre_seek_ms;
    let pix_fmt = match profile {
        VideoContainerProfile::VideoMp4 => "yuv420p",
        VideoContainerProfile::VideoWebmAlpha => "yuva420p",
    };
    let (vf, _) = build_social_video_vf(analysis, spec, exact_offset_ms, duration_ms, 24, false, pix_fmt);
    let dur_sec = format!("{:.3}", f64::from(duration_ms) / 1000.0);

    let mut args = vec![
        "-v".to_string(),
        "error".to_string(),
        "-y".to_string(),
        "-nostdin".to_string(),
    ];
    if pre_seek_ms > 0 {
        args.push("-ss".to_string());
        args.push(format!("{:.3}", f64::from(pre_seek_ms) / 1000.0));
    }
    args.extend([
        "-i".to_string(),
        source_path.to_string_lossy().into_owned(),
    ]);
    if let Some(wav) = audio_wav {
        args.extend(["-i".to_string(), wav.to_string_lossy().into_owned()]);
    }

    args.extend(["-vf".to_string(), vf, "-map".to_string(), "0:v:0".to_string()]);
    if audio_wav.is_some() {
        args.extend(["-map".to_string(), "1:a:0".to_string()]);
    } else {
        args.push("-an".to_string());
    }

    match profile {
        VideoContainerProfile::VideoMp4 => {
            let _ = validate_matte_hex(&spec.matte_color_hex)?;
            let (video_candidates, audio_candidates) = detect_mp4_encoders_async(ffmpeg_bin).await?;
            let audio_list: Vec<Option<&'static str>> = if audio_wav.is_some() {
                audio_candidates.into_iter().map(Some).collect()
            } else {
                vec![None]
            };
            let mut last_err = None;
            for encoder in &video_candidates {
                for audio_enc in &audio_list {
                    let mut mp4_args = args.clone();
                    mp4_args.extend([
                        "-c:v".to_string(),
                        (*encoder).to_string(),
                        "-b:v".to_string(),
                        "1500k".to_string(),
                        "-pix_fmt".to_string(),
                        "yuv420p".to_string(),
                        "-movflags".to_string(),
                        "+faststart".to_string(),
                    ]);
                    if let Some(aenc) = audio_enc {
                        append_mp4_audio_args(&mut mp4_args, aenc);
                    }
                    mp4_args.extend([
                        "-t".to_string(),
                        dur_sec.clone(),
                        output_path.to_string_lossy().into_owned(),
                    ]);

                    match run_ffmpeg_capture(ffmpeg_bin, &mp4_args, 120).await {
                        Ok(_) => return Ok(()),
                        Err(err) => {
                            let _ = std::fs::remove_file(output_path);
                            let is_fatal_spawn_or_timeout = match &err {
                                VideoEngineError::FfmpegUnavailable(_) => true,
                                VideoEngineError::EncodeFailed(msg) => {
                                    msg.starts_with("Failed to start ffmpeg")
                                        || msg == "ffmpeg timed out"
                                }
                                _ => false,
                            };
                            if is_fatal_spawn_or_timeout {
                                return Err(err);
                            }
                            last_err = Some(err);
                        }
                    }
                }
            }
            return Err(last_err.unwrap_or_else(|| {
                VideoEngineError::EncodeFailed("No H.264 MP4 video encoder available".to_string())
            }));
        }
        VideoContainerProfile::VideoWebmAlpha => {
            args.extend([
                "-c:v".to_string(),
                "libvpx-vp9".to_string(),
                "-pix_fmt".to_string(),
                "yuva420p".to_string(),
                "-auto-alt-ref".to_string(),
                "0".to_string(),
                "-crf".to_string(),
                "30".to_string(),
                "-b:v".to_string(),
                "0".to_string(),
            ]);
            if audio_wav.is_some() {
                args.extend([
                    "-c:a".to_string(),
                    "libopus".to_string(),
                    "-b:a".to_string(),
                    "64k".to_string(),
                    "-ar".to_string(),
                    "48000".to_string(),
                    "-ac".to_string(),
                    "1".to_string(),
                ]);
            }
            args.extend([
                "-t".to_string(),
                dur_sec,
                output_path.to_string_lossy().into_owned(),
            ]);

            let _ = run_ffmpeg_capture(ffmpeg_bin, &args, 120).await?;
            Ok(())
        }
    }
}

async fn detect_mp4_encoders_async(
    ffmpeg_bin: &Path,
) -> Result<(Vec<&'static str>, Vec<&'static str>), VideoEngineError> {
    let args = vec!["-hide_banner".to_string(), "-encoders".to_string()];
    if let Ok(stdout) = run_ffmpeg_capture(ffmpeg_bin, &args, 15).await {
        let encoders = parse_ffmpeg_encoders(&String::from_utf8_lossy(&stdout));
        let video = select_h264_encoders(&encoders);
        if video.is_empty() {
            return Err(VideoEngineError::EncodeFailed(
                "No H.264 video encoder (h264_mf, h264_videotoolbox, libopenh264, or libx264) available in FFmpeg"
                    .to_string(),
            ));
        }
        let audio = select_mp4_audio_encoders(&encoders);
        let audio = if audio.is_empty() {
            preferred_mp4_audio_encoder_candidates().to_vec()
        } else {
            audio
        };
        return Ok((video, audio));
    }
    Ok((
        preferred_h264_encoder_candidates().to_vec(),
        preferred_mp4_audio_encoder_candidates().to_vec(),
    ))
}

fn find_binary_in_path_or_standard(binary_name: &str) -> Option<PathBuf> {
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
        for dir in [
            "/opt/homebrew/bin",
            "/usr/local/bin",
            "/opt/local/bin",
            "/usr/bin",
        ] {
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
    #[cfg(windows)]
    {
        for dir in [
            r"C:\ffmpeg\bin",
            r"C:\Program Files\ffmpeg\bin",
            r"C:\ProgramData\chocolatey\bin",
        ] {
            let candidate = Path::new(dir).join(binary_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
        if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
            let base = PathBuf::from(local_app_data);
            for rel in [r"Microsoft\WinGet\Links", r"Programs\ffmpeg\bin"] {
                let candidate = base.join(rel).join(binary_name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
        if let Some(user_profile) = std::env::var_os("USERPROFILE") {
            let candidate = PathBuf::from(user_profile)
                .join("scoop")
                .join("shims")
                .join(binary_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

/// Resolves installed `ffmpeg` and `ffprobe` binaries, returning `Some` only when
/// both executable files exist on disk (checking `STIKSOUND_FFMPEG`/`STIKSOUND_FFPROBE`,
/// sibling sidecars next to the current executable, `PATH`, and standard OS locations).
pub fn try_resolve_ffmpeg_binaries() -> Option<(PathBuf, PathBuf)> {
    let exe_suffix = if cfg!(windows) { ".exe" } else { "" };
    let ff_name = format!("ffmpeg{exe_suffix}");
    let fp_name = format!("ffprobe{exe_suffix}");

    if let Ok(explicit) = std::env::var("STIKSOUND_FFMPEG") {
        let p = PathBuf::from(explicit.trim());
        if p.is_file() {
            let probe = std::env::var("STIKSOUND_FFPROBE")
                .ok()
                .map(|s| PathBuf::from(s.trim()))
                .filter(|q| q.is_file())
                .unwrap_or_else(|| p.with_file_name(&fp_name));
            if probe.is_file() {
                return Some((p, probe));
            }
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for candidate_dir in [dir.to_path_buf(), dir.join("binaries")] {
                let sidecar_ff = candidate_dir.join(&ff_name);
                let sidecar_fp = candidate_dir.join(&fp_name);
                if sidecar_ff.is_file() && sidecar_fp.is_file() {
                    return Some((sidecar_ff, sidecar_fp));
                }
            }
        }
    }

    let ff = find_binary_in_path_or_standard(&ff_name)?;
    let fp = find_binary_in_path_or_standard(&fp_name)?;
    Some((ff, fp))
}

/// Resolves `ffmpeg` and `ffprobe` binaries, checking `STIKSOUND_FFMPEG`/`STIKSOUND_FFPROBE`,
/// sibling sidecar next to the current executable, `PATH`, and standard macOS/Unix/Windows locations
/// (GUI `.app` bundles on macOS inherit a minimal `PATH` without `/opt/homebrew/bin`).
pub fn resolve_ffmpeg_binaries() -> (PathBuf, PathBuf) {
    if let Some(found) = try_resolve_ffmpeg_binaries() {
        return found;
    }
    let exe_suffix = if cfg!(windows) { ".exe" } else { "" };
    let ff_name = format!("ffmpeg{exe_suffix}");
    let fp_name = format!("ffprobe{exe_suffix}");
    let ff = find_binary_in_path_or_standard(&ff_name).unwrap_or_else(|| PathBuf::from(&ff_name));
    let fp = find_binary_in_path_or_standard(&fp_name).unwrap_or_else(|| PathBuf::from(&fp_name));
    (ff, fp)
}

async fn run_ffmpeg_capture(
    ffmpeg_bin: &Path,
    args: &[String],
    timeout_secs: u64,
) -> Result<Vec<u8>, VideoEngineError> {
    let mut cmd = Command::new(ffmpeg_bin);
    cmd.kill_on_drop(true)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = tokio::time::timeout(Duration::from_secs(timeout_secs), cmd.output())
        .await
        .map_err(|_| VideoEngineError::EncodeFailed("ffmpeg timed out".to_string()))?
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                VideoEngineError::FfmpegUnavailable(format!("ffmpeg binary not found: {e}"))
            } else {
                VideoEngineError::EncodeFailed(format!("Failed to start ffmpeg: {e}"))
            }
        })?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(VideoEngineError::EncodeFailed(format!(
            "ffmpeg exited with {}: {}",
            output.status,
            err.trim()
        )));
    }
    Ok(output.stdout)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_correct_filter_order_with_zoom_and_exact_512() {
        let analysis = VideoAnalysis {
            container: "mp4".to_string(),
            duration_ms: 10_000,
            coded_width: 1920,
            coded_height: 1080,
            rotation_deg: 90,
            display_width: 1080,
            display_height: 1920,
            aspect_ratio: 1080.0 / 1920.0,
            fps_num: 30,
            fps_den: 1,
            effective_fps: 30.0,
            is_vfr: true,
            pix_fmt: "yuv420p".to_string(),
            video_codec: "h264".to_string(),
            bitrate_bps: None,
            has_audio: false,
            audio_streams_count: 0,
            audio_codec: None,
            audio_sample_rate: None,
            audio_duration_ms: None,
        };
        let spec = SocialVideoEditSpec {
            start_ms: 2_000,
            end_ms: 7_000,
            crop_x: 0.5,
            crop_y: 0.5,
            crop_zoom: 2.0,
            matte_color_hex: "#FFFFFF".to_string(),
        };
        let (vf, out_px) = build_social_video_vf(&analysis, &spec, 500, 5_000, 12, true, "rgba");
        assert_eq!(out_px, 512);
        // Verify exact FR-014 filter order: trim -> setpts -> fps -> crop -> scale -> format
        let idx_trim = vf.find("trim=").unwrap();
        let idx_fps = vf.find("fps=12").unwrap();
        let idx_crop = vf.find("crop=540:540:270:690").unwrap();
        let idx_scale = vf.find("scale=512:512:flags=lanczos").unwrap();
        let idx_fmt = vf.find("format=rgba").unwrap();
        assert!(idx_trim < idx_fps && idx_fps < idx_crop && idx_crop < idx_scale && idx_scale < idx_fmt);
    }

    #[test]
    fn resolves_ffmpeg_and_ffprobe_absolute_paths_when_installed() {
        let (ff, fp) = resolve_ffmpeg_binaries();
        if Path::new("/opt/homebrew/bin/ffmpeg").is_file() {
            assert!(ff.is_absolute() && ff.is_file(), "Expected absolute ffmpeg path, got {ff:?}");
            assert!(fp.is_absolute() && fp.is_file(), "Expected absolute ffprobe path, got {fp:?}");
        }
    }
}
