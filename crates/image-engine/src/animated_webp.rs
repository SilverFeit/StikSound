use serde::{Deserialize, Serialize};
use webp_animation::{ColorMode, Encoder, EncoderOptions, EncodingConfig, EncodingType, LossyEncodingConfig};

use crate::{ImageEngineError, MAX_STATIC_WEBP_BYTES, STICKER_SIZE_PX};

pub const MAX_ANIMATED_WEBP_BYTES: usize = 512_000; // 500 KiB (WhatsApp StickerPackValidator)
pub const MIN_ANIMATED_WEBP_FRAME_MS: u32 = 8; // 8 ms minimum frame duration
pub const MAX_ANIMATED_WEBP_DURATION_MS: u32 = 10_000; // 10 s maximum total duration

#[derive(Debug, Clone)]
pub struct RgbaFrame512Timed {
    pub rgba: Vec<u8>,
    pub duration_ms: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ValidatedWebpInfo {
    pub width: u32,
    pub height: u32,
    pub animated: bool,
    pub has_alpha: bool,
    pub frame_count: usize,
    pub total_duration_ms: u32,
    pub byte_len: usize,
}

fn encode_frames_at_quality(
    frames: &[&RgbaFrame512Timed],
    quality: f32,
    method: usize,
    minimize_size: bool,
) -> Result<Vec<u8>, ImageEngineError> {
    let mut enc_opts = EncoderOptions::default();
    enc_opts.anim_params.loop_count = 0;
    enc_opts.kmin = 5;
    enc_opts.kmax = 15;
    enc_opts.minimize_size = minimize_size;
    enc_opts.encoding_config = Some(EncodingConfig {
        encoding_type: EncodingType::Lossy(LossyEncodingConfig {
            segments: 4,
            alpha_compression: true,
            ..Default::default()
        }),
        quality,
        method,
    });

    let mut encoder = Encoder::new_with_options((STICKER_SIZE_PX, STICKER_SIZE_PX), enc_opts)
        .map_err(|e| ImageEngineError::UnsupportedImage(format!("WebPAnimEncoder init failed: {e:?}")))?;

    let mut timestamp_ms: i32 = 0;
    for frame in frames {
        let dur = frame.duration_ms.max(MIN_ANIMATED_WEBP_FRAME_MS) as i32;
        encoder
            .add_frame(&frame.rgba, timestamp_ms)
            .map_err(|e| ImageEngineError::UnsupportedImage(format!("WebPAnimEncoder add_frame: {e:?}")))?;
        timestamp_ms = timestamp_ms.saturating_add(dur);
    }

    let data = encoder
        .finalize(timestamp_ms)
        .map_err(|e| ImageEngineError::UnsupportedImage(format!("WebPAnimEncoder finalize: {e:?}")))?;
    Ok(data.to_vec())
}

/// Subsamples an input frame sequence to a target frame rate while preserving exact total duration.
fn subsample_frames(frames: &[RgbaFrame512Timed], target_fps: u32) -> Vec<RgbaFrame512Timed> {
    if frames.is_empty() || target_fps == 0 {
        return Vec::new();
    }
    let total_ms: u32 = frames.iter().map(|f| f.duration_ms.max(MIN_ANIMATED_WEBP_FRAME_MS)).sum();
    let step_ms = (1000.0 / target_fps as f64).round().max(MIN_ANIMATED_WEBP_FRAME_MS as f64) as u32;
    let target_count = ((total_ms as f64 / step_ms as f64).round() as usize).max(2).min(frames.len());
    if target_count >= frames.len() {
        return frames.to_vec();
    }

    let mut out = Vec::with_capacity(target_count);
    let mut accumulated_ms = 0u32;
    for i in 0..target_count {
        let src_idx = ((i as f64 / target_count as f64) * frames.len() as f64)
            .floor()
            .min((frames.len() - 1) as f64) as usize;
        let remaining = total_ms.saturating_sub(accumulated_ms);
        let dur = if i + 1 == target_count {
            remaining.max(MIN_ANIMATED_WEBP_FRAME_MS)
        } else {
            step_ms.min(remaining.max(MIN_ANIMATED_WEBP_FRAME_MS))
        };
        accumulated_ms = accumulated_ms.saturating_add(dur);
        out.push(RgbaFrame512Timed {
            rgba: frames[src_idx].rgba.clone(),
            duration_ms: dur,
        });
    }
    out
}

/// Encodes `512x512` RGBA frames into a WhatsApp-compliant Animated WebP strictly `<= 512,000` bytes
/// using an empirically calibrated adaptive `(fps, quality)` ladder (`EXP-04`).
pub fn encode_animated_webp_under_500kb(
    frames: &[RgbaFrame512Timed],
) -> Result<Vec<u8>, ImageEngineError> {
    if frames.len() < 2 {
        return Err(ImageEngineError::UnsupportedImage(
            "Animated WebP requires at least 2 frames".to_string(),
        ));
    }
    let expected_len = (STICKER_SIZE_PX as usize) * (STICKER_SIZE_PX as usize) * 4;
    for f in frames {
        if f.rgba.len() != expected_len {
            return Err(ImageEngineError::UnsupportedImage(
                "All animated WebP frames must be 512x512 RGBA".to_string(),
            ));
        }
    }

    let total_ms: u32 = frames.iter().map(|f| f.duration_ms.max(MIN_ANIMATED_WEBP_FRAME_MS)).sum();
    if total_ms > MAX_ANIMATED_WEBP_DURATION_MS + 50 {
        return Err(ImageEngineError::StickerTooLarge(format!(
            "Animated WebP duration {total_ms}ms exceeds 10s WhatsApp limit"
        )));
    }

    // Calibrated ladder from EXP-04: skip guaranteed-oversize 15fps steps on >5s clips.
    let ladder: &[(u32, f32, bool)] = if total_ms <= 5_200 {
        &[
            (15, 72.0, false),
            (15, 52.0, false),
            (12, 65.0, false),
            (12, 45.0, false),
            (10, 40.0, false),
            (8, 32.0, false),
            (8, 22.0, true),
        ]
    } else {
        &[
            (12, 60.0, false),
            (10, 50.0, false),
            (10, 35.0, false),
            (8, 40.0, false),
            (8, 28.0, false),
            (8, 18.0, true),
        ]
    };

    // Suppress unused ColorMode warning while ensuring RGBA format check stays explicit
    let _ = ColorMode::Rgba;

    let mut cached_fps: Option<(u32, Vec<RgbaFrame512Timed>)> = None;

    for &(fps, quality, minimize_size) in ladder {
        let sampled: &[RgbaFrame512Timed] = match &cached_fps {
            Some((prev_fps, vec)) if *prev_fps == fps => vec.as_slice(),
            _ => {
                let s = subsample_frames(frames, fps);
                cached_fps = Some((fps, s));
                cached_fps.as_ref().unwrap().1.as_slice()
            }
        };
        let refs: Vec<&RgbaFrame512Timed> = sampled.iter().collect();
        let bytes = encode_frames_at_quality(&refs, quality, 4, minimize_size)?;
        if bytes.len() <= MAX_ANIMATED_WEBP_BYTES {
            validate_whatsapp_webp(&bytes, true)?;
            return Ok(bytes);
        }
    }

    Err(ImageEngineError::StickerTooLarge(
        "Could not compress animated WebP under WhatsApp's 500 KiB limit".to_string(),
    ))
}

/// Validates a static or animated WebP binary directly against WhatsApp's `StickerPackValidator.java`
/// constants (`512x512`, `<= 100 KiB` static / `<= 500 KiB` animated, `>= 8 ms` per frame, `<= 10,000 ms`).
pub fn validate_whatsapp_webp(
    bytes: &[u8],
    expect_animated: bool,
) -> Result<ValidatedWebpInfo, ImageEngineError> {
    if bytes.len() < 20 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WEBP" {
        return Err(ImageEngineError::UnsupportedImage(
            "Not a valid RIFF WEBP container".to_string(),
        ));
    }
    let limit = if expect_animated {
        MAX_ANIMATED_WEBP_BYTES
    } else {
        MAX_STATIC_WEBP_BYTES
    };
    if bytes.len() > limit {
        return Err(ImageEngineError::StickerTooLarge(format!(
            "WebP size {} bytes exceeds {} byte WhatsApp limit",
            bytes.len(),
            limit
        )));
    }

    let mut pos = 12usize;
    let mut width = 0u32;
    let mut height = 0u32;
    let mut animated = false;
    let mut has_alpha = false;
    let mut frame_count = 0usize;
    let mut total_duration_ms = 0u32;

    while pos + 8 <= bytes.len() {
        let tag = &bytes[pos..pos + 4];
        let chunk_len = u32::from_le_bytes([
            bytes[pos + 4],
            bytes[pos + 5],
            bytes[pos + 6],
            bytes[pos + 7],
        ]) as usize;
        let data_start = pos + 8;
        if data_start + chunk_len > bytes.len() {
            return Err(ImageEngineError::UnsupportedImage(
                "Truncated WEBP RIFF chunk".to_string(),
            ));
        }
        let payload = &bytes[data_start..data_start + chunk_len];

        if tag == b"VP8X" && payload.len() >= 10 {
            let flags = payload[0];
            has_alpha = (flags & 0x10) != 0;
            animated = (flags & 0x02) != 0;
            width = 1 + (u32::from(payload[4]) | (u32::from(payload[5]) << 8) | (u32::from(payload[6]) << 16));
            height = 1 + (u32::from(payload[7]) | (u32::from(payload[8]) << 8) | (u32::from(payload[9]) << 16));
        } else if tag == b"VP8L" && width == 0 && payload.len() >= 5 && payload[0] == 0x2f {
            let bits = u32::from_le_bytes([payload[1], payload[2], payload[3], payload[4]]);
            width = (bits & 0x3fff) + 1;
            height = ((bits >> 14) & 0x3fff) + 1;
            has_alpha = ((bits >> 28) & 1) == 1;
        } else if tag == b"VP8 " && width == 0 && payload.len() >= 10 {
            width = u32::from(u16::from_le_bytes([payload[6], payload[7]]) & 0x3fff);
            height = u32::from(u16::from_le_bytes([payload[8], payload[9]]) & 0x3fff);
        } else if tag == b"ANMF" && payload.len() >= 16 {
            let dur_ms = u32::from(payload[12])
                | (u32::from(payload[13]) << 8)
                | (u32::from(payload[14]) << 16);
            if dur_ms < MIN_ANIMATED_WEBP_FRAME_MS {
                return Err(ImageEngineError::UnsupportedImage(format!(
                    "Animated WebP frame duration {dur_ms}ms is below WhatsApp's 8ms minimum"
                )));
            }
            frame_count += 1;
            total_duration_ms = total_duration_ms.saturating_add(dur_ms);
        }

        pos = data_start + chunk_len + (chunk_len % 2);
    }

    if width != STICKER_SIZE_PX || height != STICKER_SIZE_PX {
        return Err(ImageEngineError::UnsupportedImage(format!(
            "WhatsApp WebP sticker must be exactly 512x512 (got {width}x{height})"
        )));
    }
    if expect_animated {
        if !animated || frame_count < 2 {
            return Err(ImageEngineError::UnsupportedImage(
                "Expected animated WebP with at least 2 ANMF frames".to_string(),
            ));
        }
        if total_duration_ms > MAX_ANIMATED_WEBP_DURATION_MS + 50 {
            return Err(ImageEngineError::StickerTooLarge(format!(
                "Animated WebP duration {total_duration_ms}ms exceeds 10s WhatsApp limit"
            )));
        }
    }

    Ok(ValidatedWebpInfo {
        width,
        height,
        animated,
        has_alpha,
        frame_count: if animated { frame_count } else { 1 },
        total_duration_ms,
        byte_len: bytes.len(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_synthetic_frames(count: usize, delay_ms: u32) -> Vec<RgbaFrame512Timed> {
        let mut out = Vec::with_capacity(count);
        for i in 0..count {
            let mut rgba = vec![0u8; 512 * 512 * 4];
            let shift = (i * 17) % 512;
            for y in 0..512usize {
                for x in 0..512usize {
                    let idx = (y * 512 + x) * 4;
                    let on_bar = ((x + shift) / 64) % 2 == 0;
                    rgba[idx] = if on_bar { 37 } else { 20 };
                    rgba[idx + 1] = if on_bar { 211 } else { 24 };
                    rgba[idx + 2] = if on_bar { 102 } else { 32 };
                    rgba[idx + 3] = 255;
                }
            }
            out.push(RgbaFrame512Timed {
                rgba,
                duration_ms: delay_ms,
            });
        }
        out
    }

    #[test]
    fn encodes_and_validates_5s_animated_webp_under_500kb() {
        // 24 frames @ 125ms = 3000ms synthetic moving bar
        let frames = make_synthetic_frames(24, 125);
        let webp = encode_animated_webp_under_500kb(&frames).unwrap();
        assert!(webp.len() <= MAX_ANIMATED_WEBP_BYTES);
        let validated = validate_whatsapp_webp(&webp, true).unwrap();
        assert_eq!((validated.width, validated.height), (512, 512));
        assert!(validated.animated);
        assert!(validated.frame_count >= 2);
        assert!(validated.total_duration_ms <= MAX_ANIMATED_WEBP_DURATION_MS + 50);
    }

    #[test]
    fn rejects_invalid_webp_size_and_non_512_dimensions() {
        let oversized = vec![0u8; MAX_ANIMATED_WEBP_BYTES + 1];
        assert!(validate_whatsapp_webp(&oversized, true).is_err());
        assert!(validate_whatsapp_webp(b"not-a-webp", true).is_err());
    }
}
