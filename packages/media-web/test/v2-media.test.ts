import { afterEach, describe, expect, it, vi } from "vitest";
import { StikSoundError } from "@stiksound/core";
import {
  cameraError,
  microphoneError,
  muxOpusPacketsToOgg,
  openCameraStream,
  sniffAudioContainer
} from "../src";

describe("packages/media-web 2.0 Ogg Opus muxer & capture helpers", () => {
  const originalNavigator = globalThis.navigator;

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, "navigator", {
      value: originalNavigator,
      configurable: true,
      writable: true
    });
  });

  it("muxes Opus packets into a valid RFC 7845 Ogg Opus stream with OpusHead, OpusTags, granule positions, and EOS", () => {
    const pkt1 = new Uint8Array([0xfc, 0x11, 0x22, 0x33]);
    const pkt2 = new Uint8Array(300).fill(0x5a); // exercises >255 byte segment lacing
    const ogg = muxOpusPacketsToOgg(
      [
        { data: pkt1, samples: 960 },
        { data: pkt2, samples: 960 }
      ],
      { channels: 1, inputSampleRate: 48_000, preSkip: 312, serialNumber: 0x1234_5678 }
    );

    // Sniffer recognizes container as OGG
    expect(sniffAudioContainer(ogg).format).toBe("ogg");

    // Verify "OggS", "OpusHead", and "OpusTags" magic markers
    const ascii = new TextDecoder("latin1").decode(ogg);
    expect(ascii.startsWith("OggS")).toBe(true);
    expect(ascii).toContain("OpusHead");
    expect(ascii).toContain("OpusTags");

    // First page BOS flag (0x02) & serial number
    expect(ogg[5]).toBe(0x02);
    const view = new DataView(ogg.buffer, ogg.byteOffset, ogg.byteLength);
    expect(view.getUint32(14, true)).toBe(0x1234_5678);

    // Last OggS page carries EOS bit (0x04) and cumulative granule position (960 + 960 = 1920)
    let lastPageOffset = 0;
    for (let i = 0; i <= ogg.length - 4; i++) {
      if (ogg[i] === 0x4f && ogg[i + 1] === 0x67 && ogg[i + 2] === 0x67 && ogg[i + 3] === 0x53) {
        lastPageOffset = i;
      }
    }
    expect(lastPageOffset).toBeGreaterThan(0);
    expect(ogg[lastPageOffset + 5]! & 0x04).toBe(0x04);
    expect(view.getBigInt64(lastPageOffset + 6, true)).toBe(1920n);
  });

  it("sets EOS cleanly on OpusTags page when muxing zero audio packets", () => {
    const emptyOgg = muxOpusPacketsToOgg([]);
    expect(sniffAudioContainer(emptyOgg).format).toBe("ogg");
    let secondPage = -1;
    for (let i = 1; i <= emptyOgg.length - 4; i++) {
      if (
        emptyOgg[i] === 0x4f &&
        emptyOgg[i + 1] === 0x67 &&
        emptyOgg[i + 2] === 0x67 &&
        emptyOgg[i + 3] === 0x53
      ) {
        secondPage = i;
        break;
      }
    }
    expect(secondPage).toBeGreaterThan(0);
    expect(emptyOgg[secondPage + 5]! & 0x04).toBe(0x04);
  });

  it("maps camera and microphone permission/device errors to typed StikSoundError codes", () => {
    expect(cameraError({ name: "NotAllowedError" }).code).toBe("camera-denied");
    expect(cameraError({ name: "SecurityError" }).code).toBe("camera-denied");
    expect(cameraError({ name: "NotFoundError" }).code).toBe("camera-unavailable");

    const existing = new StikSoundError("file-too-large", "too big");
    expect(cameraError(existing)).toBe(existing);
    expect(microphoneError(existing)).toBe(existing);

    expect(microphoneError({ name: "PermissionDeniedError" }).code).toBe("microphone-denied");
    expect(microphoneError({ name: "AbortError" }).code).toBe("microphone-unavailable");
  });

  it("falls back to video-only camera stream when microphone device is missing", async () => {
    const fakeStream = { getTracks: () => [] } as unknown as MediaStream;
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce({ name: "NotFoundError" })
      .mockResolvedValueOnce(fakeStream);

    Object.defineProperty(globalThis, "navigator", {
      value: { mediaDevices: { getUserMedia } },
      configurable: true
    });

    const stream = await openCameraStream({ facingMode: "user", includeAudio: true });
    expect(stream).toBe(fakeStream);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(getUserMedia.mock.calls[1]![0]).toMatchObject({ audio: false });
  });

  it("throws camera-unavailable when mediaDevices is absent", async () => {
    Object.defineProperty(globalThis, "navigator", {
      value: {},
      configurable: true
    });
    await expect(openCameraStream({ facingMode: "environment", includeAudio: false })).rejects.toMatchObject({
      code: "camera-unavailable"
    });
  });
});
