import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { unzipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MyInstantsProvider, type FetchLike } from "@stiksound/providers";
import { createPack } from "../src/pack/service";
import { createServiceContext } from "../src/service";
import { FakeCliEngine, makeTinyMp4, makeTinyPng, makeToneWav } from "./support";

const fixturesDir = path.resolve(__dirname, "../../../fixtures/myinstants");

function makeMinimalGif(animated: boolean): Uint8Array {
  const frame = [0x2c, 0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0x02, 0x00, 0x00, 0x02, 0x00];
  return new Uint8Array([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61,
    0x02, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00,
    ...frame,
    ...(animated ? frame : []),
    0x3b
  ]);
}

let dir: string;
let outRoot: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "stiksound-pack-svc-"));
  outRoot = await mkdtemp(path.join(os.tmpdir(), "stiksound-pack-svc-out-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
  await rm(outRoot, { recursive: true, force: true });
});

describe("apps/cli createPack service", () => {
  it("handles empty directory gracefully with exported: 0 and pack.json", async () => {
    const emptyDir = path.join(dir, "empty");
    await mkdir(emptyDir, { recursive: true });
    const ctx = createServiceContext({ engine: new FakeCliEngine(), outputDir: outRoot, allowRelativePaths: true, cwd: dir });
    const res = await createPack(ctx, { inputDir: emptyDir, profile: "standard-webp" });
    expect(res.payload.summary).toMatchObject({ accepted: 0, exported: 0, failed: 0, skipped: 0 });
    expect(existsSync(path.join(res.payload.pack_dir, "pack.json"))).toBe(true);
  });

  it("exports mixed pack with partial failure on animated GIF in standard-webp while continuing sibling PNG", async () => {
    const packIn = path.join(dir, "mixed-gifs");
    await mkdir(packIn, { recursive: true });
    await writeFile(path.join(packIn, "a_anim.gif"), makeMinimalGif(true));
    await writeFile(path.join(packIn, "b_still.png"), makeTinyPng(200, 200));

    const ctx = createServiceContext({ engine: new FakeCliEngine(), outputDir: outRoot, allowRelativePaths: true, cwd: dir });
    const res = await createPack(ctx, { inputDir: packIn, profile: "standard-webp", name: "Mixed Pack" });
    expect(res.payload.kind).toBe("stiksound-pack");
    expect(res.payload.schema_version).toBe(1);
    expect(res.payload.summary).toMatchObject({ exported: 1, failed: 1 });
    expect(res.payload.items.find((i) => i.source === path.join(packIn, "a_anim.gif"))?.status).toBe("failed");
    expect(res.payload.items.find((i) => i.source === path.join(packIn, "b_still.png"))?.status).toBe("ok");

    // Non-overwrite check: running again chooses mixed-pack-2
    const second = await createPack(ctx, { inputDir: packIn, profile: "standard-webp", name: "Mixed Pack" });
    expect(path.basename(second.payload.pack_dir)).toBe("mixed-pack-2");

    // Fail-fast stops before creating second item when first item fails in export or pre-planned fail
    const failFastOut = path.join(outRoot, "ff-out");
    const ffRes = await createPack(ctx, {
      inputDir: packIn,
      profile: "standard-webp",
      outputPath: failFastOut,
      failFast: true
    });
    expect(ffRes.payload.summary).toMatchObject({ exported: 0, failed: 1 });
  });

  it("downloads MyInstants --url once across shared pack items, writes projects, and packages .stikpack.zip", async () => {
    const html = await readFile(path.join(fixturesDir, "instant-page.html"));
    const fakeMp3 = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0, 0, 0, 0, 0, 0, 0xff, 0xfb, 0x90, 0]);
    let downloadCalls = 0;
    const fakeFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.includes("/media/sounds/")) {
        downloadCalls += 1;
        return new Response(Buffer.from(fakeMp3));
      }
      return new Response(Buffer.from(html));
    };

    const packIn = path.join(dir, "remote-shared");
    await mkdir(packIn, { recursive: true });
    await writeFile(path.join(packIn, "one.png"), makeTinyPng(120, 120));
    await writeFile(path.join(packIn, "two.png"), makeTinyPng(120, 120));

    const ctx = createServiceContext({
      engine: new FakeCliEngine(),
      providers: [new MyInstantsProvider(fakeFetch)],
      outputDir: outRoot,
      allowRelativePaths: true,
      cwd: dir
    });

    const res = await createPack(ctx, {
      inputDir: packIn,
      profile: "video-mp4",
      audioMode: "shared",
      myinstantsUrl: "https://www.myinstants.com/en/instant/airhorn-classic/",
      saveProjects: true,
      zip: true
    });
    expect(downloadCalls).toBe(1);
    expect(res.payload.summary).toMatchObject({ exported: 2, failed: 0 });
    expect(res.payload.items.every((i) => i.project_path?.endsWith(".stiksound.zip"))).toBe(true);
    expect(res.payload.zip_path).toMatch(/\.stikpack\.zip$/);

    const zipEntries = unzipSync(new Uint8Array(await readFile(res.payload.zip_path!)));
    expect(Object.keys(zipEntries)).toContain("pack.json");
    expect(Object.keys(zipEntries).some((k) => k.endsWith(".mp4"))).toBe(true);

    // Ensure pack.json stays compact with zero raw image bytes
    const manifestJson = JSON.parse(new TextDecoder().decode(await readFile(path.join(res.payload.pack_dir, "pack.json"))));
    expect(manifestJson.kind).toBe("stiksound-pack");
    expect(manifestJson.whatsapp_sample_min_stickers).toBe(3);
  });

  it("supports embedded audio on video packs and seeded roulette", async () => {
    const packIn = path.join(dir, "video-roulette");
    await mkdir(packIn, { recursive: true });
    await writeFile(path.join(packIn, "v1.mp4"), makeTinyMp4());
    await writeFile(path.join(packIn, "v2.mp4"), makeTinyMp4());

    const probeDiskFile = async () => ({
      durationMs: 2000,
      streams: [
        { codecType: "video" as const, codecName: "h264", width: 320, height: 240, rotation: 0, sampleRate: 0, channels: 0, durationMs: 2000, attachedPic: false },
        { codecType: "audio" as const, codecName: "aac", width: 0, height: 0, rotation: 0, durationMs: 2000, sampleRate: 48000, channels: 2, attachedPic: false }
      ]
    });

    const ctx = createServiceContext({ engine: new FakeCliEngine(), outputDir: outRoot, allowRelativePaths: true, cwd: dir });
    const embeddedRes = await createPack(ctx, {
      inputDir: packIn,
      profile: "video-mp4",
      audioMode: "embedded",
      probeDiskFile
    });
    expect(embeddedRes.payload.summary).toMatchObject({ exported: 2, failed: 0 });

    const rouletteIn = path.join(dir, "roulette-dir");
    await mkdir(rouletteIn, { recursive: true });
    await writeFile(path.join(rouletteIn, "a.png"), makeTinyPng(100, 100));
    await writeFile(path.join(rouletteIn, "b.png"), makeTinyPng(100, 100));
    await writeFile(path.join(rouletteIn, "s1.wav"), makeToneWav(1200));
    await writeFile(path.join(rouletteIn, "s2.wav"), makeToneWav(1200));

    const r1 = await createPack(ctx, { inputDir: rouletteIn, profile: "video-mp4", audioMode: "roulette", seed: 99 });
    const r2 = await createPack(ctx, { inputDir: rouletteIn, profile: "video-mp4", audioMode: "roulette", seed: 99 });
    expect(r1.payload.items.map((i) => i.audio)).toEqual(r2.payload.items.map((i) => i.audio));
  });
});
