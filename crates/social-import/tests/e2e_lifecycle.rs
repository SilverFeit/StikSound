use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use stiksound_audio_engine::probe_audio;
use stiksound_image_engine::{
    encode_animated_webp_under_500kb, validate_whatsapp_webp, RgbaFrame512Timed,
    MAX_ANIMATED_WEBP_BYTES,
};
use stiksound_social_import::{
    classify_social_url, retrieve_local_video, retrieve_social_video_via_ytdlp, JobState,
    JobStateRecord, SocialImportError, TemporaryWorkspaceManager,
};
use stiksound_video_engine::{
    analyze_video_file, extract_original_audio_wav, extract_rgba_frames_512,
    render_social_video_export, resolve_ffmpeg_binaries, SocialVideoEditSpec,
    VideoContainerProfile,
};

fn ffmpeg_available() -> Option<(PathBuf, PathBuf)> {
    let (ff, fp) = resolve_ffmpeg_binaries();
    let ok_ff = Command::new(&ff)
        .arg("-version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false);
    let ok_fp = Command::new(&fp)
        .arg("-version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false);
    if ok_ff && ok_fp {
        Some((ff, fp))
    } else {
        None
    }
}

fn generate_synthetic_mp4(
    ffmpeg: &Path,
    out_path: &Path,
    width: u32,
    height: u32,
    duration_secs: u32,
    with_audio: bool,
    rotation_deg: Option<u16>,
) {
    let mut cmd = Command::new(ffmpeg);
    cmd.args([
        "-v",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        &format!("testsrc2=size={width}x{height}:rate=24:duration={duration_secs}"),
    ]);
    if with_audio {
        cmd.args([
            "-f",
            "lavfi",
            "-i",
            &format!("sine=frequency=440:sample_rate=48000:duration={duration_secs}"),
        ]);
    }
    cmd.args([
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
    ]);
    if with_audio {
        cmd.args(["-c:a", "aac", "-b:a", "96k"]);
    } else {
        cmd.arg("-an");
    }
    let raw_target = if rotation_deg.is_some() {
        out_path.with_extension("unrotated.mp4")
    } else {
        out_path.to_path_buf()
    };
    cmd.arg(&raw_target);

    let out = cmd.output().expect("spawn ffmpeg for synthetic fixture");
    if !out.status.success() {
        // Fallback for FFmpeg builds without libx264
        let mut fallback = Command::new(ffmpeg);
        fallback.args([
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            &format!("testsrc2=size={width}x{height}:rate=24:duration={duration_secs}"),
        ]);
        if with_audio {
            fallback.args([
                "-f",
                "lavfi",
                "-i",
                &format!("sine=frequency=440:sample_rate=48000:duration={duration_secs}"),
            ]);
        }
        fallback.args(["-c:v", "mpeg4", "-pix_fmt", "yuv420p"]);
        if with_audio {
            fallback.args(["-c:a", "aac", "-b:a", "96k"]);
        } else {
            fallback.arg("-an");
        }
        fallback.arg(&raw_target);
        let fb_out = fallback.output().expect("spawn fallback ffmpeg");
        assert!(
            fb_out.status.success(),
            "Synthetic MP4 generation failed: {}",
            String::from_utf8_lossy(&fb_out.stderr)
        );
    }

    if let Some(rot) = rotation_deg {
        let rot_res = Command::new(ffmpeg)
            .args([
                "-v",
                "error",
                "-y",
                "-display_rotation:v:0",
                &format!("{rot}"),
                "-i",
                &raw_target.to_string_lossy(),
                "-c",
                "copy",
                &out_path.to_string_lossy(),
            ])
            .output()
            .expect("spawn ffmpeg display_rotation remux");
        if !rot_res.status.success() {
            let legacy = Command::new(ffmpeg)
                .args([
                    "-v",
                    "error",
                    "-y",
                    "-i",
                    &raw_target.to_string_lossy(),
                    "-c",
                    "copy",
                    "-metadata:s:v:0",
                    &format!("rotate={rot}"),
                    &out_path.to_string_lossy(),
                ])
                .output()
                .expect("spawn legacy ffmpeg rotate remux");
            assert!(
                legacy.status.success(),
                "Rotation remux failed: {}",
                String::from_utf8_lossy(&legacy.stderr)
            );
        }
        let _ = fs::remove_file(&raw_target);
    }
}

fn unique_test_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "stiksound_e2e_{}_{}_{}",
        tag,
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[cfg(unix)]
fn write_executable_script(path: &Path, body: &str) {
    use std::os::unix::fs::PermissionsExt;
    fs::write(path, body).unwrap();
    fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
}

#[tokio::test]
async fn e2e_silent_video_never_fabricates_audio_and_exports_cleanly() {
    let Some((ffmpeg, ffprobe)) = ffmpeg_available() else {
        eprintln!("Skipping FFmpeg E2E test: ffmpeg/ffprobe not found on PATH");
        return;
    };

    let tmp = unique_test_dir("silent");
    let synth_mp4 = tmp.join("silent_landscape.mp4");
    generate_synthetic_mp4(&ffmpeg, &synth_mp4, 640, 360, 3, false, None);

    let ws_mgr = TemporaryWorkspaceManager::new(tmp.join("ephemeral")).unwrap();
    let job = ws_mgr.create_job().unwrap();

    let retrieved = retrieve_local_video(
        &synth_mp4,
        &job,
        Arc::new(AtomicBool::new(false)),
        |_| {},
    )
    .await
    .unwrap();
    assert_eq!(retrieved.container, "mp4");

    let analysis = analyze_video_file(&ffprobe, &retrieved.source_path)
        .await
        .unwrap();
    assert!(!analysis.has_audio, "Scenario B: silent video must report has_audio=false");
    assert_eq!(analysis.audio_streams_count, 0);
    assert_eq!(analysis.display_width, 640);
    assert_eq!(analysis.display_height, 360);

    // Export MP4 without audio (-an) and verify output truly has zero audio streams
    let out_mp4 = job.output_dir.join("silent_out.mp4");
    let spec = SocialVideoEditSpec {
        start_ms: 0,
        end_ms: 2000,
        crop_x: 0.5,
        crop_y: 0.5,
        crop_zoom: 1.5,
        matte_color_hex: "#FFFFFF".to_string(),
    };
    render_social_video_export(
        &ffmpeg,
        &retrieved.source_path,
        &analysis,
        &spec,
        None,
        VideoContainerProfile::VideoMp4,
        &out_mp4,
    )
    .await
    .unwrap();

    let out_analysis = analyze_video_file(&ffprobe, &out_mp4).await.unwrap();
    assert!(!out_analysis.has_audio, "Exported silent MP4 must not contain artificial audio");
    assert_eq!(out_analysis.display_width, out_analysis.display_height);

    // Also encode Animated WebP <= 500 KiB (512x512)
    let (frames, delay_ms) =
        extract_rgba_frames_512(&ffmpeg, &retrieved.source_path, &analysis, &spec, 10)
            .await
            .unwrap();
    let timed: Vec<RgbaFrame512Timed> = frames
        .into_iter()
        .map(|rgba| RgbaFrame512Timed {
            rgba,
            duration_ms: delay_ms,
        })
        .collect();
    let webp = encode_animated_webp_under_500kb(&timed).unwrap();
    assert!(webp.len() <= MAX_ANIMATED_WEBP_BYTES);
    let validated = validate_whatsapp_webp(&webp, true).unwrap();
    assert_eq!((validated.width, validated.height), (512, 512));
    assert!(validated.animated);

    // Cleanup job and verify zero residual files (CLN-01)
    ws_mgr.cleanup_job(&job.job_id).unwrap();
    assert!(!job.root_dir.exists());

    let _ = fs::remove_dir_all(&tmp);
}

#[tokio::test]
async fn e2e_rotated_video_normalizes_dimensions_and_encodes_512_animated_webp() {
    let Some((ffmpeg, ffprobe)) = ffmpeg_available() else {
        eprintln!("Skipping rotated video E2E test: ffmpeg/ffprobe not found on PATH");
        return;
    };

    let tmp = unique_test_dir("rotated");
    let rotated_mp4 = tmp.join("rotated_90.mp4");
    // Coded 640x360 with rotate=90 -> display must become portrait 360x640
    generate_synthetic_mp4(&ffmpeg, &rotated_mp4, 640, 360, 2, true, Some(90));

    let ws_mgr = TemporaryWorkspaceManager::new(tmp.join("ephemeral")).unwrap();
    let job = ws_mgr.create_job().unwrap();

    let retrieved = retrieve_local_video(
        &rotated_mp4,
        &job,
        Arc::new(AtomicBool::new(false)),
        |_| {},
    )
    .await
    .unwrap();
    let analysis = analyze_video_file(&ffprobe, &retrieved.source_path)
        .await
        .unwrap();
    assert!(analysis.has_audio);
    assert_eq!(analysis.rotation_deg, 90);
    assert_eq!(analysis.display_width, 360);
    assert_eq!(analysis.display_height, 640);

    // Extract original audio WAV & verify Symphonia probes it cleanly
    let wav_path = job.processing_dir.join("orig.wav");
    extract_original_audio_wav(&ffmpeg, &retrieved.source_path, 200, 1500, &wav_path)
        .await
        .unwrap();
    let wav_bytes = fs::read(&wav_path).unwrap();
    let audio_probe = probe_audio(&wav_bytes).unwrap();
    assert_eq!(audio_probe.sample_rate, 48_000);
    assert_eq!(audio_probe.channels, 1);

    // Extract frames + encode Animated WebP <= 500 KiB
    let spec = SocialVideoEditSpec {
        start_ms: 200,
        end_ms: 1700,
        crop_x: 0.5,
        crop_y: 0.25,
        crop_zoom: 1.0,
        matte_color_hex: "#000000".to_string(),
    };
    let (frames, delay_ms) =
        extract_rgba_frames_512(&ffmpeg, &retrieved.source_path, &analysis, &spec, 10)
            .await
            .unwrap();
    let timed: Vec<RgbaFrame512Timed> = frames
        .into_iter()
        .map(|rgba| RgbaFrame512Timed {
            rgba,
            duration_ms: delay_ms,
        })
        .collect();
    let webp = encode_animated_webp_under_500kb(&timed).unwrap();
    let info = validate_whatsapp_webp(&webp, true).unwrap();
    assert_eq!((info.width, info.height), (512, 512));
    assert!(info.byte_len <= MAX_ANIMATED_WEBP_BYTES);

    ws_mgr.cleanup_job(&job.job_id).unwrap();
    assert!(!job.root_dir.exists());
    let _ = fs::remove_dir_all(&tmp);
}

#[cfg(unix)]
#[tokio::test]
async fn e2e_mock_ytdlp_import_and_cancel_enforces_no_cookies_and_cleanup() {
    let Some((ffmpeg, ffprobe)) = ffmpeg_available() else {
        eprintln!("Skipping mock yt-dlp E2E test: ffmpeg/ffprobe not found on PATH");
        return;
    };

    let tmp = unique_test_dir("mock_ytdlp");
    let synth_mp4 = tmp.join("reel_fixture.mp4");
    generate_synthetic_mp4(&ffmpeg, &synth_mp4, 360, 640, 2, true, None);

    let fixture_json = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../fixtures/social-import/ig_reel_audio.json");
    assert!(fixture_json.is_file(), "Missing fixture json");

    // 1. Mock yt-dlp that validates compliance flags, writes source.mp4 + info.json, emits progress
    let mock_bin = tmp.join("mock-yt-dlp");
    let script = format!(
        r#"#!/bin/sh
set -eu
HOME_DIR=""
SAW_NO_COOKIES=0
SAW_NO_PLAYLIST=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --no-cookies-from-browser) SAW_NO_COOKIES=1 ;;
    --no-playlist) SAW_NO_PLAYLIST=1 ;;
    -P)
      shift
      case "$1" in
        home:*) HOME_DIR="${{1#home:}}" ;;
      esac
      ;;
  esac
  shift
done
if [ "$SAW_NO_COOKIES" -ne 1 ] || [ "$SAW_NO_PLAYLIST" -ne 1 ]; then
  echo "ERROR: Missing mandatory compliance flags" >&2
  exit 2
fi
echo "STIKSOUND_PROG:50000:100000:1"
cp "{}" "$HOME_DIR/source.mp4"
cp "{}" "$HOME_DIR/source.info.json"
echo "STIKSOUND_PROG:100000:100000:0"
"#,
        synth_mp4.display(),
        fixture_json.display()
    );
    write_executable_script(&mock_bin, &script);

    let ws_mgr = TemporaryWorkspaceManager::new(tmp.join("ephemeral")).unwrap();
    let job = ws_mgr.create_job().unwrap();
    let url = classify_social_url("https://www.instagram.com/reel/Cx9AbCdEf12/").unwrap();

    let mut progress_count = 0usize;
    let retrieved = retrieve_social_video_via_ytdlp(
        &mock_bin,
        Some(&ffmpeg),
        &url,
        &job,
        Arc::new(AtomicBool::new(false)),
        |_| progress_count += 1,
    )
    .await
    .unwrap();

    assert!(progress_count >= 2, "Expected streamed progress events");
    assert_eq!(retrieved.metadata.video_id.as_deref(), Some("Chunk8-jurw"));

    let analysis = analyze_video_file(&ffprobe, &retrieved.source_path)
        .await
        .unwrap();
    assert!(analysis.has_audio);
    assert_eq!((analysis.display_width, analysis.display_height), (360, 640));

    ws_mgr.cleanup_job(&job.job_id).unwrap();
    assert!(!job.root_dir.exists());

    // 2. Mid-download cancellation test (TC-023 / CLN-02)
    let slow_bin = tmp.join("slow-yt-dlp");
    write_executable_script(&slow_bin, "#!/bin/sh\necho 'STIKSOUND_PROG:10:1000:99'\nsleep 30\n");

    let cancel_job = ws_mgr.create_job().unwrap();
    let cancel_flag = Arc::new(AtomicBool::new(false));
    let cancel_trigger = cancel_flag.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(150)).await;
        cancel_trigger.store(true, Ordering::Relaxed);
    });

    let started = Instant::now();
    let res = retrieve_social_video_via_ytdlp(
        &slow_bin,
        None,
        &url,
        &cancel_job,
        cancel_flag,
        |_| {},
    )
    .await;
    assert!(
        matches!(res, Err(SocialImportError::Cancelled(_))),
        "Expected Cancelled error, got: {res:?}"
    );
    assert!(
        started.elapsed() < Duration::from_secs(3),
        "Cancellation must terminate process tree promptly"
    );
    ws_mgr.cleanup_job(&cancel_job.job_id).unwrap();
    assert!(!cancel_job.root_dir.exists());

    // 3. Crash-recovery janitor test (CLN-04 / CLN-05)
    let dead_dir = ws_mgr.base_dir().join("job_crashed_999998");
    fs::create_dir_all(dead_dir.join("source")).unwrap();
    fs::write(dead_dir.join("source/source.mp4"), vec![7u8; 8192]).unwrap();
    let rec = JobStateRecord {
        job_id: "job_crashed_999998".to_string(),
        pid: 999_998,
        state: JobState::Processing,
        created_at_epoch_s: 10,
        updated_at_epoch_s: 10,
        source_file: Some("source/source.mp4".to_string()),
        source_bytes: 8192,
    };
    fs::write(
        dead_dir.join("job-state.json"),
        serde_json::to_vec(&rec).unwrap(),
    )
    .unwrap();
    let report = ws_mgr.recover_stale_jobs();
    assert_eq!(report.recovered_jobs, 1);
    assert!(report.reclaimed_bytes >= 8192);
    assert!(!dead_dir.exists());

    let _ = fs::remove_dir_all(&tmp);
}
