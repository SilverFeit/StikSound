import { describe, expect, it } from "vitest";
import type { RenderBackgroundInput } from "@stiksound/core";
import { prepareStatusBackground, selectH264CodecCandidates } from "../src/index";

describe("packages/media-web status-renderer", () => {
  it("selects H.264 codec levels dynamically by resolution macroblocks", () => {
    const sq512 = selectH264CodecCandidates(512, 512);
    expect(sq512[0]?.codec).toBe("avc1.42001E"); // Level 3.0

    const hd720 = selectH264CodecCandidates(720, 1280);
    expect(hd720[0]?.codec).toBe("avc1.4D401F"); // Level 3.1
    expect(hd720[0]?.bitrate).toBeGreaterThanOrEqual(2_000_000);

    const fhd1080 = selectH264CodecCandidates(1080, 1920);
    expect(fhd1080[0]?.codec).toBe("avc1.4D4028"); // Level 4.0
  });

  it("rejects unsupported status background kinds explicitly", async () => {
    const badBg = { kind: "unknown", bytes: new Uint8Array([1, 2]), format: "png" } as unknown as RenderBackgroundInput;
    await expect(prepareStatusBackground(badBg, 720, 1280)).rejects.toMatchObject({
      code: "encode-failed"
    });
  });
});
