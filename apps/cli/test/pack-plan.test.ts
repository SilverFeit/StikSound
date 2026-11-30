import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { planPack } from "../src/pack/plan";
import { createServiceContext } from "../src/service";
import { FakeCliEngine, makeTinyMp4, makeTinyPng, makeToneWav } from "./support";

function makeMinimalGif(animated: boolean): Uint8Array {
  const frame = [0x2c, 0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0x02, 0x00, 0x00, 0x02, 0x00];
  return new Uint8Array([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // GIF89a
    0x02, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00, // 2x2, no GCT
    ...frame,
    ...(animated ? frame : []),
    0x3b
  ]);
}

let dir: string;
let outRoot: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "stiksound-pack-plan-"));
  outRoot = await mkdtemp(path.join(os.tmpdir(), "stiksound-pack-out-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
  await rm(outRoot, { recursive: true, force: true });
});

function ctx(allowRelativePaths = true) {
  return createServiceContext({
    engine: new FakeCliEngine(),
    outputDir: outRoot,
    allowRelativePaths,
    cwd: dir
  });
}

describe("apps/cli planPack & pairing logic", () => {
  it("matches stems across NFC/NFD and case, and resolves 1+1 different stems in auto mode", async () => {
    const nfcDir = path.join(dir, "unicode");
    await mkdir(nfcDir, { recursive: true });
    await writeFile(path.join(nfcDir, "Cafe\u0301.png"), makeTinyPng(100, 100));
    await writeFile(path.join(nfcDir, "CAF\u00c9.wav"), makeToneWav(1500));

    const matchPlan = await planPack(ctx(), {
      inputDir: nfcDir,
      profile: "video-mp4",
      audioMode: "auto"
    });
    expect(matchPlan.payload.audio_mode_resolved).toBe("match");
    expect(matchPlan.payload.summary).toMatchObject({ accepted: 1, to_export: 1, failed: 0 });
    expect(matchPlan.payload.items[0]).toMatchObject({ action: "export", audio_mode: "match" });

    // 1 visual + 1 differently-named sound -> resolved as shared
    const onePlusOneDir = path.join(dir, "one-plus-one");
    await mkdir(onePlusOneDir, { recursive: true });
    await writeFile(path.join(onePlusOneDir, "cat.png"), makeTinyPng(100, 100));
    await writeFile(path.join(onePlusOneDir, "boom.wav"), makeToneWav(1500));

    const sharedPlan = await planPack(ctx(), {
      inputDir: onePlusOneDir,
      profile: "video-mp4",
      audioMode: "auto"
    });
    expect(sharedPlan.payload.audio_mode_resolved).toBe("shared");
    expect(sharedPlan.payload.items[0]).toMatchObject({
      action: "export",
      audio_mode: "shared",
      audio: path.join(onePlusOneDir, "boom.wav")
    });
  });

  it("shares a loose unmatched audio across visuals, keeps named audio private, and flags ambiguous stems", async () => {
    const sharedDir = path.join(dir, "loose-shared");
    await mkdir(sharedDir, { recursive: true });
    await writeFile(path.join(sharedDir, "beta.png"), makeTinyPng(100, 100));
    await writeFile(path.join(sharedDir, "gamma.png"), makeTinyPng(100, 100));
    await writeFile(path.join(sharedDir, "shared_theme.wav"), makeToneWav(1500));

    const sharedPlan = await planPack(ctx(), { inputDir: sharedDir, profile: "video-mp4", audioMode: "auto" });
    expect(sharedPlan.payload.audio_mode_resolved).toBe("shared");
    const sharedByName = new Map(sharedPlan.payload.items.map((item) => [item.relativePath, item]));
    expect(sharedByName.get("beta.png")?.audio).toBe(path.join(sharedDir, "shared_theme.wav"));
    expect(sharedByName.get("gamma.png")?.audio).toBe(path.join(sharedDir, "shared_theme.wav"));

    // Named audio matching one visual stays in `match` mode and is NOT shared onto other visuals
    const namedDir = path.join(dir, "named-private");
    await mkdir(namedDir, { recursive: true });
    await writeFile(path.join(namedDir, "alpha.png"), makeTinyPng(100, 100));
    await writeFile(path.join(namedDir, "alpha.wav"), makeToneWav(1500));
    await writeFile(path.join(namedDir, "beta.png"), makeTinyPng(100, 100));

    const namedPlan = await planPack(ctx(), { inputDir: namedDir, profile: "video-mp4", audioMode: "auto" });
    expect(namedPlan.payload.audio_mode_resolved).toBe("match");
    const namedByName = new Map(namedPlan.payload.items.map((item) => [item.relativePath, item]));
    expect(namedByName.get("alpha.png")?.audio).toBe(path.join(namedDir, "alpha.wav"));
    expect(namedByName.get("beta.png")).toMatchObject({ action: "fail", code: "missing-audio", audio: null });

    // Ambiguous stems fail in match mode
    const ambDir = path.join(dir, "amb");
    await mkdir(ambDir, { recursive: true });
    await writeFile(path.join(ambDir, "dup.png"), makeTinyPng(100, 100));
    await writeFile(path.join(ambDir, "dup.wav"), makeToneWav(1200));
    await writeFile(path.join(ambDir, "dup.mp3"), new Uint8Array([0x49, 0x44, 0x33, 0x03, 0, 0, 0, 0, 0, 0, 0xff, 0xfb, 0x90, 0]));

    const ambPlan = await planPack(ctx(), { inputDir: ambDir, profile: "video-mp4", audioMode: "match" });
    const visualItem = ambPlan.payload.items.find((i) => i.relativePath === "dup.png");
    expect(visualItem).toMatchObject({ action: "fail", code: "ambiguous-audio" });
  });

  it("scopes recursive auto pairing per directory and respects max-depth and limit", async () => {
    const recDir = path.join(dir, "rec");
    await mkdir(path.join(recDir, "sub1"), { recursive: true });
    await mkdir(path.join(recDir, "sub2"), { recursive: true });
    await mkdir(path.join(recDir, "d1", "d2"), { recursive: true });

    await writeFile(path.join(recDir, "sub1", "cat.png"), makeTinyPng(100, 100));
    await writeFile(path.join(recDir, "sub1", "cat.wav"), makeToneWav(1200));
    await writeFile(path.join(recDir, "sub2", "cat.png"), makeTinyPng(100, 100));
    await writeFile(path.join(recDir, "sub2", "dog.png"), makeTinyPng(100, 100));
    await writeFile(path.join(recDir, "d1", "d2", "deep.png"), makeTinyPng(100, 100));

    const plan = await planPack(ctx(), {
      inputDir: recDir,
      profile: "standard-webp",
      recursive: true,
      maxDepth: 1,
      limit: 2
    });
    expect(plan.payload.summary.truncated_depth).toBe(1);
    expect(plan.payload.summary.to_export).toBe(2);
    expect(plan.payload.summary.truncated).toBe(1);
  });

  it("runs deterministic seeded roulette and ignores decoy files when assigning pool index", async () => {
    const rDir = path.join(dir, "roulette");
    await mkdir(rDir, { recursive: true });
    await writeFile(path.join(rDir, "a.png"), makeTinyPng(100, 100));
    await writeFile(path.join(rDir, "b.png"), makeTinyPng(100, 100));
    await writeFile(path.join(rDir, "decoy.txt"), "not a sound or visual");
    await writeFile(path.join(rDir, "s1.wav"), makeToneWav(1200));
    await writeFile(path.join(rDir, "s2.wav"), makeToneWav(1300));
    await writeFile(path.join(rDir, "s3.wav"), makeToneWav(1400));

    const run1 = await planPack(ctx(), {
      inputDir: rDir,
      profile: "video-mp4",
      audioMode: "roulette",
      seed: 42
    });
    const run2 = await planPack(ctx(), {
      inputDir: rDir,
      profile: "video-mp4",
      audioMode: "roulette",
      seed: 42
    });
    const pairs1 = run1.payload.items.filter((i) => i.action === "export").map((i) => i.audio);
    const pairs2 = run2.payload.items.filter((i) => i.action === "export").map((i) => i.audio);
    expect(pairs1).toEqual(pairs2);
    expect(pairs1.every((p) => p !== null && !p.endsWith("decoy.txt"))).toBe(true);
  });

  it("rejects output inside input directory and warns on animated GIF with standard-webp", async () => {
    const gDir = path.join(dir, "gifs");
    await mkdir(gDir, { recursive: true });
    await writeFile(path.join(gDir, "anim.gif"), makeMinimalGif(true));
    await writeFile(path.join(gDir, "still.png"), makeTinyPng(100, 100));

    await expect(
      planPack(ctx(), { inputDir: gDir, outputPath: path.join(gDir, "nested-out"), profile: "standard-webp" })
    ).rejects.toThrowError(/cannot be inside/);

    const plan = await planPack(ctx(), { inputDir: gDir, profile: "standard-webp" });
    expect(plan.payload.warnings.some((w) => w.includes("standard-webp"))).toBe(true);
    const gifItem = plan.payload.items.find((i) => i.relativePath === "anim.gif");
    expect(gifItem).toMatchObject({ action: "fail", code: "animated-webp-unsupported" });
  });

  it("plans embedded audio on MP4 videos only when audio stream exists", async () => {
    const vDir = path.join(dir, "videos");
    await mkdir(vDir, { recursive: true });
    await writeFile(path.join(vDir, "with_sound.mp4"), makeTinyMp4());
    await writeFile(path.join(vDir, "silent.mp4"), makeTinyMp4());

    const probeDiskFile = async (filePath: string) => {
      const name = path.basename(filePath);
      return {
        durationMs: 2000,
        streams:
          name === "with_sound.mp4"
            ? [
                { codecType: "video" as const, codecName: "h264", width: 320, height: 240, rotation: 0, sampleRate: 0, channels: 0, durationMs: 2000, attachedPic: false },
                { codecType: "audio" as const, codecName: "aac", width: 0, height: 0, rotation: 0, durationMs: 2000, sampleRate: 48000, channels: 2, attachedPic: false }
              ]
            : [{ codecType: "video" as const, codecName: "h264", width: 320, height: 240, rotation: 0, sampleRate: 0, channels: 0, durationMs: 2000, attachedPic: false }]
      };
    };

    const plan = await planPack(ctx(), {
      inputDir: vDir,
      profile: "video-mp4",
      audioMode: "embedded",
      probeDiskFile
    });
    const byName = new Map(plan.payload.items.map((i) => [i.relativePath, i]));
    expect(byName.get("with_sound.mp4")).toMatchObject({ action: "export", audio_mode: "embedded", audio_type: "embedded" });
    expect(byName.get("silent.mp4")).toMatchObject({ action: "fail", code: "needs-audio" });
  });
});
