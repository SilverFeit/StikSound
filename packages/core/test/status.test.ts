import { describe, expect, it } from "vitest";
import {
  DEFAULT_STATUS_PLACEMENT,
  LIMITS,
  ProjectController,
  StikSoundError,
  clampStatusPlacement,
  computeContainRect,
  computeCoverCrop,
  computeStatusStickerRect,
  createProject,
  validateProjectManifest,
  type MediaEngine,
  type VideoRenderRequest,
  type ZipEntryInput
} from "../src/index";

function makeFakeEngine(capture?: { lastVideoRequest?: VideoRenderRequest }): MediaEngine {
  return {
    async probeImage(bytes) {
      if (bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x00 && bytes[3] === 0x18) {
        return {
          format: "mp4",
          width: 320,
          height: 240,
          has_alpha: false,
          animated: true,
          frame_count: 30,
          duration_ms: 2000
        };
      }
      const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
      return {
        format: isJpeg ? "jpeg" : "png",
        width: isJpeg ? 1920 : 512,
        height: isJpeg ? 1080 : 512,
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
    async probeAudio(bytes) {
      const durationMs = bytes.byteLength === 4 ? 1500 : 12_000;
      return { format: "mp3", duration_ms: durationMs, sample_rate: 44100, channels: 2 };
    },
    async waveform() {
      return { buckets: 1024, mins: new Float32Array(1024), maxs: new Float32Array(1024) };
    },
    async renderAudio(_bytes, edit) {
      const durationMs = edit.end_ms - edit.start_ms;
      return {
        sampleRate: 48000,
        channels: 1,
        samples: new Float32Array(Math.round((durationMs / 1000) * 48000)),
        durationMs
      };
    },
    async encodeOpus() {
      return new Uint8Array([0x4f, 0x67, 0x67, 0x53]);
    },
    async renderVideo(req) {
      if (capture) capture.lastVideoRequest = req;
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
      return parsed.map<ZipEntryInput>((e) => ({
        path: e.path,
        bytes: new Uint8Array(Buffer.from(e.b64, "base64"))
      }));
    }
  };
}

describe("Status layout & domain", () => {
  it("computes cover crop, contain rect, placement clamping, and even sticker rect", () => {
    // 1920x1080 landscape photo cropped into 720x1280 (9:16)
    const cover = computeCoverCrop(1920, 1080, 720, 1280, 0.5, 0.5);
    expect(cover.srcH).toBe(1080);
    expect(cover.srcW).toBe(608);
    expect(cover.srcX).toBe(Math.round((1920 - 608) * 0.5));
    expect(cover.srcY).toBe(0);

    const contain = computeContainRect(1920, 1080, 720, 1280);
    expect(contain.dstW).toBe(720);
    expect(contain.dstH).toBe(405);
    expect(contain.dstX).toBe(0);
    expect(contain.dstY).toBe(438);

    const clamped = clampStatusPlacement({ x: 2, y: -1, scale: 3, rotation_deg: 240 });
    expect(clamped).toEqual({
      x: 0.95,
      y: 0.05,
      scale: LIMITS.MAX_STATUS_STICKER_SCALE,
      rotation_deg: 180
    });

    const rect = computeStatusStickerRect(720, 1280, DEFAULT_STATUS_PLACEMENT);
    expect(rect.size % 2).toBe(0);
    expect(rect.size).toBe(396);
    expect(rect.centerX).toBe(360);
    expect(rect.centerY).toBe(640);
  });

  it("imports a background photo, persists status in .stiksound.zip, and exports 5s 9:16 MP4", async () => {
    const capture: { lastVideoRequest?: VideoRenderRequest } = {};
    const controller = new ProjectController(makeFakeEngine(capture));
    let state = createProject("Friday Mood", "whatsapp-status-mp4");

    const pngSticker = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const shortAudio = new Uint8Array([0x49, 0x44, 0x33, 0x03]); // 1500 ms
    const bgPhoto = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]); // 1920x1080 jpeg

    state = await controller.importSticker(state, pngSticker, "sticker.png");
    state = await controller.importAudioFile(state, shortAudio, "boom.mp3");

    // Exporting whatsapp-status-mp4 without background photo fails cleanly
    await expect(controller.exportProject(state, "whatsapp-status-mp4")).rejects.toMatchObject({
      code: "unsupported-image"
    });

    // Rejects video input as photo background
    await expect(
      controller.importStatusBackgroundPhoto(state, new Uint8Array([0x00, 0x00, 0x00, 0x18]), "clip.mp4")
    ).rejects.toBeInstanceOf(StikSoundError);

    state = await controller.importStatusBackgroundPhoto(state, bgPhoto, "beach.jpg");
    state = controller.updateStatusPlacement(state, { x: 0.42, y: 0.65, scale: 0.5, rotation_deg: 12 });
    state = controller.updateStatusBackgroundFit(state, { fit: "cover", crop_x: 0.25 });

    // Round-trip save/open
    const zipBytes = await controller.saveProject(state);
    const reopened = await controller.openProject(zipBytes);
    expect(reopened.manifest.status?.background.asset.source_name).toBe("beach.jpg");
    expect(reopened.manifest.status?.placement).toEqual({
      x: 0.42,
      y: 0.65,
      scale: 0.5,
      rotation_deg: 12
    });

    // Export pads short 1.5s audio cleanly to 5s photo Status delay
    const artifact = await controller.exportProject(reopened, "whatsapp-status-mp4");
    expect(artifact.profile).toBe("whatsapp-status-mp4");
    expect(artifact.fileName).toBe("friday-mood-status-5s.mp4");
    expect(artifact.mimeType).toBe("video/mp4");
    expect(artifact.durationMs).toBe(5000);
    expect(capture.lastVideoRequest?.status?.width).toBe(720);
    expect(capture.lastVideoRequest?.status?.height).toBe(1280);
    expect(capture.lastVideoRequest?.status?.background.kind).toBe("photo");
    expect(capture.lastVideoRequest?.status?.background.cropX).toBe(0.25);
  });

  it("rejects invalid status manifest blocks in validateProjectManifest", () => {
    const base = createProject("Valid", "whatsapp-status-mp4").manifest;
    expect(() =>
      validateProjectManifest({
        ...base,
        status: {
          width: 721, // odd dimension invalid
          height: 1280,
          background: {
            kind: "photo",
            asset: {
              id: "bg_1234",
              file: "assets/bg_1234.png",
              source_name: "bg.png",
              format: "png",
              width: 100,
              height: 100,
              fit: "cover"
            }
          },
          placement: { x: 0.5, y: 0.5, scale: 0.5 }
        }
      })
    ).toThrow(/Invalid status dimensions/);

    expect(() =>
      validateProjectManifest({
        ...base,
        status: {
          width: 720,
          height: 1280,
          background: { kind: "hologram" },
          placement: { x: 0.5, y: 0.5, scale: 0.5 }
        }
      })
    ).toThrow(/Unsupported status\.background\.kind/);
  });
});
