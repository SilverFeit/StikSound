use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::process::Command;

use crate::VideoEngineError;

pub const MAX_SOURCE_VIDEO_DURATION_MS: u32 = 180_000; // 180 s (NFR-205)
pub const MAX_VIDEO_FRAME_DIMENSION: u32 = 4096; // 4K UHD bound (NFR-206)

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VideoAnalysis {
    pub container: String,
    pub duration_ms: u32,
    pub coded_width: u32,
    pub coded_height: u32,
    pub rotation_deg: u16,
    pub display_width: u32,
    pub display_height: u32,
    pub aspect_ratio: f32,
    pub fps_num: u32,
    pub fps_den: u32,
    pub effective_fps: f32,
    pub is_vfr: bool,
    pub pix_fmt: String,
    pub video_codec: String,
    pub bitrate_bps: Option<u64>,
    pub has_audio: bool,
    pub audio_streams_count: usize,
    pub audio_codec: Option<String>,
    pub audio_sample_rate: Option<u32>,
    pub audio_duration_ms: Option<u32>,
}

#[derive(Debug, Deserialize)]
struct FfprobeOutput {
    format: Option<FfprobeFormat>,
    streams: Option<Vec<FfprobeStream>>,
}

#[derive(Debug, Deserialize)]
struct FfprobeFormat {
    format_name: Option<String>,
    duration: Option<String>,
    bit_rate: Option<String>,
}

#[derive(Debug, Deserialize)]
struct FfprobeStream {
    codec_type: Option<String>,
    codec_name: Option<String>,
    width: Option<u32>,
    height: Option<u32>,
    pix_fmt: Option<String>,
    r_frame_rate: Option<String>,
    avg_frame_rate: Option<String>,
    duration: Option<String>,
    bit_rate: Option<String>,
    sample_rate: Option<String>,
    tags: Option<FfprobeTags>,
    side_data_list: Option<Vec<FfprobeSideData>>,
}

#[derive(Debug, Deserialize)]
struct FfprobeTags {
    rotate: Option<String>,
}

#[derive(Debug, Deserialize)]
struct FfprobeSideData {
    rotation: Option<serde_json::Value>,
}

fn parse_ratio(raw: Option<&str>) -> Option<(u32, u32)> {
    let s = raw?;
    let mut parts = s.split('/');
    let num: u32 = parts.next()?.parse().ok()?;
    let den: u32 = parts.next().unwrap_or("1").parse().ok()?;
    if num == 0 || den == 0 {
        return None;
    }
    Some((num, den))
}

fn parse_seconds_ms(raw: Option<&str>) -> Option<u32> {
    let secs: f64 = raw?.parse().ok()?;
    if !secs.is_finite() || secs <= 0.0 {
        return None;
    }
    Some((secs * 1000.0).round() as u32)
}

fn extract_rotation_deg(stream: &FfprobeStream) -> u16 {
    let side = stream.side_data_list.as_ref().and_then(|list| {
        list.iter().find_map(|sd| match sd.rotation.as_ref()? {
            serde_json::Value::Number(n) => n.as_f64(),
            serde_json::Value::String(s) => s.parse::<f64>().ok(),
            _ => None,
        })
    });
    let tag = stream
        .tags
        .as_ref()
        .and_then(|t| t.rotate.as_deref())
        .and_then(|s| s.parse::<f64>().ok());
    let raw = side.or(tag).unwrap_or(0.0);
    if !raw.is_finite() {
        return 0;
    }
    let rounded = (raw / 90.0).round() as i32 * 90;
    (((rounded % 360) + 360) % 360) as u16
}

/// Parses `ffprobe -v error -show_format -show_streams -of json` output into a validated `VideoAnalysis`.
pub fn parse_ffprobe_json(raw_json: &str) -> Result<VideoAnalysis, VideoEngineError> {
    let parsed: FfprobeOutput = serde_json::from_str(raw_json)
        .map_err(|e| VideoEngineError::UnsupportedVideo(format!("Invalid ffprobe JSON: {e}")))?;

    let streams = parsed.streams.unwrap_or_default();
    let video = streams
        .iter()
        .find(|s| s.codec_type.as_deref() == Some("video"))
        .ok_or_else(|| {
            VideoEngineError::UnsupportedVideo("File contains no readable video stream".to_string())
        })?;

    let coded_width = video.width.unwrap_or(0);
    let coded_height = video.height.unwrap_or(0);
    if coded_width == 0 || coded_height == 0 {
        return Err(VideoEngineError::UnsupportedVideo(
            "Video stream has zero dimensions".to_string(),
        ));
    }
    if coded_width > MAX_VIDEO_FRAME_DIMENSION || coded_height > MAX_VIDEO_FRAME_DIMENSION {
        return Err(VideoEngineError::UnsupportedVideo(format!(
            "Video dimensions {coded_width}x{coded_height} exceed 4096px limit"
        )));
    }

    let rotation_deg = extract_rotation_deg(video);
    let (display_width, display_height) = if rotation_deg == 90 || rotation_deg == 270 {
        (coded_height, coded_width)
    } else {
        (coded_width, coded_height)
    };

    let format_dur = parsed
        .format
        .as_ref()
        .and_then(|f| parse_seconds_ms(f.duration.as_deref()));
    let video_dur = parse_seconds_ms(video.duration.as_deref());
    let duration_ms = format_dur.or(video_dur).ok_or_else(|| {
        VideoEngineError::UnsupportedVideo("Video has no readable duration".to_string())
    })?;
    if duration_ms < crate::MIN_VIDEO_DURATION_MS {
        return Err(VideoEngineError::UnsupportedVideo(
            "Video duration is shorter than 100 ms".to_string(),
        ));
    }
    if duration_ms > MAX_SOURCE_VIDEO_DURATION_MS {
        return Err(VideoEngineError::TrimOutOfRange(format!(
            "Source video duration {duration_ms}ms exceeds 180s limit"
        )));
    }

    let r_fps = parse_ratio(video.r_frame_rate.as_deref());
    let avg_fps = parse_ratio(video.avg_frame_rate.as_deref());
    let (fps_num, fps_den) = avg_fps.or(r_fps).unwrap_or((30, 1));
    let effective_fps = (fps_num as f32 / fps_den as f32).clamp(1.0, 240.0);
    let is_vfr = match (r_fps, avg_fps) {
        (Some((rn, rd)), Some((an, ad))) => {
            let rf = rn as f64 / rd as f64;
            let af = an as f64 / ad as f64;
            af > 0.0 && ((rf - af).abs() / af) > 0.05
        }
        _ => false,
    };

    let audio_streams: Vec<&FfprobeStream> = streams
        .iter()
        .filter(|s| {
            s.codec_type.as_deref() == Some("audio")
                && s.codec_name.as_deref().map(|c| !c.is_empty()).unwrap_or(false)
        })
        .collect();
    let first_audio = audio_streams.first().copied();
    let audio_sample_rate = first_audio
        .and_then(|a| a.sample_rate.as_deref())
        .and_then(|s| s.parse::<u32>().ok())
        .filter(|&sr| sr > 0);
    let has_audio = first_audio.is_some();

    let format_name = parsed
        .format
        .as_ref()
        .and_then(|f| f.format_name.as_deref())
        .unwrap_or("mp4");
    let container = if format_name.contains("webm") || format_name.contains("matroska") {
        "webm"
    } else if format_name.contains("quicktime") {
        "mov"
    } else {
        "mp4"
    }
    .to_string();

    let bitrate_bps = parsed
        .format
        .as_ref()
        .and_then(|f| f.bit_rate.as_deref())
        .or(video.bit_rate.as_deref())
        .and_then(|s| s.parse::<u64>().ok());

    Ok(VideoAnalysis {
        container,
        duration_ms,
        coded_width,
        coded_height,
        rotation_deg,
        display_width,
        display_height,
        aspect_ratio: display_width as f32 / display_height as f32,
        fps_num,
        fps_den,
        effective_fps,
        is_vfr,
        pix_fmt: video.pix_fmt.clone().unwrap_or_else(|| "yuv420p".to_string()),
        video_codec: video.codec_name.clone().unwrap_or_default(),
        bitrate_bps,
        has_audio,
        audio_streams_count: audio_streams.len(),
        audio_codec: first_audio.and_then(|a| a.codec_name.clone()),
        audio_sample_rate,
        audio_duration_ms: first_audio.and_then(|a| parse_seconds_ms(a.duration.as_deref())),
    })
}

/// Executes `ffprobe` on `source_path` with a 15-second timeout and returns normalized `VideoAnalysis`.
pub async fn analyze_video_file(
    ffprobe_bin: &Path,
    source_path: &Path,
) -> Result<VideoAnalysis, VideoEngineError> {
    let mut cmd = Command::new(ffprobe_bin);
    cmd.kill_on_drop(true)
        .args([
            "-v",
            "error",
            "-show_format",
            "-show_streams",
            "-of",
            "json",
        ])
        .arg(source_path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = tokio::time::timeout(Duration::from_secs(15), cmd.output())
        .await
        .map_err(|_| VideoEngineError::UnsupportedVideo("ffprobe timed out".to_string()))?
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                VideoEngineError::FfmpegUnavailable(format!("ffprobe binary not found: {e}"))
            } else {
                VideoEngineError::UnsupportedVideo(format!("Failed to start ffprobe: {e}"))
            }
        })?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(VideoEngineError::UnsupportedVideo(format!(
            "ffprobe failed: {}",
            err.trim()
        )));
    }
    let json = String::from_utf8_lossy(&output.stdout);
    parse_ffprobe_json(&json)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_rotated_vfr_silent_and_audio_streams() {
        let json = r#"{
            "format": {"format_name": "mov,mp4,m4a,3gp", "duration": "8.500", "bit_rate": "2500000"},
            "streams": [
                {
                    "codec_type": "video",
                    "codec_name": "h264",
                    "width": 1920,
                    "height": 1080,
                    "pix_fmt": "yuv420p",
                    "r_frame_rate": "60/1",
                    "avg_frame_rate": "30/1",
                    "side_data_list": [{"rotation": -90}]
                }
            ]
        }"#;
        let a = parse_ffprobe_json(json).unwrap();
        assert_eq!(a.rotation_deg, 270);
        assert_eq!((a.display_width, a.display_height), (1080, 1920));
        assert!(a.is_vfr);
        assert!(!a.has_audio);
        assert_eq!(a.audio_streams_count, 0);
        assert_eq!(a.duration_ms, 8500);
    }

    #[tokio::test]
    async fn missing_ffprobe_reports_ffmpeg_unavailable_not_unsupported_video() {
        let missing = Path::new("stiksound-nonexistent-ffprobe-binary-xyz");
        let err = analyze_video_file(missing, Path::new("dummy.mp4"))
            .await
            .unwrap_err();
        assert!(
            matches!(err, VideoEngineError::FfmpegUnavailable(_)),
            "Expected FfmpegUnavailable, got: {err:?}"
        );
        assert!(err.to_string().starts_with("ffmpeg-unavailable:"));
    }
}
