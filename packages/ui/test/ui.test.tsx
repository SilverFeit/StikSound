// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StikSoundError, type MediaEngine, type SoundProvider } from "@stiksound/core";
import { StikSoundMinimalApp, TimelineTrimBar } from "../src/index";

afterEach(() => {
  cleanup();
});

function createTestEngine(width = 800, height = 400, isGif = false): MediaEngine {
  return {
    async probeImage() {
      return {
        format: isGif ? "gif" : "png",
        width,
        height,
        has_alpha: true,
        animated: isGif,
        frame_count: isGif ? 6 : 1,
        duration_ms: isGif ? 1200 : 0
      };
    },
    async renderSticker() {
      return { width: 400, height: 400, data: new Uint8Array(400 * 400 * 4) };
    },
    async encodeWebp() {
      return new Uint8Array([0x52, 0x49, 0x46, 0x46]);
    },
    async probeAudio() {
      return { format: "mp3", duration_ms: 12_000, sample_rate: 44100, channels: 2 };
    },
    async waveform() {
      return {
        buckets: 1024,
        mins: new Float32Array(1024).fill(-0.4),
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
        bytes: new Uint8Array([1, 2, 3, 4]),
        mimeType: req.container === "webm-alpha" ? "video/webm" : "video/mp4",
        extension: req.container === "webm-alpha" ? "webm" : "mp4",
        durationMs: req.endMs - req.startMs,
        hasAlpha: req.container === "webm-alpha"
      };
    },
    async zip() {
      return new Uint8Array([0x50, 0x4b]);
    },
    async unzip() {
      return [];
    }
  };
}

describe("StikSoundMinimalApp UI", () => {
  it("supports GIF/PNG, zero-click hover 1:1 crop, arrow preview/copy, download format picker, and X reset", async () => {
    const saveArtifact = vi.fn().mockResolvedValue(undefined);
    const copyArtifactToClipboard = vi.fn().mockResolvedValue(undefined);
    const provider: SoundProvider = {
      id: "myinstants",
      canResolve: (u) => u.includes("myinstants.com"),
      resolve: async (u) => ({
        page_url: u,
        media_url: "https://www.myinstants.com/media/sounds/test.mp3",
        title: "Test Sound",
        bytes: new Uint8Array([0x49, 0x44, 0x33, 0x03])
      })
    };

    const { container } = render(
      <StikSoundMinimalApp
        engine={createTestEngine(800, 400, true)}
        providers={[provider]}
        shell={{ saveArtifact, copyArtifactToClipboard }}
        initialLocale="es"
      />
    );

    const okArrowBtn = screen.getByTestId("export-ok-btn") as HTMLButtonElement;
    const downloadBtn = screen.getByTestId("download-btn") as HTMLButtonElement;
    expect(okArrowBtn.disabled).toBe(true);
    expect(downloadBtn.disabled).toBe(true);

    // Drop a non-square 800x400 GIF onto the center sticker zone
    const stickerZone = screen.getByTestId("sticker-zone");
    Object.defineProperty(stickerZone, "getBoundingClientRect", {
      value: () => ({ left: 0, top: 0, width: 200, height: 200, right: 200, bottom: 200 })
    });
    const gifFile = new File([new Uint8Array([0x47, 0x49, 0x46, 0x38])], "dance.gif", { type: "image/gif" });
    Object.defineProperty(gifFile, "arrayBuffer", {
      value: async () => new Uint8Array([0x47, 0x49, 0x46, 0x38]).buffer
    });
    fireEvent.drop(stickerZone, { dataTransfer: { files: [gifFile] } });

    await waitFor(() => expect(screen.getByTestId("sticker-loaded-badge")).toBeTruthy());
    // Resolution badge shows input-driven 1:1 400x400 + hover hint
    expect(screen.getByTestId("resolution-pill").textContent).toContain("400×400");
    // Transparency picker is shown directly when alpha exists
    expect(screen.getByTestId("transparency-picker")).toBeTruthy();

    // Zero-click hover move to right side updates crop without any click
    fireEvent.mouseMove(stickerZone, { clientX: 200, clientY: 100 });

    // Submit MyInstants URL in bottom timeline bar
    const urlInput = screen.getByTestId("myinstants-url-input");
    fireEvent.change(urlInput, { target: { value: "https://www.myinstants.com/en/instant/test/" } });
    fireEvent.submit(urlInput.closest("form")!);

    await waitFor(() => expect(screen.getByTestId("duration-readout").textContent).toContain("10.0s / 10.0s"));
    expect(okArrowBtn.disabled).toBe(false);
    expect(downloadBtn.disabled).toBe(false);

    // Click Arrow (➔) -> generates most compatible preview & copies to clipboard without downloading
    fireEvent.click(okArrowBtn);
    await waitFor(() => expect(copyArtifactToClipboard).toHaveBeenCalledTimes(1));
    expect(copyArtifactToClipboard.mock.calls[0]![0].profile).toBe("video-mp4");
    expect(saveArtifact).not.toHaveBeenCalled();
    expect(screen.getByTestId("video-preview-ready")).toBeTruthy();

    // Click Download (⬇) -> opens format picker; pick High Quality / Transparent WebM
    fireEvent.click(downloadBtn);
    expect(screen.getByTestId("download-format-picker")).toBeTruthy();
    fireEvent.click(screen.getByTestId("download-fmt-video-webm-alpha"));
    await waitFor(() => expect(saveArtifact).toHaveBeenCalledTimes(1));
    expect(saveArtifact.mock.calls[0]![0].profile).toBe("video-webm-alpha");

    // Click X (✕) -> resets everything back to 0
    fireEvent.click(screen.getByTestId("reset-all-btn"));
    await waitFor(() => expect(screen.getByTestId("myinstants-url-input")).toBeTruthy());
    expect(okArrowBtn.disabled).toBe(true);
    expect(container.querySelector('[data-testid="sticker-loaded-badge"]')).toBeNull();
  });

  it("preserves a shorter saved trim when repositioning audio under the 10s cap", () => {
    const onChangeRange = vi.fn();
    render(
      <TimelineTrimBar
        hasAudio
        durationMs={8_037}
        startMs={1_000}
        endMs={6_000}
        maxWindowMs={10_000}
        peaks={null}
        isPlaying={false}
        isBusy={false}
        urlInput=""
        onUrlInputChange={vi.fn()}
        onSubmitUrl={vi.fn()}
        onSelectAudioFile={vi.fn()}
        onChangeRange={onChangeRange}
        onTogglePlay={vi.fn()}
        labels={{ placeholder: "Audio", pickBtn: "Audio", play: "Play", stop: "Stop" }}
      />
    );

    const slider = screen.getByTestId("trim-slider") as HTMLInputElement;
    expect(slider.max).toBe("3037");
    expect(slider.step).toBe("1");
    fireEvent.change(slider, { target: { value: "2500" } });
    expect(onChangeRange).toHaveBeenLastCalledWith(2_500, 7_500);
    fireEvent.change(slider, { target: { value: "3037" } });
    expect(onChangeRange).toHaveBeenLastCalledWith(3_037, 8_037);

    const track = screen.getByTestId("waveform-track");
    Object.defineProperty(track, "getBoundingClientRect", {
      value: () => ({ left: 0, top: 0, width: 200, height: 40, right: 200, bottom: 40 })
    });
    fireEvent.click(track, { clientX: 100 });
    expect(onChangeRange).toHaveBeenLastCalledWith(1_519, 6_519);
  });

  it("shows localized error banner when an invalid URL is submitted", async () => {
    const provider: SoundProvider = {
      id: "myinstants",
      canResolve: () => false,
      resolve: async () => {
        throw new StikSoundError("url-rejected");
      }
    };

    render(
      <StikSoundMinimalApp
        engine={createTestEngine()}
        providers={[provider]}
        shell={{ saveArtifact: vi.fn() }}
        initialLocale="es"
      />
    );

    const urlInput = screen.getByTestId("myinstants-url-input");
    fireEvent.change(urlInput, { target: { value: "https://evil.example/sound.mp3" } });
    fireEvent.submit(urlInput.closest("form")!);

    await waitFor(() => expect(screen.getByTestId("error-banner").textContent).toContain("MyInstants"));
  });

  it("switches max duration between 5s and 10s, clamps/expands selection, and updates exported filename", async () => {
    const baseEngine = createTestEngine();
    const longEngine = {
      ...baseEngine,
      probeAudio: async (bytes: Uint8Array) => ({
        ...(await baseEngine.probeAudio(bytes)),
        duration_ms: 15_000
      })
    };
    const saved: Array<{ fileName: string }> = [];
    const provider: SoundProvider = {
      id: "myinstants",
      canResolve: () => true,
      resolve: async (url) => ({
        page_url: url,
        media_url: "https://www.myinstants.com/media/sounds/long.mp3",
        title: "Long Clip",
        bytes: new Uint8Array([1, 2, 3, 4])
      })
    };

    render(
      <StikSoundMinimalApp
        engine={longEngine}
        providers={[provider]}
        shell={{
          saveArtifact: async (artifact) => {
            saved.push({ fileName: artifact.fileName });
          }
        }}
        initialLocale="es"
      />
    );

    // Load a valid PNG sticker via file input inside the app shell
    const appShell = screen.getByTestId("stiksound-minimal-app");
    const stickerInput = appShell.querySelector('input[accept*="image/png"]') as HTMLInputElement;
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], "ok.png", {
      type: "image/png"
    });
    Object.defineProperty(pngFile, "arrayBuffer", {
      value: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).buffer
    });
    fireEvent.change(stickerInput, { target: { files: [pngFile] } });
    await waitFor(() => expect(screen.getByTestId("sticker-loaded-badge")).toBeTruthy());

    // Switch to 5s before importing audio
    fireEvent.click(screen.getByTestId("max-duration-5s"));
    expect(screen.getByTestId("max-duration-5s").getAttribute("aria-pressed")).toBe("true");

    const urlInput = screen.getByTestId("myinstants-url-input");
    fireEvent.change(urlInput, { target: { value: "https://www.myinstants.com/en/instant/test-1/" } });
    fireEvent.submit(urlInput.closest("form")!);

    await waitFor(() => expect(screen.getByTestId("duration-readout").textContent).toBe("5.0s / 5.0s"));

    // Download MP4 at 5s cap
    fireEvent.click(screen.getByTestId("download-btn"));
    const mp4Choice = screen.getByTestId("download-fmt-video-mp4");
    expect(mp4Choice.textContent ?? "").toMatch(/video mp4/i);
    expect(mp4Choice.textContent ?? "").not.toMatch(/whatsapp/i);
    fireEvent.click(mp4Choice);
    await waitFor(() => {
      expect(saved).toHaveLength(1);
      expect(screen.getByTestId("status-banner").textContent ?? "").toMatch(/no lo importa como sticker/i);
    });
    expect(screen.getByTestId("status-banner").textContent ?? "").not.toMatch(/sticker con audio/i);
    expect(saved[0]!.fileName).toMatch(/-5s\.mp4$/);

    // Switch to 10s -> selection expands automatically to 10.0s
    fireEvent.click(screen.getByTestId("max-duration-10s"));
    await waitFor(() => expect(screen.getByTestId("duration-readout").textContent).toBe("10.0s / 10.0s"));

    // Download MP4 at 10s cap
    fireEvent.click(screen.getByTestId("download-btn"));
    fireEvent.click(screen.getByTestId("download-fmt-video-mp4"));
    await waitFor(() => expect(saved).toHaveLength(2));
    expect(saved[1]!.fileName).toMatch(/-10s\.mp4$/);

    // Switch back to 5s -> selection clamps back to 5.0s
    fireEvent.click(screen.getByTestId("max-duration-5s"));
    await waitFor(() => expect(screen.getByTestId("duration-readout").textContent).toBe("5.0s / 5.0s"));
  });

  it("renders subtle copyright footer, redesigned About modal, and switches across all 9 locales including RTL Arabic", () => {
    render(
      <StikSoundMinimalApp
        engine={createTestEngine()}
        providers={[]}
        shell={{ saveArtifact: vi.fn() }}
        initialLocale="es"
        appVersion="1.1.3"
      />
    );

    const footer = screen.getByTestId("copyright-footer");
    expect(footer.textContent?.trim().startsWith("v1.1.3 · Copyright © 2026")).toBe(true);
    expect(screen.getByTestId("footer-version").textContent).toBe("v1.1.3");
    const repoLink = footer.querySelector("a");
    expect(repoLink?.getAttribute("href")).toBe("https://github.com/SilverFeit/StikSound");

    // Open overflow menu and switch language to Chinese, then Arabic (RTL)
    fireEvent.click(screen.getByTestId("overflow-menu-btn"));
    const langSelect = screen.getByTestId("language-select") as HTMLSelectElement;
    expect(langSelect.options).toHaveLength(9);

    fireEvent.change(langSelect, { target: { value: "zh" } });
    expect(screen.getByTestId("stiksound-minimal-app").getAttribute("dir")).toBe("ltr");
    expect(screen.getByTestId("audio-pick-btn").textContent).toBe("音频");

    fireEvent.change(langSelect, { target: { value: "ar" } });
    expect(screen.getByTestId("stiksound-minimal-app").getAttribute("dir")).toBe("rtl");

    fireEvent.change(langSelect, { target: { value: "pt" } });
    expect(screen.getByTestId("audio-pick-btn").textContent).toBe("Áudio");

    // Open About & licenses modal
    fireEvent.click(screen.getByText("Sobre e licenças"));
    const aboutModal = screen.getByTestId("about-modal");
    expect(aboutModal.textContent).toContain("Version 1.1.3");
    expect(aboutModal.textContent).toContain("MIT");
    expect(aboutModal.textContent).toContain("Apache-2.0");
    expect(aboutModal.textContent).toContain("Copyright © 2026 SilverFeit");
    expect(aboutModal.textContent).toContain("symphonia");
  });

  it("shows clear animated-webp-unsupported error on animated GIF and WhatsApp Android Beta notice in download picker (Issues #12 & #13)", async () => {
    render(
      <StikSoundMinimalApp
        engine={createTestEngine(512, 512, true)}
        providers={[]}
        shell={{ saveArtifact: vi.fn() }}
        initialLocale="es"
      />
    );

    // Load animated GIF via file input
    const appShell = screen.getByTestId("stiksound-minimal-app");
    const stickerInput = appShell.querySelector('input[accept*="image/png"]') as HTMLInputElement;
    const gifBytes = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
    const gifFile = new File([gifBytes], "anim.gif", { type: "image/gif" });
    Object.defineProperty(gifFile, "arrayBuffer", { value: async () => gifBytes.buffer });
    fireEvent.change(stickerInput, { target: { files: [gifFile] } });
    await waitFor(() => expect(screen.getByTestId("sticker-loaded-badge")).toBeTruthy());

    // Open download picker -> shows WhatsApp Android Beta compatibility note (Issue #13)
    fireEvent.click(screen.getByTestId("download-btn"));
    const note = screen.getByTestId("download-whatsapp-note");
    expect(note.textContent ?? "").toMatch(/Android con WhatsApp Beta/i);
    expect(note.textContent ?? "").toMatch(/PC/i);

    // Click Static WebP on an animated GIF -> explains animated sticker cannot be static WebP (Issue #12)
    fireEvent.click(screen.getByTestId("download-fmt-standard-webp"));
    await waitFor(() => expect(screen.getByTestId("error-banner")).toBeTruthy());
    const errText = screen.getByTestId("error-banner").textContent ?? "";
    expect(errText).toMatch(/sticker animado/i);
    expect(errText).toMatch(/MP4/i);
    expect(errText).toMatch(/ZIP/i);
    expect(errText).not.toMatch(/no es una imagen compatible/i);
  });

  it("renders fixed top update notification banner when a newer release exists and hides it when up to date", async () => {
    const checkForUpdate = vi.fn().mockResolvedValue({
      version: "1.2.0",
      url: "https://github.com/SilverFeit/StikSound/releases/tag/v1.2.0"
    });

    const { rerender } = render(
      <StikSoundMinimalApp
        engine={createTestEngine()}
        providers={[]}
        shell={{ saveArtifact: vi.fn() }}
        initialLocale="es"
        appVersion="1.1.4"
        checkForUpdate={checkForUpdate}
      />
    );

    await waitFor(() => expect(screen.getByTestId("update-banner")).toBeTruthy());
    expect(screen.getByTestId("update-banner").textContent).toContain("v1.2.0");
    const link = screen.getByTestId("update-banner-link");
    expect(link.getAttribute("href")).toBe("https://github.com/SilverFeit/StikSound/releases/tag/v1.2.0");
    expect(checkForUpdate).toHaveBeenCalledWith("1.1.4", expect.anything());

    // When up to date (check returns null), banner is not shown
    const upToDateCheck = vi.fn().mockResolvedValue(null);
    rerender(
      <StikSoundMinimalApp
        engine={createTestEngine()}
        providers={[]}
        shell={{ saveArtifact: vi.fn() }}
        initialLocale="es"
        appVersion="1.2.0"
        checkForUpdate={upToDateCheck}
      />
    );

    await waitFor(() => expect(screen.queryByTestId("update-banner")).toBeNull());
  });

  it("renders extension view switch buttons (open in tab & fixed side panel) only when provided by shell", () => {
    const openInTab = vi.fn();
    const openSidePanel = vi.fn();

    const { rerender } = render(
      <StikSoundMinimalApp
        engine={createTestEngine()}
        providers={[]}
        shell={{ saveArtifact: vi.fn(), openInTab, openSidePanel }}
        initialLocale="es"
      />
    );

    const tabBtn = screen.getByTestId("open-in-tab-btn");
    const sidePanelBtn = screen.getByTestId("open-sidepanel-btn");
    fireEvent.click(tabBtn);
    fireEvent.click(sidePanelBtn);
    expect(openInTab).toHaveBeenCalledTimes(1);
    expect(openSidePanel).toHaveBeenCalledTimes(1);

    // Without extension callbacks (web / desktop / full tab), neither button is rendered
    rerender(
      <StikSoundMinimalApp
        engine={createTestEngine()}
        providers={[]}
        shell={{ saveArtifact: vi.fn() }}
        initialLocale="es"
      />
    );
    expect(screen.queryByTestId("open-in-tab-btn")).toBeNull();
    expect(screen.queryByTestId("open-sidepanel-btn")).toBeNull();
  });

  it("records from the microphone through the shell and imports the take", async () => {
    const stop = vi.fn().mockResolvedValue({
      bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46, 36, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]),
      name: "mic-20261129-010000.wav"
    });
    const cancel = vi.fn();
    const startAudioRecording = vi.fn().mockResolvedValue({ stop, cancel });

    render(
      <StikSoundMinimalApp
        engine={createTestEngine()}
        providers={[]}
        shell={{ saveArtifact: vi.fn(), startAudioRecording }}
        initialLocale="es"
      />
    );

    fireEvent.click(screen.getByTestId("record-btn"));
    await waitFor(() => expect(screen.getByTestId("record-stop-btn")).toBeTruthy());
    expect(startAudioRecording).toHaveBeenCalledTimes(1);
    expect((screen.getByTestId("audio-pick-btn") as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByTestId("record-stop-btn"));
    await waitFor(() => expect(screen.getByTestId("duration-readout")).toBeTruthy());
    expect(stop).toHaveBeenCalledTimes(1);
    expect(cancel).not.toHaveBeenCalled();
  });

  it("explains how to allow the microphone when the permission is denied", async () => {
    const startAudioRecording = vi
      .fn()
      .mockRejectedValue(new StikSoundError("microphone-denied", "Permission denied"));

    render(
      <StikSoundMinimalApp
        engine={createTestEngine()}
        providers={[]}
        shell={{ saveArtifact: vi.fn(), startAudioRecording }}
        initialLocale="es"
      />
    );

    fireEvent.click(screen.getByTestId("record-btn"));
    const banner = await screen.findByTestId("error-banner");
    expect(banner.textContent).toContain("micrófono");
    expect(banner.textContent).toContain("Ajustes");
    expect(screen.getByTestId("record-btn")).toBeTruthy();
  });

  it("hides the record button when the shell cannot record", () => {
    render(
      <StikSoundMinimalApp
        engine={createTestEngine()}
        providers={[]}
        shell={{ saveArtifact: vi.fn() }}
        initialLocale="es"
      />
    );
    expect(screen.queryByTestId("record-btn")).toBeNull();
  });

  it("opens camera capture modal when shell provides camera bridge and imports recorded sticker", async () => {
    const stopTrack = vi.fn();
    const fakeStream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
    const stopRec = vi.fn().mockResolvedValue({
      bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      name: "cam-20261129-010000.png"
    });
    const cancelRec = vi.fn();
    const camera = {
      openStream: vi.fn().mockResolvedValue(fakeStream),
      startRecording: vi.fn().mockReturnValue({ stop: stopRec, cancel: cancelRec }),
      capturePhoto: vi.fn().mockResolvedValue({
        bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        name: "cam-photo.png"
      })
    };

    render(
      <StikSoundMinimalApp
        engine={createTestEngine()}
        providers={[]}
        shell={{ saveArtifact: vi.fn(), camera }}
        initialLocale="es"
      />
    );

    expect(screen.getByTestId("open-camera-btn")).toBeTruthy();
    fireEvent.click(screen.getByTestId("stage-camera-btn"));
    await waitFor(() => expect(screen.getByTestId("camera-capture-modal")).toBeTruthy());
    await waitFor(() => expect((screen.getByTestId("camera-record-btn") as HTMLButtonElement).disabled).toBe(false));

    fireEvent.click(screen.getByTestId("camera-record-btn"));
    await waitFor(() => expect(screen.getByTestId("camera-stop-btn")).toBeTruthy());
    fireEvent.click(screen.getByTestId("camera-stop-btn"));

    await waitFor(() => expect(screen.queryByTestId("camera-capture-modal")).toBeNull());
    await waitFor(() => expect(screen.getByTestId("resolution-pill")).toBeTruthy());
    expect(stopRec).toHaveBeenCalledTimes(1);
    expect(stopTrack).toHaveBeenCalled();
  });

  it("explains desktop-only social URL import cleanly when pasting/submitting Instagram or TikTok links in Web or Extension", async () => {
    const resolveSpy = vi.fn();
    const provider: SoundProvider = {
      id: "myinstants",
      canResolve: () => true,
      resolve: resolveSpy
    };

    render(
      <StikSoundMinimalApp
        engine={createTestEngine()}
        providers={[provider]}
        shell={{ saveArtifact: vi.fn() }}
        initialLocale="es"
      />
    );

    const urlInput = screen.getByTestId("myinstants-url-input");
    fireEvent.change(urlInput, { target: { value: "https://www.instagram.com/reel/C1234567890/" } });
    fireEvent.submit(urlInput.closest("form")!);

    await waitFor(() =>
      expect(screen.getByTestId("error-banner").textContent).toContain("app de escritorio")
    );
    expect(resolveSpy).not.toHaveBeenCalled();
  });
});
