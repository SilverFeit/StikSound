import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCli } from "../src/cli";
import { NodeMediaEngine } from "../src/engine/node-media-engine";
import { probeFile } from "../src/engine/probe";
import { buildStatusBackgroundFilter, buildStatusVideoArgs } from "../src/engine/video";
import {
  FakeCliEngine,
  binaries,
  hasFfmpeg,
  makeTinyPng,
  makeToneWav,
  pngFixture,
  wavFixture
} from "./support";

describe("apps/cli Status Support", () => {
  let workDir: string;
  let outDir: string;
  let stickerPath: string;
  let bgPath: string;
  let wavPath: string;

  beforeAll(async () => {
    workDir = await mkdtemp(path.join(os.tmpdir(), "stiksound-status-cli-"));
    outDir = path.join(workDir, "out");
    stickerPath = path.join(workDir, "sticker.png");
    bgPath = path.join(workDir, "photo.png");
    wavPath = path.join(workDir, "boom.wav");

    await Promise.all([
      writeFile(stickerPath, makeTinyPng(400, 400, true)),
      writeFile(bgPath, makeTinyPng(1920, 1080, false)),
      writeFile(wavPath, makeToneWav(1500))
    ]);
  });

  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("builds FFmpeg cover filter and rotated overlay args for 9:16 Status", () => {
    const filter = buildStatusBackgroundFilter(
      {
        kind: "photo",
        bytes: new Uint8Array([1]),
        format: "png",
        width: 1920,
        height: 1080,
        fit: "cover",
        cropX: 0.5,
        cropY: 0.5
      },
      720,
      1280,
      25,
      0
    );
    expect(filter).toContain("crop=608:1080:656:0");
    expect(filter).toContain("scale=720:1280:flags=lanczos");

    const args = buildStatusVideoArgs({
      motion: "still",
      bgPath: "/tmp/bg.png",
      bgWidth: 1920,
      bgHeight: 1080,
      background: { kind: "photo", bytes: new Uint8Array([1]), format: "png", fit: "cover" },
      stickerPath: "/tmp/stk.png",
      audioPath: "/tmp/aud.wav",
      outputPath: "/tmp/out.mp4",
      sourceWidth: 400,
      sourceHeight: 400,
      cropX: 0.5,
      cropY: 0.5,
      clipOffsetMs: 0,
      durationMs: 5000,
      canvasWidth: 720,
      canvasHeight: 1280,
      placement: { x: 0.5, y: 0.5, scale: 0.55, rotation_deg: 15 },
      videoEncoder: "libx264"
    });
    const fcIndex = args.indexOf("-filter_complex");
    expect(fcIndex).toBeGreaterThan(-1);
    const fc = args[fcIndex + 1]!;
    expect(fc).toContain("scale=396:396:flags=lanczos");
    expect(fc).toContain("rotate=");
    expect(fc).toContain("overlay=x=360-overlay_w/2:y=640-overlay_h/2");
    expect(args).toContain("stillimage");
    expect(args).toContain("5.000");
  });

  it("creates a 5s 9:16 whatsapp-status-mp4 via headless CLI and preserves placement", async () => {
    const engine = new FakeCliEngine();
    const out: string[] = [];
    const err: string[] = [];

    const code = await runCli(
      [
        "create",
        stickerPath,
        "-a",
        wavPath,
        "--profile",
        "whatsapp-status-mp4",
        "--status-bg",
        bgPath,
        "--status-x",
        "0.4",
        "--status-y",
        "0.6",
        "--status-scale",
        "0.65",
        "--json"
      ],
      {
        engine,
        outputDir: outDir,
        cwd: workDir,
        io: {
          stdout: (line) => out.push(line),
          stderr: (line) => err.push(line)
        }
      }
    );

    expect(err.join("\n")).toBe("");
    expect(code).toBe(0);
    const payload = JSON.parse(out.join("\n")) as Record<string, unknown>;
    expect(payload.profile).toBe("whatsapp-status-mp4");
    expect(payload.output_px).toBe("720x1280");
    expect(payload.duration_ms).toBe(5000);
    expect(engine.lastVideoRequest?.status?.width).toBe(720);
    expect(engine.lastVideoRequest?.status?.height).toBe(1280);
    expect(engine.lastVideoRequest?.status?.placement).toEqual({
      x: 0.4,
      y: 0.6,
      scale: 0.65,
      rotation_deg: 0
    });
  });

  it("rejects whatsapp-status-mp4 when --status-bg is omitted", async () => {
    const engine = new FakeCliEngine();
    const out: string[] = [];
    const err: string[] = [];

    const code = await runCli(
      ["create", stickerPath, "-a", wavPath, "--profile", "whatsapp-status-mp4", "--json"],
      {
        engine,
        outputDir: outDir,
        cwd: workDir,
        io: {
          stdout: (line) => out.push(line),
          stderr: (line) => err.push(line)
        }
      }
    );

    expect(code).toBe(2);
    expect(err.join("\n")).toContain("status_background_path");
  });
});

describe.skipIf(!hasFfmpeg)("apps/cli Status Support real FFmpeg E2E", () => {
  let e2eDir: string;

  beforeAll(async () => {
    e2eDir = await mkdtemp(path.join(os.tmpdir(), "stiksound-status-e2e-"));
  });

  afterAll(async () => {
    await rm(e2eDir, { recursive: true, force: true });
  });

  it("renders a real 720x1280 5s H.264/AAC MP4 from a photo background + transparent sticker + 1.5s audio", async () => {
    const stickerBytes = await pngFixture(400, 400, true);
    const bgBytes = await pngFixture(1920, 1080, false);
    const audioBytes = await wavFixture(1.5);

    const realSticker = path.join(e2eDir, "sticker.png");
    const realBg = path.join(e2eDir, "photo.png");
    const realWav = path.join(e2eDir, "sound.wav");
    const outDir = path.join(e2eDir, "out");
    await Promise.all([
      writeFile(realSticker, stickerBytes),
      writeFile(realBg, bgBytes),
      writeFile(realWav, audioBytes)
    ]);

    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli(
      [
        "create",
        realSticker,
        "-a",
        realWav,
        "--profile",
        "whatsapp-status-mp4",
        "--status-bg",
        realBg,
        "--json"
      ],
      {
        engine: new NodeMediaEngine(binaries),
        outputDir: outDir,
        cwd: e2eDir,
        io: {
          stdout: (line) => out.push(line),
          stderr: (line) => err.push(line)
        }
      }
    );

    expect(err.join("\n")).toBe("");
    expect(code).toBe(0);
    const payload = JSON.parse(out.join("\n")) as { output_path: string; output_px: string; duration_ms: number };
    expect(payload.output_px).toBe("720x1280");

    const probed = await probeFile(binaries, payload.output_path);
    const videoStream = probed.streams.find((s) => s.codecType === "video");
    const audioStream = probed.streams.find((s) => s.codecType === "audio");
    expect(videoStream?.codecName).toBe("h264");
    expect(videoStream?.width).toBe(720);
    expect(videoStream?.height).toBe(1280);
    expect(audioStream?.codecName).toBe("aac");
    expect(audioStream?.sampleRate).toBe(48000);
    expect(probed.durationMs).toBeGreaterThanOrEqual(4900);
    expect(probed.durationMs).toBeLessThanOrEqual(5150);
  }, 60_000);
});
