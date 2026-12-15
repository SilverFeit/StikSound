// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StikSoundError, type MediaEngine, type SoundProvider } from "@stiksound/core";
import { createMemoryLibraryStore, StikSoundMinimalApp, TimelineTrimBar } from "../src/index";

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
      expect(screen.getByTestId("status-banner").textContent ?? "").toMatch(/no crea un sticker/i);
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

  it("shows clear animated-webp-unsupported error on animated GIF and WhatsApp gallery notice in download picker (Issues #12 & #13)", async () => {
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

    // Open download picker -> shows the gallery create path, including iPhone (Issue #13)
    fireEvent.click(screen.getByTestId("download-btn"));
    const note = screen.getByTestId("download-whatsapp-note");
    expect(note.textContent ?? "").toMatch(/iPhone/i);
    expect(note.textContent ?? "").toMatch(/no crea un sticker/i);
    expect(note.textContent ?? "").toMatch(/WhatsApp Desktop/i);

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

    expect(screen.queryByTestId("stage-camera-btn")).toBeNull();
    fireEvent.click(screen.getByTestId("open-camera-btn"));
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

  it("asks before creating the library and then reuses a saved sticker", async () => {
    const library = createMemoryLibraryStore();
    render(
      <StikSoundMinimalApp
        engine={createTestEngine(800, 400, true)}
        shell={{ saveArtifact: vi.fn(), library }}
        platform={{ videoStickers: true }}
        initialLocale="es"
      />
    );

    fireEvent.click(screen.getByTestId("open-library-btn"));
    await waitFor(() => expect(screen.getByTestId("library-consent-dialog")).toBeTruthy());
    fireEvent.click(screen.getByTestId("library-consent-decline"));
    await waitFor(() => expect(screen.queryByTestId("library-consent-dialog")).toBeNull());
    expect(screen.queryByTestId("library-view")).toBeNull();

    const gifFile = new File([new Uint8Array([0x47, 0x49, 0x46, 0x38])], "dance.gif", { type: "image/gif" });
    Object.defineProperty(gifFile, "arrayBuffer", {
      value: async () => new Uint8Array([0x47, 0x49, 0x46, 0x38]).buffer
    });
    fireEvent.drop(screen.getByTestId("sticker-zone"), { dataTransfer: { files: [gifFile] } });
    await waitFor(() => expect(screen.getByTestId("sticker-loaded-badge")).toBeTruthy());
    expect(await library.list()).toEqual([]);

    fireEvent.click(screen.getByTestId("open-library-btn"));
    await waitFor(() => expect(screen.getByTestId("library-consent-accept")).toBeTruthy());
    fireEvent.click(screen.getByTestId("library-consent-accept"));
    await waitFor(() => expect(screen.getByTestId("library-view")).toBeTruthy());
    expect(screen.getByTestId("library-tab-media")).toBeTruthy();
    expect(screen.getByTestId("library-tab-audio")).toBeTruthy();
    expect(screen.getByTestId("library-filter-gif")).toBeTruthy();
    expect(screen.getByTestId("library-filter-video")).toBeTruthy();
    expect(screen.getByTestId("library-filter-image")).toBeTruthy();
    expect(screen.getByTestId("library-empty")).toBeTruthy();

    fireEvent.click(screen.getByTestId("library-back"));
    await waitFor(() => expect(screen.getByTestId("sticker-zone")).toBeTruthy());
    fireEvent.drop(screen.getByTestId("sticker-zone"), { dataTransfer: { files: [gifFile] } });
    await waitFor(async () => expect(await library.list()).toHaveLength(1));
    expect((await library.list())[0]?.kind).toBe("gif");

    fireEvent.click(screen.getByTestId("open-library-btn"));
    await waitFor(() => expect(screen.getByTestId("library-view")).toBeTruthy());
    expect(screen.queryByTestId("library-consent-dialog")).toBeNull();
    // Auto-selects the non-empty GIF filter so the saved GIF is immediately visible
    await waitFor(() => expect(screen.getByTestId("library-view").textContent).toContain("dance.gif"));
    expect(screen.getByTestId("library-filter-gif").getAttribute("aria-pressed")).toBe("true");

    const putSpy = vi.spyOn(library, "put");
    const touchSpy = vi.spyOn(library, "touch");
    const openSaved = screen.getByTestId("library-item").querySelector("button");
    expect(openSaved).toBeTruthy();
    fireEvent.click(openSaved!);
    await waitFor(() => expect(screen.queryByTestId("library-view")).toBeNull());
    expect(screen.getByTestId("sticker-loaded-badge").textContent).toContain("dance.gif");
    expect(await library.list()).toHaveLength(1);
    expect(touchSpy).toHaveBeenCalledTimes(1);
    expect(putSpy).not.toHaveBeenCalled();

    // Toggling library button opens and closes cleanly, and delete requires confirmation
    fireEvent.click(screen.getByTestId("open-library-btn"));
    await waitFor(() => expect(screen.getByTestId("library-view")).toBeTruthy());
    const savedId = (await library.list())[0]!.id;
    fireEvent.click(screen.getByTestId(`library-delete-${savedId}`));
    fireEvent.click(screen.getByTestId("library-delete-cancel"));
    expect(screen.getByTestId("library-item")).toBeTruthy();

    fireEvent.click(screen.getByTestId(`library-delete-${savedId}`));
    fireEvent.click(screen.getByTestId("library-delete-confirm"));
    await waitFor(() => expect(screen.getByTestId("library-empty")).toBeTruthy());

    fireEvent.click(screen.getByTestId("open-library-btn"));
    await waitFor(() => expect(screen.queryByTestId("library-view")).toBeNull());
  });

  it("dismisses library consent dialog on Escape without enabling library and uses desktop openVideoJob fast path", async () => {
    const library = createMemoryLibraryStore();
    const getBytesSpy = vi.spyOn(library, "getBytes");
    const openVideoJob = vi.fn().mockResolvedValue({
      job_id: "job_fast123",
      preview_url: "http://stiksound-job.localhost/job_fast123/preview",
      audio_url: null,
      analysis: {
        duration_ms: 4000,
        width: 720,
        height: 1280,
        display_width: 720,
        display_height: 1280,
        rotation_deg: 0,
        effective_fps: 30,
        has_audio: false,
        video_codec: "h264",
        audio_codec: null,
        container: "mp4"
      },
      metadata: { platform: "local", title: "clip" },
      waveform_mins: null,
      waveform_maxs: null,
      source_size_bytes: 1024
    });

    const desktopLibrary = {
      ...library,
      async list() {
        const rows = await library.list();
        return rows.map((row) => ({
          ...row,
          previewUrl: `http://stiksound-job.localhost/library/${row.id}`
        }));
      },
      openVideoJob
    };

    render(
      <StikSoundMinimalApp
        engine={createTestEngine()}
        shell={{
          saveArtifact: vi.fn(),
          library: desktopLibrary,
          socialVideo: {
            getExtractorStatus: vi.fn(),
            installExtractor: vi.fn(),
            importSocialUrl: vi.fn(),
            importLocalVideo: vi.fn(),
            cancelJob: vi.fn().mockResolvedValue(undefined),
            cleanupAllJobs: vi.fn().mockResolvedValue(undefined),
            commitSticker: vi.fn(),
            exportVideo: vi.fn()
          }
        }}
        platform={{ videoStickers: true }}
        initialLocale="es"
      />
    );

    // Escape closes consent dialog without accepting
    fireEvent.click(screen.getByTestId("open-library-btn"));
    await waitFor(() => expect(screen.getByTestId("library-consent-dialog")).toBeTruthy());
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("library-consent-dialog")).toBeNull());
    expect((await library.status()).consent).toBe("unset");

    // Accept and seed a video entry, then open it via zero-copy openVideoJob
    await library.setConsent("accepted");
    const videoEntry = await library.put({
      bytes: new Uint8Array([0, 0, 0, 1]),
      sourceName: "clip.mp4",
      format: "mp4",
      kind: "video",
      durationMs: 4000
    });
    fireEvent.click(screen.getByTestId("open-library-btn"));
    await waitFor(() => expect(screen.getByTestId("library-item")).toBeTruthy());
    fireEvent.click(screen.getByTestId("library-item").querySelector("button")!);
    await waitFor(() => expect(openVideoJob).toHaveBeenCalledWith(videoEntry.id));
    await waitFor(() => expect(screen.getByTestId("social-video-editor")).toBeTruthy());
    expect(getBytesSpy).not.toHaveBeenCalled();
  });

  it("supports favorites, collections CRUD, recent view, search, rename, auto-save toggle, and invalid entries", async () => {
    const baseStore = createMemoryLibraryStore();
    await baseStore.setConsent("accepted");
    const img = await baseStore.put({
      bytes: new Uint8Array([1, 2, 3]),
      sourceName: "cat.png",
      format: "png",
      kind: "image"
    });
    const snd = await baseStore.put({
      bytes: new Uint8Array([4, 5, 6]),
      sourceName: "horn.mp3",
      format: "mp3",
      kind: "audio",
      durationMs: 1200
    });

    const invalidId = "lib_badrow99";
    let showInvalid = true;
    const store = {
      ...baseStore,
      async list() {
        const rows = await baseStore.list();
        if (!showInvalid) return rows;
        return [
          ...rows,
          {
            id: invalidId,
            kind: "image" as const,
            format: "bin",
            sourceName: "corrupt.dat",
            byteLength: 0,
            contentHash: "",
            createdAt: "2026-01-01T00:00:00.000Z",
            lastUsedAt: "2026-01-01T00:00:00.000Z",
            missing: true,
            invalid: true
          }
        ];
      },
      async delete(id: string) {
        if (id === invalidId) {
          showInvalid = false;
          return;
        }
        return baseStore.delete(id);
      }
    };

    render(
      <StikSoundMinimalApp
        engine={createTestEngine()}
        shell={{ saveArtifact: vi.fn(), library: store }}
        initialLocale="es"
      />
    );

    fireEvent.click(screen.getByTestId("open-library-btn"));
    await waitFor(() => expect(screen.getByTestId("library-view")).toBeTruthy());
    await waitFor(() => expect(screen.getAllByTestId("library-item")).toHaveLength(2));

    // Clicking an invalid entry shows localized invalid-entry error and keeps library open
    const invalidBtn = screen
      .getAllByTestId("library-item")
      .find((el) => el.textContent?.includes("corrupt.dat"))!
      .querySelector("button")!;
    fireEvent.click(invalidBtn);
    await waitFor(() => expect(screen.getByTestId("error-banner").textContent).toContain("inválida"));

    // Delete the invalid entry with confirmation
    fireEvent.click(screen.getByTestId(`library-delete-${invalidId}`));
    fireEvent.click(screen.getByTestId("library-delete-confirm"));
    await waitFor(() => expect(screen.getAllByTestId("library-item")).toHaveLength(1));

    // Favorite the image and filter by Favorites
    fireEvent.click(screen.getByTestId(`library-fav-${img.id}`));
    await waitFor(() => expect(screen.getByTestId(`library-fav-${img.id}`).getAttribute("aria-pressed")).toBe("true"));
    fireEvent.click(screen.getByTestId("library-filter-favorites"));
    expect(screen.getAllByTestId("library-item")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("library-filter-favorites"));

    // Create a collection, assign the image to it, rename the collection, then delete it
    fireEvent.click(screen.getByTestId("library-collection-new-btn"));
    fireEvent.change(screen.getByTestId("library-collection-name-input"), { target: { value: "Stickers" } });
    fireEvent.click(screen.getByTestId("library-collection-create-submit"));
    await waitFor(() => expect(screen.getByTestId("library-empty")).toBeTruthy());

    // Switch back to all collections to assign cat.png to Stickers
    fireEvent.change(screen.getByTestId("library-collection-select"), { target: { value: "all" } });
    await waitFor(() => expect(screen.getAllByTestId("library-item")).toHaveLength(1));
    fireEvent.click(screen.getByTestId(`library-col-${img.id}`));
    const checkbox = screen.getByTestId(`library-col-picker-${img.id}`).querySelector('input[type="checkbox"]') as HTMLInputElement;
    fireEvent.click(checkbox);
    await waitFor(() => expect(checkbox.checked).toBe(true));

    const cols = await baseStore.listCollections();
    expect(cols).toHaveLength(1);
    fireEvent.change(screen.getByTestId("library-collection-select"), { target: { value: cols[0]!.id } });
    await waitFor(() => expect(screen.getByTestId("library-view").textContent).toContain("cat.png"));

    fireEvent.click(screen.getByTestId("library-collection-rename-btn"));
    fireEvent.change(screen.getByTestId("library-collection-rename-input"), { target: { value: "FavsPack" } });
    fireEvent.click(screen.getByTestId("library-collection-rename-submit"));
    await waitFor(() => expect(screen.getByTestId("library-collection-select").textContent).toContain("FavsPack"));

    fireEvent.click(screen.getByTestId("library-collection-delete-btn"));
    fireEvent.click(screen.getByTestId("library-collection-delete-confirm"));
    await waitFor(() => expect((screen.getByTestId("library-collection-select") as HTMLSelectElement).value).toBe("all"));

    // Rename cat.png inline
    fireEvent.click(screen.getByTestId(`library-rename-${img.id}`));
    fireEvent.change(screen.getByTestId(`library-rename-input-${img.id}`), { target: { value: "cute-cat.png" } });
    fireEvent.click(screen.getByTestId(`library-rename-save-${img.id}`));
    await waitFor(() => expect(screen.getByTestId("library-view").textContent).toContain("cute-cat.png"));

    // Recent view shows both image and audio together, and search filters them
    fireEvent.click(screen.getByTestId("library-filter-recent"));
    await waitFor(() => expect(screen.getAllByTestId("library-item")).toHaveLength(2));
    expect(screen.getByTestId("library-view").textContent).toContain(snd.sourceName);
    fireEvent.change(screen.getByTestId("library-search-input"), { target: { value: "horn" } });
    expect(screen.getAllByTestId("library-item")).toHaveLength(1);
    fireEvent.change(screen.getByTestId("library-search-input"), { target: { value: "" } });

    // Toggle auto-save off, return to Create, import new sticker, verify it was NOT added
    fireEvent.click(screen.getByTestId("library-autosave-toggle"));
    await waitFor(async () => expect((await baseStore.status()).autoSave).toBe(false));
    fireEvent.click(screen.getByTestId("library-back"));

    const newPng = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "temp.png", { type: "image/png" });
    Object.defineProperty(newPng, "arrayBuffer", {
      value: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer
    });
    fireEvent.drop(screen.getByTestId("sticker-zone"), { dataTransfer: { files: [newPng] } });
    await waitFor(() => expect(screen.getByTestId("sticker-loaded-badge").textContent).toContain("temp.png"));
    expect(await baseStore.list()).toHaveLength(2);
  });
});
