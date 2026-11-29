import type { PcmMono48k } from "@stiksound/core";

export interface EncodedOpusPacket {
  data: Uint8Array;
  samples: number;
}

export interface OggOpusMuxOptions {
  channels?: number;
  inputSampleRate?: number;
  preSkip?: number;
  serialNumber?: number;
}

const OGG_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let bit = 0; bit < 8; bit++) {
      r = (r & 0x8000_0000) !== 0 ? ((r << 1) ^ 0x04c1_1db7) >>> 0 : (r << 1) >>> 0;
    }
    table[i] = r >>> 0;
  }
  return table;
})();

function oggCrc32(bytes: Uint8Array): number {
  let crc = 0;
  for (let i = 0; i < bytes.length; i++) {
    crc = ((crc << 8) ^ OGG_CRC_TABLE[((crc >>> 24) ^ bytes[i]!) & 0xff]!) >>> 0;
  }
  return crc >>> 0;
}

function segmentLacing(length: number): number[] {
  const laces: number[] = [];
  let remaining = length;
  while (remaining >= 255) {
    laces.push(255);
    remaining -= 255;
  }
  laces.push(remaining);
  return laces;
}

function writeOggPage(
  headerType: number,
  granulePos: bigint,
  serial: number,
  sequence: number,
  packetSegments: ReadonlyArray<{ data: Uint8Array; laces: number[] }>
): Uint8Array {
  let segmentCount = 0;
  let bodyLength = 0;
  for (const pkt of packetSegments) {
    segmentCount += pkt.laces.length;
    bodyLength += pkt.data.byteLength;
  }
  const page = new Uint8Array(27 + segmentCount + bodyLength);
  const view = new DataView(page.buffer);

  // Capture pattern "OggS"
  page[0] = 0x4f;
  page[1] = 0x67;
  page[2] = 0x67;
  page[3] = 0x53;
  page[4] = 0x00; // stream_structure_version
  page[5] = headerType & 0xff;
  view.setBigInt64(6, granulePos, true);
  view.setUint32(14, serial >>> 0, true);
  view.setUint32(18, sequence >>> 0, true);
  view.setUint32(22, 0, true); // CRC placeholder
  page[26] = segmentCount & 0xff;

  let offset = 27;
  for (const pkt of packetSegments) {
    for (const lace of pkt.laces) {
      page[offset++] = lace & 0xff;
    }
  }
  for (const pkt of packetSegments) {
    page.set(pkt.data, offset);
    offset += pkt.data.byteLength;
  }

  view.setUint32(22, oggCrc32(page), true);
  return page;
}

function buildOpusHead(channels: number, preSkip: number, inputSampleRate: number): Uint8Array {
  const head = new Uint8Array(19);
  const view = new DataView(head.buffer);
  head.set([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64], 0); // "OpusHead"
  head[8] = 1; // version
  head[9] = channels & 0xff;
  view.setUint16(10, preSkip & 0xffff, true);
  view.setUint32(12, inputSampleRate >>> 0, true);
  view.setInt16(16, 0, true); // output gain
  head[18] = 0; // channel mapping family 0 (mono / stereo)
  return head;
}

function buildOpusTags(vendor = "StikSound"): Uint8Array {
  const vendorBytes = new TextEncoder().encode(vendor);
  const tags = new Uint8Array(8 + 4 + vendorBytes.byteLength + 4);
  const view = new DataView(tags.buffer);
  tags.set([0x4f, 0x70, 0x75, 0x73, 0x54, 0x61, 0x67, 0x73], 0); // "OpusTags"
  view.setUint32(8, vendorBytes.byteLength, true);
  tags.set(vendorBytes, 12);
  view.setUint32(12 + vendorBytes.byteLength, 0, true); // zero user comments
  return tags;
}

/**
 * Muxes encoded Opus packets into an RFC 3533 / RFC 7845 Ogg Opus stream.
 */
export function muxOpusPacketsToOgg(
  packets: ReadonlyArray<EncodedOpusPacket>,
  options: OggOpusMuxOptions = {}
): Uint8Array {
  const channels = options.channels ?? 1;
  const inputSampleRate = options.inputSampleRate ?? 48_000;
  const preSkip = options.preSkip ?? 312;
  const serial = options.serialNumber ?? 0x5354_4b32; // "STK2"

  const pages: Uint8Array[] = [];
  let seq = 0;

  // BOS page: OpusHead
  const head = buildOpusHead(channels, preSkip, inputSampleRate);
  pages.push(writeOggPage(0x02, 0n, serial, seq++, [{ data: head, laces: segmentLacing(head.byteLength) }]));

  // Tags page: OpusTags (also set EOS if zero audio packets were supplied)
  const tags = buildOpusTags();
  pages.push(
    writeOggPage(
      packets.length === 0 ? 0x04 : 0x00,
      0n,
      serial,
      seq++,
      [{ data: tags, laces: segmentLacing(tags.byteLength) }]
    )
  );

  // Audio pages (stay well below 255 lacing segments per page)
  let pendingSegments: Array<{ data: Uint8Array; laces: number[] }> = [];
  let pendingLaces = 0;
  let runningGranule = 0n;

  for (let i = 0; i < packets.length; i++) {
    const pkt = packets[i]!;
    const laces = segmentLacing(pkt.data.byteLength);
    if (pendingSegments.length > 0 && pendingLaces + laces.length > 255) {
      pages.push(writeOggPage(0x00, runningGranule, serial, seq++, pendingSegments));
      pendingSegments = [];
      pendingLaces = 0;
    }
    if (laces.length <= 255) {
      pendingSegments.push({ data: pkt.data, laces });
      pendingLaces += laces.length;
      runningGranule += BigInt(Math.max(1, pkt.samples));
    } else {
      // Oversized packet spanning multiple Ogg pages
      let offset = 0;
      let continuation = false;
      while (offset < pkt.data.byteLength) {
        const maxChunk = 254 * 255;
        const end = Math.min(pkt.data.byteLength, offset + maxChunk);
        const slice = pkt.data.subarray(offset, end);
        const isLastSlice = end >= pkt.data.byteLength;
        const sliceLaces = isLastSlice ? segmentLacing(slice.byteLength) : new Array<number>(254).fill(255);
        if (isLastSlice) {
          runningGranule += BigInt(Math.max(1, pkt.samples));
        }
        const headerType = (continuation ? 0x01 : 0x00) | (isLastSlice && i === packets.length - 1 ? 0x04 : 0x00);
        pages.push(
          writeOggPage(
            headerType,
            isLastSlice ? runningGranule : -1n,
            serial,
            seq++,
            [{ data: slice, laces: sliceLaces }]
          )
        );
        offset = end;
        continuation = true;
      }
      continue;
    }

    const isFinalPacket = i === packets.length - 1;
    if (isFinalPacket && pendingSegments.length > 0) {
      pages.push(writeOggPage(0x04, runningGranule, serial, seq++, pendingSegments));
      pendingSegments = [];
      pendingLaces = 0;
    }
  }

  let totalLength = 0;
  for (const p of pages) totalLength += p.byteLength;
  const out = new Uint8Array(totalLength);
  let writeOffset = 0;
  for (const p of pages) {
    out.set(p, writeOffset);
    writeOffset += p.byteLength;
  }
  return out;
}

/**
 * Encodes mono 48 kHz PCM into a genuine Ogg Opus container (`48 kHz`, `64 kbps`)
 * using WebCodecs `AudioEncoder`. Returns `null` if WebCodecs Opus encoding is unavailable.
 */
export async function encodePcmToOggOpus(pcm: PcmMono48k): Promise<Uint8Array | null> {
  if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") {
    return null;
  }

  const config: AudioEncoderConfig = {
    codec: "opus",
    sampleRate: 48_000,
    numberOfChannels: 1,
    bitrate: 64_000
  };

  try {
    const support = await AudioEncoder.isConfigSupported(config);
    if (!support.supported) {
      return null;
    }
  } catch {
    return null;
  }

  const packets: EncodedOpusPacket[] = [];
  let encoderError: unknown = null;

  const encoder = new AudioEncoder({
    output: (chunk) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      const samples = Math.max(1, Math.round(((chunk.duration ?? 20_000) / 1_000_000) * 48_000));
      packets.push({ data, samples });
    },
    error: (err) => {
      encoderError = err;
    }
  });

  try {
    encoder.configure(config);
    const frameSamples = 960; // 20 ms at 48 kHz
    for (let offset = 0; offset < pcm.samples.length; offset += frameSamples) {
      const len = Math.min(frameSamples, pcm.samples.length - offset);
      const chunk = pcm.samples.slice(offset, offset + len);
      const audioData = new AudioData({
        format: "f32",
        sampleRate: 48_000,
        numberOfFrames: chunk.length,
        numberOfChannels: 1,
        timestamp: Math.round((offset / 48_000) * 1_000_000),
        data: chunk
      });
      encoder.encode(audioData);
      audioData.close();
    }
    await encoder.flush();
  } catch {
    return null;
  } finally {
    try {
      encoder.close();
    } catch {
      // Ignore already-closed errors
    }
  }

  if (encoderError || packets.length === 0) {
    return null;
  }

  return muxOpusPacketsToOgg(packets, {
    channels: 1,
    inputSampleRate: pcm.sampleRate || 48_000
  });
}
