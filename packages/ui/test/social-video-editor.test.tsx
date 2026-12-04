// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExportArtifact, MediaEngine } from "@stiksound/core";
import {
  StikSoundMinimalApp,
  type ImportedVideoJob,
  type ShellBridge,
  type SocialVideoBridge
} from "../src";
import arLocale from "../src/locales/ar.json";
import deLocale from "../src/locales/de.json";
import enLocale from "../src/locales/en.json";
import esLocale from "../src/locales/es.json";
import frLocale from "../src/locales/fr.json";
import itLocale from "../src/locales/it.json";
import ptLocale from "../src/locales/pt.json";
import ruLocale from "../src/locales/ru.json";
import zhLocale from "../src/locales/zh.json";

afterEach(cleanup);

function createMockEngine(): MediaEngine {
  return {
    async probeImage() {
      return {
        format: "webp",
        width: 512,
        height: 512,
        has_alpha: true,
        animated: true,
        frame_count: 20,
        duration_ms: 2000
      };
    },
    async renderSticker() {
      return { width: 512, height: 512, data: new Uint8Array(512 * 512 * 4) };
    },
    async encodeWebp() {
      return new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    },
    async encodeAnimatedWebp() {
      return new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    },
    async probeAudio() {
      return { format: "wav", duration_ms: 4000, sample_rate: 48000, channels: 1 };
    },
    async waveform() {
      return {
        buckets: 1024,
        mins: new Float32Array(1024).fill(-0.3),
        maxs: new Float32Array(1024).fill(0.4)
      };
    },
    async renderAudio(_bytes, edit) {
      return {
        sampleRate: 48000,
        channels: 1,
        samples: new Float32Array(48000),
        durationMs: edit.end_ms - edit.start_ms
      };
    },
    async encodeOpus() {
      return new Uint8Array([0x4f, 0x67, 0x67, 0x53]);
    },
    async renderVideo(req) {
      return {
        bytes: new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]),
        mimeType: req.container === "webm-alpha" ? "video/webm" : "video/mp4",
        extension: req.container === "webm-alpha" ? "webm" : "mp4",
        durationMs: 2000,
        hasAlpha: req.container === "webm-alpha"
      };
    },
    async zip() {
      return new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    },
    async unzip() {
      return [];
    }
  };
}

function makeJob(overrides?: Partial<ImportedVideoJob>): ImportedVideoJob {
  return {
    job_id: "job_test_0001",
    preview_url: "stiksound-job://localhost/job_test_0001/preview",
    audio_url: "stiksound-job://localhost/job_test_0001/audio",
    source_size_bytes: 2_500_000,
    waveform_mins: new Array(64).fill(-0.4),
    waveform_maxs: new Array(64).fill(0.5),
    analysis: {
      container: "mp4",
      duration_ms: 8000,
      coded_width: 1080,
      coded_height: 1920,
      rotation_deg: 0,
      display_width: 1080,
      display_height: 1920,
      aspect_ratio: 1080 / 1920,
      fps_num: 30,
      fps_den: 1,
      effective_fps: 30,
      is_vfr: false,
      pix_fmt: "yuv420p",
      video_codec: "h264",
      bitrate_bps: 2_000_000,
      has_audio: true,
      audio_streams_count: 1,
      audio_codec: "aac",
      audio_sample_rate: 48000,
      audio_duration_ms: 8000
    },
    metadata: {
      platform: "instagram",
      original_url: "https://www.instagram.com/reel/Cx9AbCdEf12/",
      resolved_url: "https://www.instagram.com/reel/Cx9AbCdEf12/",
      video_id: "Cx9AbCdEf12",
      author: "creator_demo",
      title: "Sample Reel",
      available_heights: [720, 1080]
    },
    ...overrides
  };
}

describe("StikSound 2.0 Social Video Editor UI", () => {
  it("keeps 100% locale key parity across all 9 UI languages", () => {
    const all = [
      ["es", esLocale],
      ["en", enLocale],
      ["pt", ptLocale],
      ["fr", frLocale],
      ["de", deLocale],
      ["it", itLocale],
      ["ru", ruLocale],
      ["zh", zhLocale],
      ["ar", arLocale]
    ] as const;
    const baseKeys = Object.keys(enLocale).sort();
    for (const [code, localeObj] of all) {
      expect(Object.keys(localeObj).sort(), `Locale ${code} key mismatch`).toEqual(baseKeys);
    }
  });

  it("Scenario A: imports public reel, adjusts zoom & trim, exports Animated WebP, and cleans up on Reset", async () => {
    const saved: ExportArtifact[] = [];
    const job = makeJob();
    const socialBridge: SocialVideoBridge = {
      getExtractorStatus: vi.fn(async () => ({ available: false, source: "missing" })),
      installExtractor: vi.fn(async () => ({ available: true, source: "managed", version: "2026.01.01" })),
      importSocialUrl: vi.fn(async (_url, onProgress) => {
        onProgress?.({
          job_id: job.job_id,
          state: "DOWNLOADING",
          downloaded_bytes: 1_250_000,
          total_bytes: 2_500_000,
          percent: 50
        });
        return job;
      }),
      importLocalVideo: vi.fn(async () => job),
      cancelJob: vi.fn(async () => undefined),
      cleanupAllJobs: vi.fn(async () => undefined),
      commitSticker: vi.fn(async () => ({
        webp_bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46, 12, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
        audio_wav_bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46]),
        duration_ms: 5000,
        audio_mode: "original" as const,
        size_bytes: 120_000,
        frame_count: 50
      })),
      exportVideo: vi.fn(async () => new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]))
    };

    const shell: ShellBridge = {
      socialVideo: socialBridge,
      saveArtifact: async (a) => {
        saved.push(a);
      }
    };

    render(
      <StikSoundMinimalApp
        engine={createMockEngine()}
        shell={shell}
        initialLocale="en"
        checkForUpdate={false}
      />
    );

    // Open Video URL modal
    fireEvent.click(screen.getByTestId("open-social-video-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("extractor-install-banner")).toBeTruthy();
    });

    // Click opt-in install extractor
    fireEvent.click(screen.getByTestId("install-extractor-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("extractor-install-banner")).toBeNull();
    });

    // Paste Instagram URL -> platform badge appears -> submit
    fireEvent.change(screen.getByTestId("social-url-input"), {
      target: { value: "https://www.instagram.com/reel/Cx9AbCdEf12/" }
    });
    expect(screen.getByTestId("social-platform-badge").textContent).toContain("Instagram");
    fireEvent.click(screen.getByTestId("social-url-submit-btn"));

    // Enters video editor with SquareCropStage, VideoTrimTimeline, AudioModeSelector
    await waitFor(() => {
      expect(screen.getByTestId("social-video-editor")).toBeTruthy();
    });
    expect(screen.getByTestId("audio-mode-original").className).toContain("active");

    // Adjust zoom to 2.0x and switch cap to 5s
    fireEvent.change(screen.getByTestId("crop-zoom-slider"), { target: { value: "2" } });
    expect(screen.getByTestId("crop-resolution-pill").textContent).toContain("2.0×");
    fireEvent.click(screen.getByTestId("video-cap-5s"));
    expect(screen.getByTestId("video-duration-readout").textContent).toContain("5.0s / 5s");

    // Open Download picker and export Animated WebP
    fireEvent.click(screen.getByTestId("download-btn"));
    fireEvent.click(screen.getByTestId("download-fmt-animated-webp"));

    await waitFor(() => {
      expect(saved.length).toBe(1);
    });
    expect(saved[0]!.profile).toBe("animated-webp");
    expect(socialBridge.commitSticker).toHaveBeenCalledWith(
      expect.objectContaining({
        job_id: "job_test_0001",
        crop_zoom: 2,
        audio_mode: "original",
        start_ms: 0,
        end_ms: 5000
      })
    );

    // Click Reset (✕) -> must call cancelJob to guarantee ephemeral cleanup
    fireEvent.click(screen.getByTestId("reset-all-btn"));
    expect(socialBridge.cancelJob).toHaveBeenCalledWith("job_test_0001");
  });

  it("Scenario B & C: silent video disables Original audio, allows MP4/WebP without audio, and supports Replace + offset", async () => {
    const saved: ExportArtifact[] = [];
    const silentJob = makeJob({
      job_id: "job_silent_0002",
      audio_url: null,
      waveform_mins: null,
      waveform_maxs: null,
      analysis: {
        ...makeJob().analysis,
        has_audio: false,
        audio_streams_count: 0,
        audio_codec: null,
        audio_sample_rate: null,
        audio_duration_ms: null
      }
    });

    const socialBridge: SocialVideoBridge = {
      getExtractorStatus: vi.fn(async () => ({ available: true, source: "managed" })),
      installExtractor: vi.fn(async () => ({ available: true, source: "managed" })),
      importSocialUrl: vi.fn(async () => silentJob),
      importLocalVideo: vi.fn(async () => silentJob),
      cancelJob: vi.fn(async () => undefined),
      cleanupAllJobs: vi.fn(async () => undefined),
      commitSticker: vi.fn(async (params) => ({
        webp_bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46, 12, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
        audio_wav_bytes: null,
        duration_ms: params.end_ms - params.start_ms,
        audio_mode: params.audio_mode,
        size_bytes: 95_000,
        frame_count: 40
      })),
      exportVideo: vi.fn(async () => new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]))
    };

    render(
      <StikSoundMinimalApp
        engine={createMockEngine()}
        shell={{
          socialVideo: socialBridge,
          saveArtifact: async (a) => {
            saved.push(a);
          }
        }}
        initialLocale="en"
        checkForUpdate={false}
      />
    );

    fireEvent.click(screen.getByTestId("open-social-video-btn"));
    fireEvent.change(screen.getByTestId("social-url-input"), {
      target: { value: "https://www.tiktok.com/@demo/video/7321987654321098765" }
    });
    expect(screen.getByTestId("social-platform-badge").textContent).toContain("TikTok");
    fireEvent.click(screen.getByTestId("social-url-submit-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("social-video-editor")).toBeTruthy();
    });

    // Scenario B assertions: Original disabled, Mute active, explicit "no original sound" badge shown
    expect((screen.getByTestId("audio-mode-original") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("audio-mode-none").className).toContain("active");
    expect(screen.getByTestId("video-no-audio-badge")).toBeTruthy();

    // Download picker: MP4 is enabled for silent video, Sound Bundle is disabled
    fireEvent.click(screen.getByTestId("download-btn"));
    expect((screen.getByTestId("download-fmt-sound-bundle") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("download-fmt-video-mp4") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId("download-fmt-video-mp4"));

    await waitFor(() => {
      expect(saved.length).toBe(1);
    });
    expect(socialBridge.exportVideo).toHaveBeenCalledWith(
      expect.objectContaining({
        job_id: "job_silent_0002",
        audio_mode: "none",
        profile: "video-mp4"
      })
    );

    // Scenario C: switch to Replace mode -> audio offset slider & TimelineTrimBar appear
    fireEvent.click(screen.getByTestId("audio-mode-replace"));
    expect(screen.getByTestId("audio-offset-control")).toBeTruthy();
    fireEvent.change(screen.getByTestId("audio-offset-slider"), { target: { value: "750" } });
    expect(screen.getByTestId("audio-offset-control").textContent).toContain("+0.75s");
  });

  it("highlights local fallback when social URL hits an auth wall", async () => {
    const socialBridge: SocialVideoBridge = {
      getExtractorStatus: vi.fn(async () => ({ available: true, source: "managed" })),
      installExtractor: vi.fn(async () => ({ available: true, source: "managed" })),
      importSocialUrl: vi.fn(async () => {
        throw new Error("social-auth-required: Login wall encountered");
      }),
      importLocalVideo: vi.fn(async () => makeJob()),
      cancelJob: vi.fn(async () => undefined),
      cleanupAllJobs: vi.fn(async () => undefined),
      commitSticker: vi.fn(async () => ({
        webp_bytes: new Uint8Array(),
        duration_ms: 1000,
        audio_mode: "none" as const,
        size_bytes: 100,
        frame_count: 10
      })),
      exportVideo: vi.fn(async () => new Uint8Array())
    };

    render(
      <StikSoundMinimalApp
        engine={createMockEngine()}
        shell={{ socialVideo: socialBridge, saveArtifact: async () => undefined }}
        initialLocale="en"
        checkForUpdate={false}
      />
    );

    fireEvent.click(screen.getByTestId("open-social-video-btn"));
    fireEvent.change(screen.getByTestId("social-url-input"), {
      target: { value: "https://www.instagram.com/reel/Private1234/" }
    });
    fireEvent.click(screen.getByTestId("social-url-submit-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("social-import-error")).toBeTruthy();
    });
    expect(screen.getByTestId("social-local-fallback").className).toContain("highlighted");
  });

  it("shows install banner and actionable FFmpeg error when yt-dlp exists but FFmpeg is missing", async () => {
    const socialBridge: SocialVideoBridge = {
      getExtractorStatus: vi.fn(async () => ({
        available: true,
        source: "managed",
        ffmpeg_available: false,
        ffmpeg_source: "missing"
      })),
      installExtractor: vi.fn(async () => ({
        available: true,
        source: "managed",
        ffmpeg_available: true,
        ffmpeg_source: "managed"
      })),
      importSocialUrl: vi.fn(async () => {
        throw new Error("ffmpeg-unavailable: FFmpeg/FFprobe binaries were not found");
      }),
      importLocalVideo: vi.fn(async () => makeJob()),
      cancelJob: vi.fn(async () => undefined),
      cleanupAllJobs: vi.fn(async () => undefined),
      commitSticker: vi.fn(async () => ({
        webp_bytes: new Uint8Array(),
        duration_ms: 1000,
        audio_mode: "none" as const,
        size_bytes: 100,
        frame_count: 10
      })),
      exportVideo: vi.fn(async () => new Uint8Array())
    };

    render(
      <StikSoundMinimalApp
        engine={createMockEngine()}
        shell={{ socialVideo: socialBridge, saveArtifact: async () => undefined }}
        initialLocale="es"
        checkForUpdate={false}
      />
    );

    fireEvent.click(screen.getByTestId("open-social-video-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("extractor-install-banner")).toBeTruthy();
    });

    fireEvent.change(screen.getByTestId("social-url-input"), {
      target: { value: "https://www.instagram.com/p/DgJOnqEvMc1/" }
    });
    fireEvent.click(screen.getByTestId("social-url-submit-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("social-import-error").textContent).toContain("FFmpeg/FFprobe");
    });

    fireEvent.click(screen.getByTestId("install-extractor-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("extractor-install-banner")).toBeNull();
    });
    expect(socialBridge.installExtractor).toHaveBeenCalledTimes(1);
  });

  it("shows system-FFmpeg guidance and re-check button on macOS when FFmpeg is not auto-installable", async () => {
    let ffmpegInstalled = false;
    let ytdlpInstalled = false;
    const socialBridge: SocialVideoBridge = {
      getExtractorStatus: vi.fn(async () => ({
        available: ytdlpInstalled,
        source: ytdlpInstalled ? "managed" : "missing",
        version: ytdlpInstalled ? "2026.11.23" : null,
        ffmpeg_available: ffmpegInstalled,
        ffmpeg_source: ffmpegInstalled ? "system" : "missing",
        ffmpeg_auto_installable: false
      })),
      installExtractor: vi.fn(async () => {
        ytdlpInstalled = true;
        return {
          available: true,
          source: "managed",
          version: "2026.11.23",
          ffmpeg_available: false,
          ffmpeg_source: "missing",
          ffmpeg_auto_installable: false
        };
      }),
      importSocialUrl: vi.fn(async () => makeJob()),
      importLocalVideo: vi.fn(async () => makeJob()),
      cancelJob: vi.fn(async () => undefined),
      cleanupAllJobs: vi.fn(async () => undefined),
      commitSticker: vi.fn(async () => ({
        webp_bytes: new Uint8Array(),
        duration_ms: 1000,
        audio_mode: "none" as const,
        size_bytes: 100,
        frame_count: 10
      })),
      exportVideo: vi.fn(async () => new Uint8Array())
    };

    render(
      <StikSoundMinimalApp
        engine={createMockEngine()}
        shell={{ socialVideo: socialBridge, saveArtifact: async () => undefined }}
        initialLocale="es"
        checkForUpdate={false}
      />
    );

    fireEvent.click(screen.getByTestId("open-social-video-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("extractor-install-banner")).toBeTruthy();
    });

    // Installing yt-dlp succeeds and transitions cleanly to manual FFmpeg guidance (no install loop)
    fireEvent.click(screen.getByTestId("install-extractor-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("extractor-install-banner")).toBeNull();
      expect(screen.getByTestId("ffmpeg-manual-install-banner")).toBeTruthy();
    });
    expect(screen.getByTestId("ffmpeg-manual-install-banner").textContent).toContain("brew install ffmpeg");
    expect(socialBridge.installExtractor).toHaveBeenCalledTimes(1);

    // Once user installs FFmpeg on macOS, clicking Re-check clears the banner
    ffmpegInstalled = true;
    fireEvent.click(screen.getByTestId("recheck-ffmpeg-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("ffmpeg-manual-install-banner")).toBeNull();
    });
  });

  it("routes Desktop camera video recordings into the 2.0 video editor while keeping camera photos in classic flow", async () => {
    const job = makeJob({ job_id: "job_cam_0003" });
    const importLocalVideo = vi.fn(async (_file: File) => job);
    const socialBridge: SocialVideoBridge = {
      getExtractorStatus: vi.fn(async () => ({ available: true, source: "managed", ffmpeg_available: true })),
      installExtractor: vi.fn(async () => ({ available: true, source: "managed", ffmpeg_available: true })),
      importSocialUrl: vi.fn(async () => job),
      importLocalVideo,
      cancelJob: vi.fn(async () => undefined),
      cleanupAllJobs: vi.fn(async () => undefined),
      commitSticker: vi.fn(async () => ({
        webp_bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46, 12, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
        duration_ms: 2000,
        audio_mode: "none" as const,
        size_bytes: 12000,
        frame_count: 20
      })),
      exportVideo: vi.fn(async () => new Uint8Array())
    };

    const webmBytes = new Uint8Array([
      0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d
    ]);
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 10, 0, 0, 0, 10,
      8, 6
    ]);

    const fakeStream = { getTracks: () => [{ stop: vi.fn() }] } as unknown as MediaStream;
    const cameraBridge = {
      openStream: vi.fn(async () => fakeStream),
      startRecording: vi.fn(() => ({
        stop: vi.fn(async () => ({ bytes: webmBytes, name: "camera-20261129.webm" })),
        cancel: vi.fn()
      })),
      capturePhoto: vi.fn(async () => ({ bytes: pngBytes, name: "photo-20261129.png" }))
    };

    const engine = createMockEngine();
    const probeSpy = vi.spyOn(engine, "probeImage");

    render(
      <StikSoundMinimalApp
        engine={engine}
        shell={{
          socialVideo: socialBridge,
          camera: cameraBridge,
          saveArtifact: async () => undefined
        }}
        initialLocale="en"
        checkForUpdate={false}
      />
    );

    // 1. Capture a video clip from camera -> must open 2.0 video editor via importLocalVideo
    fireEvent.click(screen.getByTestId("open-camera-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("camera-capture-modal")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("camera-record-btn"));
    fireEvent.click(screen.getByTestId("camera-stop-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("social-video-editor")).toBeTruthy();
    });
    expect(importLocalVideo).toHaveBeenCalledTimes(1);
    const passedFile = importLocalVideo.mock.calls[0]![0] as File;
    expect(passedFile.name).toBe("camera-20261129.webm");
    expect(passedFile.type).toBe("video/webm");

    // Reset back to empty stage
    fireEvent.click(screen.getByTestId("reset-all-btn"));

    // 2. Capture a photo from camera -> must stay in classic image flow (NOT social video editor)
    fireEvent.click(screen.getByTestId("open-camera-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("camera-capture-modal")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("camera-photo-btn"));

    await waitFor(() => {
      expect(probeSpy).toHaveBeenCalled();
    });
    expect(importLocalVideo).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("social-video-editor")).toBeNull();
  });

  it("imports native OS dropped video paths via importLocalVideoPath without serializing bytes", async () => {
    const job = makeJob({ job_id: "job_native_drop_0004" });
    let dropHandler: ((path: string) => void) | null = null;
    const importLocalVideo = vi.fn(async () => job);
    const importLocalVideoPath = vi.fn(async () => job);

    const socialBridge: SocialVideoBridge = {
      getExtractorStatus: vi.fn(async () => ({ available: true, source: "managed", ffmpeg_available: true })),
      installExtractor: vi.fn(async () => ({ available: true, source: "managed", ffmpeg_available: true })),
      importSocialUrl: vi.fn(async () => job),
      importLocalVideo,
      importLocalVideoPath,
      onNativeVideoDrop: vi.fn((cb) => {
        dropHandler = cb;
        return () => {
          dropHandler = null;
        };
      }),
      cancelJob: vi.fn(async () => undefined),
      cleanupAllJobs: vi.fn(async () => undefined),
      commitSticker: vi.fn(async () => ({
        webp_bytes: new Uint8Array(),
        duration_ms: 1000,
        audio_mode: "none" as const,
        size_bytes: 100,
        frame_count: 10
      })),
      exportVideo: vi.fn(async () => new Uint8Array())
    };

    render(
      <StikSoundMinimalApp
        engine={createMockEngine()}
        shell={{ socialVideo: socialBridge, saveArtifact: async () => undefined }}
        initialLocale="en"
        checkForUpdate={false}
      />
    );

    expect(dropHandler).not.toBeNull();
    dropHandler!("C:\\Users\\demo\\Videos\\clip.mp4");

    await waitFor(() => {
      expect(screen.getByTestId("social-video-editor")).toBeTruthy();
    });
    expect(importLocalVideoPath).toHaveBeenCalledWith("C:\\Users\\demo\\Videos\\clip.mp4");
    expect(importLocalVideo).not.toHaveBeenCalled();
  });

  it("hides Desktop social video button on Web/Extension and shows desktop-only message on pasted Reel URL", async () => {
    render(
      <StikSoundMinimalApp
        engine={createMockEngine()}
        shell={{ saveArtifact: async () => undefined }}
        initialLocale="en"
        checkForUpdate={false}
      />
    );

    expect(screen.queryByTestId("open-social-video-btn")).toBeNull();

    const pasteEvent = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: {
        files: [],
        items: [],
        getData: (type: string) =>
          type === "text/plain" ? "https://www.instagram.com/reel/DesktopOnly1/" : ""
      }
    });
    window.dispatchEvent(pasteEvent);

    await waitFor(() => {
      expect(screen.getByText(/desktop/i)).toBeTruthy();
    });
  });

  it("imports Instagram photo posts as static stickers and keeps the audio field ready", async () => {
    const fakeJpeg = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46];
    const photoJob: ImportedVideoJob = {
      ...makeJob({
        job_id: "ig-photo-job",
        preview_url: "",
        audio_url: null
      }),
      media_kind: "image",
      image_bytes: fakeJpeg,
      image_file_name: "instagram-DgQV0hQoohk.jpg"
    };

    const socialBridge: SocialVideoBridge = {
      getExtractorStatus: vi.fn(async () => ({
        available: true,
        source: "managed" as const,
        ffmpeg_available: true,
        ffmpeg_source: "managed" as const
      })),
      installExtractor: vi.fn(async () => ({ available: true, source: "managed" as const })),
      importSocialUrl: vi.fn(async () => photoJob),
      importLocalVideo: vi.fn(async () => photoJob),
      cancelJob: vi.fn(async () => undefined),
      cleanupAllJobs: vi.fn(async () => undefined),
      commitSticker: vi.fn(async () => ({
        webp_bytes: new Uint8Array(),
        duration_ms: 1000,
        audio_mode: "none" as const,
        size_bytes: 100,
        frame_count: 10
      })),
      exportVideo: vi.fn(async () => new Uint8Array())
    };

    render(
      <StikSoundMinimalApp
        engine={createMockEngine()}
        shell={{
          socialVideo: socialBridge,
          saveArtifact: async () => undefined
        }}
        initialLocale="es"
        checkForUpdate={false}
      />
    );

    fireEvent.click(screen.getByTestId("open-social-video-btn"));
    const input = await screen.findByTestId("social-url-input");
    fireEvent.change(input, { target: { value: "https://www.instagram.com/p/DgQV0hQoohk/" } });
    fireEvent.click(screen.getByTestId("social-url-submit-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("status-banner").textContent).toContain("Foto importada como sticker");
    });
    expect(screen.queryByTestId("social-video-editor")).toBeNull();
    expect(screen.getByTestId("myinstants-url-input")).toBeTruthy();
  });
});
