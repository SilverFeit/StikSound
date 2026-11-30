import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ProbedFile } from "../src/engine/probe";
import { classifyPackCandidates, normalizeStem } from "../src/pack/classify";
import { discoverPackCandidates } from "../src/pack/discover";
import { makeTinyMp4, makeTinyPng } from "./support";

function makeId3Mp3(size = 32): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xff, 0xfb, 0x90, 0x00], 0);
  return bytes;
}

function makeM4aFtyp(): Uint8Array {
  const bytes = new Uint8Array(24);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 20, false);
  // "ftypM4A "
  bytes.set([0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20, 0x00, 0x00, 0x00, 0x00, 0x4d, 0x34, 0x41, 0x20], 4);
  return bytes;
}

function makeWebmHeader(): Uint8Array {
  return new Uint8Array([
    0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81,
    0x01, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d
  ]);
}

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "stiksound-pack-classify-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("apps/cli pack discovery & 3-stage classifier funnel", () => {
  it("normalizes stems with NFC and ASCII lowercase", () => {
    const nfd = "Cafe\u0301.PNG";
    const nfc = "caf\u00e9.webp";
    expect(normalizeStem(nfd)).toBe(normalizeStem(nfc));
    expect(normalizeStem("My.Sticker.png")).toBe("my.sticker");
  });

  it("handles all 10 classification funnel scenarios without invoking ffprobe for clear images/audio", async () => {
    const ffprobeCalls: string[] = [];
    const probeDiskFile = async (filePath: string): Promise<ProbedFile> => {
      const name = path.basename(filePath);
      ffprobeCalls.push(name);
      if (name === "video_and_audio.mp4") {
        return {
          durationMs: 2500,
          streams: [
            { codecType: "video", codecName: "h264", width: 512, height: 512, rotation: 0, sampleRate: 0, channels: 0, durationMs: 2500, attachedPic: false },
            { codecType: "audio", codecName: "aac", width: 0, height: 0, rotation: 0, durationMs: 2500, sampleRate: 48000, channels: 2, attachedPic: false }
          ]
        };
      }
      if (name === "audio_only.mp4" || name === "audio_only.webm") {
        return {
          durationMs: 3000,
          streams: [
            { codecType: "audio", codecName: name.endsWith(".webm") ? "opus" : "aac", width: 0, height: 0, rotation: 0, durationMs: 3000, sampleRate: 48000, channels: 2, attachedPic: false }
          ]
        };
      }
      return { durationMs: 0, streams: [] };
    };

    // 1. Fake .mp3 containing PNG bytes -> visual image
    await writeFile(path.join(dir, "fake_png.mp3"), makeTinyPng(120, 120, true));
    // 2. Fake .png containing ID3 MP3 bytes -> audio
    await writeFile(path.join(dir, "fake_mp3.png"), makeId3Mp3());
    // 3. Real MP4 video+audio -> video with hasAudioTrack: true (ffprobe)
    await writeFile(path.join(dir, "video_and_audio.mp4"), makeTinyMp4());
    // 4. M4A brand -> audio by header WITHOUT invoking ffprobe
    await writeFile(path.join(dir, "m4a_track.mp4"), makeM4aFtyp());
    // 5. MP4 container with audio stream only -> audio (ffprobe)
    await writeFile(path.join(dir, "audio_only.mp4"), makeTinyMp4());
    // 6. WebM container with audio stream only -> audio (ffprobe)
    await writeFile(path.join(dir, "audio_only.webm"), makeWebmHeader());
    // 7. MP3 with ID3 tag + cover art bytes inside -> audio without ffprobe
    const mp3WithArt = new Uint8Array(64);
    mp3WithArt.set(makeId3Mp3(32), 0);
    mp3WithArt.set([0x89, 0x50, 0x4e, 0x47], 32); // PNG bytes after ID3 header
    await writeFile(path.join(dir, "cover_song.mp3"), mp3WithArt);
    // 9. Random bytes containing bare 0xFF 0xFB on .png -> ignored (guard against bare MP3 sync false positive)
    const bareSyncNoise = new Uint8Array([0xff, 0xfb, 0x90, 0x00, 0x12, 0x34, 0x56, 0x78]);
    await writeFile(path.join(dir, "noise.png"), bareSyncNoise);
    // 10. Unsupported extension (.heic) -> ignored at stage 1
    await writeFile(path.join(dir, "photo.heic"), new Uint8Array([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70]));
    // Hidden file skipped completely during discovery
    await writeFile(path.join(dir, ".hidden.png"), makeTinyPng(64, 64, false));

    // 8. 30 static PNGs -> 0 ffprobe calls for any of them
    for (let i = 0; i < 30; i++) {
      await writeFile(path.join(dir, `png_${String(i).padStart(2, "0")}.png`), makeTinyPng(64, 64, true));
    }

    const discovered = await discoverPackCandidates(dir);
    expect(discovered.candidates.some((c) => c.name === ".hidden.png")).toBe(false);

    const classified = await classifyPackCandidates(discovered.candidates, { probeDiskFile });
    const byName = new Map(classified.map((item) => [item.name, item]));

    // Only the 3 ambiguous video-container files should trigger ffprobe
    expect(ffprobeCalls.sort()).toEqual(["audio_only.mp4", "audio_only.webm", "video_and_audio.mp4"]);

    expect(byName.get("fake_png.mp3")).toMatchObject({ role: "visual", kind: "image", format: "png", classifiedBy: "header" });
    expect(byName.get("fake_mp3.png")).toMatchObject({ role: "audio", kind: "audio", format: "mp3", classifiedBy: "header" });
    expect(byName.get("video_and_audio.mp4")).toMatchObject({
      role: "visual",
      kind: "video",
      format: "mp4",
      hasAudioTrack: true,
      classifiedBy: "ffprobe"
    });
    expect(byName.get("m4a_track.mp4")).toMatchObject({ role: "audio", kind: "audio", format: "m4a", classifiedBy: "header" });
    expect(byName.get("audio_only.mp4")).toMatchObject({ role: "audio", kind: "audio", format: "m4a", classifiedBy: "ffprobe" });
    expect(byName.get("audio_only.webm")).toMatchObject({ role: "audio", kind: "audio", format: "ogg", classifiedBy: "ffprobe" });
    expect(byName.get("cover_song.mp3")).toMatchObject({ role: "audio", kind: "audio", format: "mp3", classifiedBy: "header" });
    expect(byName.get("noise.png")).toMatchObject({ role: "ignored", skipCode: "unsupported" });
    expect(byName.get("photo.heic")).toMatchObject({ role: "ignored", skipCode: "ignored-extension", classifiedBy: "extension" });
    expect(byName.get("png_00.png")).toMatchObject({ role: "visual", kind: "image", format: "png", classifiedBy: "header" });
  });
});
