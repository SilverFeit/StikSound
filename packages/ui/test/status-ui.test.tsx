// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ProjectController, createProject, type MediaEngine, type VideoRenderRequest } from "@stiksound/core";
import { StikSoundMinimalApp } from "../src/index";

afterEach(() => {
  cleanup();
});

function createStatusTestEngine(capture: { lastVideoRequest?: VideoRenderRequest } = {}): MediaEngine {
  return {
    async probeImage(bytes) {
      const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
      return {
        format: isJpeg ? "jpeg" : "png",
        width: isJpeg ? 1080 : 512,
        height: isJpeg ? 1920 : 512,
        has_alpha: !isJpeg,
        animated: false,
        frame_count: 1,
        duration_ms: 0
      };
    },
    async renderSticker() {
      return { width: 512, height: 512, data: new Uint8Array(512 * 512 * 4) };
    },
    async encodeWebp() {
      return new Uint8Array([0x52, 0x49, 0x46, 0x46]);
    },
    async probeAudio() {
      return { format: "mp3", duration_ms: 2500, sample_rate: 44100, channels: 2 };
    },
    async waveform() {
      return {
        buckets: 1024,
        mins: new Float32Array(1024).fill(-0.3),
        maxs: new Float32Array(1024).fill(0.3)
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
      capture.lastVideoRequest = req;
      return {
        bytes: new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]),
        mimeType: req.container === "webm-alpha" ? "video/webm" : "video/mp4",
        extension: req.container === "webm-alpha" ? "webm" : "mp4",
        durationMs: Math.max(req.endMs - req.startMs, req.minDurationMs ?? 0),
        hasAlpha: req.container === "webm-alpha"
      };
    },
    async zip(entries) {
      return new TextEncoder().encode(
        JSON.stringify(entries.map((e) => ({ path: e.path, b64: Buffer.from(e.bytes).toString("base64") })))
      );
    },
    async unzip(bytes) {
      const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Array<{ path: string; b64: string }>;
      return parsed.map((e) => ({
        path: e.path,
        bytes: new Uint8Array(Buffer.from(e.b64, "base64"))
      }));
    }
  };
}

function makeFile(bytes: Uint8Array, name: string, type: string): File {
  const file = new File([bytes.slice().buffer], name, { type });
  Object.defineProperty(file, "arrayBuffer", {
    value: async () => bytes.slice().buffer
  });
  return file;
}

describe("StikSound Status Mode UI", () => {
  it("switches to Status mode (5s default), imports photo + sticker + audio, adjusts scale, and shares/downloads 9:16 MP4", async () => {
    const capture: { lastVideoRequest?: VideoRenderRequest } = {};
    const saveArtifact = vi.fn().mockResolvedValue(undefined);
    const shareArtifact = vi.fn().mockResolvedValue("shared" as const);

    const { container } = render(
      <StikSoundMinimalApp
        engine={createStatusTestEngine(capture)}
        shell={{ saveArtifact, shareArtifact }}
        initialLocale="en"
      />
    );

    // Switch to Status mode -> defaults max duration preset to 5s
    fireEvent.click(screen.getByTestId("mode-status-btn"));
    expect(screen.getByTestId("status-composer-stage")).toBeTruthy();
    expect(screen.getByTestId("max-duration-5s").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("status-resolution-pill").textContent).toContain("9:16 · 720×1280 · 5s");

    const exportBtn = screen.getByTestId("export-ok-btn") as HTMLButtonElement;
    expect(exportBtn.disabled).toBe(true);

    // Upload background photo
    const bgInput = screen.getByTestId("status-bg-file-input") as HTMLInputElement;
    const photoFile = makeFile(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "bg.jpg", "image/jpeg");
    fireEvent.change(bgInput, { target: { files: [photoFile] } });
    await waitFor(() => expect(screen.getByTestId("status-bg-loaded-badge")).toBeTruthy());

    // Upload sticker overlay
    const stickerInput = container.querySelector('input[accept*="image/png"]') as HTMLInputElement;
    const stickerFile = makeFile(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), "cat.png", "image/png");
    fireEvent.change(stickerInput, { target: { files: [stickerFile] } });
    await waitFor(() => expect(screen.getByTestId("status-sticker-overlay")).toBeTruthy());

    // Upload audio
    const audioInput = container.querySelector('input[accept*="audio/"]') as HTMLInputElement;
    const audioFile = makeFile(new Uint8Array([0x49, 0x44, 0x33, 0x03]), "boom.mp3", "audio/mpeg");
    fireEvent.change(audioInput, { target: { files: [audioFile] } });
    await waitFor(() => expect(exportBtn.disabled).toBe(false));

    // Adjust scale slider & verify reset returns to default
    const scaleSlider = screen.getByTestId("status-scale-slider") as HTMLInputElement;
    fireEvent.change(scaleSlider, { target: { value: "0.75" } });
    expect(scaleSlider.value).toBe("0.75");

    // Share / export via primary arrow button (➔) -> exports whatsapp-status-mp4 and calls shareArtifact
    fireEvent.click(exportBtn);
    await waitFor(() => expect(shareArtifact).toHaveBeenCalledTimes(1));
    const sharedArtifact = shareArtifact.mock.calls[0]![0];
    expect(sharedArtifact.profile).toBe("whatsapp-status-mp4");
    expect(sharedArtifact.fileName).toContain("-status-5s.mp4");
    expect(capture.lastVideoRequest?.status?.width).toBe(720);
    expect(capture.lastVideoRequest?.status?.height).toBe(1280);
    expect(capture.lastVideoRequest?.status?.placement.scale).toBe(0.75);

    // Reset placement returns scale to 0.55 and download menu exports whatsapp-status-mp4
    fireEvent.click(screen.getByTestId("back-to-edit-btn"));
    fireEvent.click(screen.getByTestId("status-reset-placement-btn"));
    expect((screen.getByTestId("status-scale-slider") as HTMLInputElement).value).toBe("0.55");

    fireEvent.click(screen.getByTestId("download-btn"));
    fireEvent.click(screen.getByTestId("download-fmt-whatsapp-status-mp4"));
    await waitFor(() => expect(saveArtifact).toHaveBeenCalledTimes(1));
    expect(saveArtifact.mock.calls[0]![0].profile).toBe("whatsapp-status-mp4");
    expect(screen.getByTestId("status-banner").textContent).toContain("9:16");
  });

  it("restores Status mode when opening a saved .stiksound.zip containing status", async () => {
    const engine = createStatusTestEngine();
    const controller = new ProjectController(engine);
    let state = createProject("Saved Status", "whatsapp-status-mp4");
    state = await controller.importSticker(state, new Uint8Array([0x89, 0x50, 0x4e, 0x47]), "s.png");
    state = await controller.importAudioFile(state, new Uint8Array([0x49, 0x44, 0x33, 0x03]), "a.mp3");
    state = await controller.importStatusBackgroundPhoto(state, new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "bg.jpg");
    const zipBytes = await controller.saveProject(state);

    render(
      <StikSoundMinimalApp
        engine={engine}
        shell={{
          saveArtifact: vi.fn().mockResolvedValue(undefined),
          openProjectZip: async () => zipBytes
        }}
        initialLocale="en"
      />
    );

    fireEvent.click(screen.getByTestId("overflow-menu-btn"));
    fireEvent.click(screen.getByText("Open .stiksound.zip"));
    await waitFor(() => expect(screen.getByTestId("status-composer-stage")).toBeTruthy());
    expect(screen.getByTestId("status-bg-loaded-badge")).toBeTruthy();
  });

  it("routes audio drops onto StatusComposerStage to audio import and image drops to background photo", async () => {
    render(
      <StikSoundMinimalApp
        engine={createStatusTestEngine()}
        shell={{ saveArtifact: vi.fn().mockResolvedValue(undefined) }}
        initialLocale="en"
      />
    );

    fireEvent.click(screen.getByTestId("mode-status-btn"));
    const canvas = screen.getByTestId("status-photo-dropzone").closest(".stik-status-canvas")!;

    const audioDrop = makeFile(new Uint8Array([0x49, 0x44, 0x33, 0x03]), "voice.mp3", "audio/mpeg");
    fireEvent.drop(canvas, { dataTransfer: { files: [audioDrop] } });
    await waitFor(() => expect(screen.getByTestId("play-preview-btn")).toBeTruthy());

    const photoDrop = makeFile(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "bg.jpg", "image/jpeg");
    fireEvent.drop(canvas, { dataTransfer: { files: [photoDrop] } });
    await waitFor(() => expect(screen.getByTestId("status-bg-loaded-badge")).toBeTruthy());
  });
});
