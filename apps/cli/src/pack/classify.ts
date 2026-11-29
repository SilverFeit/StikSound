import { readFile } from "node:fs/promises";
import path from "node:path";
import { LIMITS, StikSoundError } from "@stiksound/core";
import { sniffAudioContainer, sniffImageHeader, sniffVideoContainer } from "@stiksound/media-web";
import { resolveBinaries } from "../engine/ffmpeg";
import { probeFile, type ProbedFile } from "../engine/probe";
import { readFilePrefix } from "../files";
import type { DiscoveredEntry } from "./discover";

export type PackFileRole = "visual" | "audio" | "ignored";
export type PackMediaKind = "image" | "gif" | "video" | "audio";
export type ClassifiedBy = "extension" | "header" | "ffprobe";

export interface ClassifiedFile {
  source: string;
  relativePath: string;
  dirKey: string;
  name: string;
  stem: string;
  role: PackFileRole;
  kind: PackMediaKind | null;
  format: string | null;
  animated: boolean;
  hasAudioTrack?: boolean;
  classifiedBy: ClassifiedBy;
  skipCode?: string;
  errorMessage?: string;
  byteSize: number;
}

export type DiskProber = (filePath: string) => Promise<ProbedFile>;

export interface ClassifyOptions {
  /** Optional override for ffprobe in tests. */
  probeDiskFile?: DiskProber;
}

const VISUAL_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif", "mp4", "mov", "webm"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "webm"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "ogg", "m4a", "aac"]);
const PREFIX_READ_BYTES = 64 * 1024;

function fileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0 || dot === fileName.length - 1) return "";
  return fileName.slice(dot + 1).toLowerCase();
}

/** Normalizes a file stem for exact stem matching: strip last extension, NFC, ASCII lowercase. */
export function normalizeStem(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  return base.normalize("NFC").toLowerCase();
}

function sizeCapForExtension(ext: string): number {
  if (VIDEO_EXTENSIONS.has(ext)) return LIMITS.MAX_VIDEO_BYTES;
  if (AUDIO_EXTENSIONS.has(ext)) return LIMITS.MAX_AUDIO_BYTES;
  return LIMITS.MAX_IMAGE_BYTES;
}

function hasId3Header(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;
}

function hasBareMp3Sync(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 2 && bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0;
}

function isGifPrefix(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 6) return false;
  const sig = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!, bytes[4]!, bytes[5]!);
  return sig === "GIF87a" || sig === "GIF89a";
}

function isJpegPrefix(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function isPngOrWebpPrefix(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  const isPng =
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;
  if (isPng) return true;
  const riff = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!);
  const webp = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!);
  return riff === "RIFF" && webp === "WEBP";
}

function defaultDiskProber(): DiskProber {
  let cachedBinaries: ReturnType<typeof resolveBinaries> | null = null;
  return (filePath) => {
    if (!cachedBinaries) {
      cachedBinaries = resolveBinaries();
    }
    return probeFile(cachedBinaries, filePath);
  };
}

/**
 * Classifies discovered directory entries into `visual`, `audio`, or `ignored` using a 3-stage funnel:
 * 1. stat + extension hint
 * 2. 64 KiB prefix sniff (video -> image -> audio)
 * 3. ffprobe on disk ONLY for ambiguous MP4/MOV/WebM containers
 */
export async function classifyPackCandidates(
  entries: DiscoveredEntry[],
  options: ClassifyOptions = {}
): Promise<ClassifiedFile[]> {
  const probeDisk = options.probeDiskFile ?? defaultDiskProber();
  const out: ClassifiedFile[] = [];

  for (const entry of entries) {
    const stem = normalizeStem(entry.name);
    const ext = fileExtension(entry.name);

    const base: ClassifiedFile = {
      source: entry.source,
      relativePath: entry.relativePath,
      dirKey: entry.dirKey,
      name: entry.name,
      stem,
      role: "ignored",
      kind: null,
      format: null,
      animated: false,
      classifiedBy: "extension",
      byteSize: entry.byteSize
    };

    if (entry.preSkipCode) {
      out.push({ ...base, skipCode: entry.preSkipCode });
      continue;
    }

    if (entry.byteSize === 0) {
      out.push({ ...base, skipCode: "empty" });
      continue;
    }

    const isAudioHint = AUDIO_EXTENSIONS.has(ext);
    const isVisualHint = VISUAL_EXTENSIONS.has(ext);
    if (!isAudioHint && !isVisualHint) {
      out.push({ ...base, skipCode: "ignored-extension" });
      continue;
    }

    if (entry.byteSize > sizeCapForExtension(ext)) {
      out.push({
        ...base,
        skipCode: "file-too-large",
        errorMessage: `${entry.name} exceeds size limit (${entry.byteSize} bytes).`
      });
      continue;
    }

    // Stage 2: Read 64 KiB prefix
    let prefix;
    try {
      prefix = await readFilePrefix(entry.source, PREFIX_READ_BYTES);
    } catch (err) {
      out.push({
        ...base,
        skipCode: "not-readable",
        errorMessage: err instanceof Error ? err.message : String(err)
      });
      continue;
    }

    if (prefix.bytes.byteLength === 0) {
      out.push({ ...base, skipCode: "empty" });
      continue;
    }

    // 2a. Check video container first (excludes M4A/M4B/M4P brands).
    const videoContainer = sniffVideoContainer(prefix.bytes);
    if (videoContainer) {
      // Stage 3: Disambiguate real video vs audio-only MP4/WebM via ffprobe on disk.
      try {
        const probed = await probeDisk(entry.source);
        const videoStream = probed.streams.find(
          (stream) => stream.codecType === "video" && !stream.attachedPic && stream.width > 0 && stream.height > 0
        );
        const hasAudioStream = probed.streams.some((stream) => stream.codecType === "audio");

        if (videoStream) {
          out.push({
            ...base,
            role: "visual",
            kind: "video",
            format: videoContainer,
            animated: true,
            hasAudioTrack: hasAudioStream,
            classifiedBy: "ffprobe"
          });
        } else if (hasAudioStream) {
          if (entry.byteSize > LIMITS.MAX_AUDIO_BYTES) {
            out.push({
              ...base,
              classifiedBy: "ffprobe",
              skipCode: "file-too-large",
              errorMessage: `Audio exceeds 25 MB limit (${entry.byteSize} bytes).`
            });
          } else {
            out.push({
              ...base,
              role: "audio",
              kind: "audio",
              format: videoContainer === "webm" ? "ogg" : "m4a",
              classifiedBy: "ffprobe"
            });
          }
        } else {
          out.push({
            ...base,
            classifiedBy: "ffprobe",
            skipCode: "unsupported"
          });
        }
      } catch (err) {
        const isFfmpegMissing = err instanceof StikSoundError && err.code === "ffmpeg-unavailable";
        out.push({
          ...base,
          classifiedBy: "ffprobe",
          skipCode: isFfmpegMissing ? "ffmpeg-unavailable" : "unsupported",
          errorMessage: err instanceof Error ? err.message : String(err)
        });
      }
      continue;
    }

    // 2b. Check image header signatures (PNG, WebP, GIF, JPEG).
    if (isPngOrWebpPrefix(prefix.bytes) || isGifPrefix(prefix.bytes) || isJpegPrefix(prefix.bytes)) {
      if (entry.byteSize > LIMITS.MAX_IMAGE_BYTES) {
        out.push({
          ...base,
          classifiedBy: "header",
          skipCode: "file-too-large",
          errorMessage: `Image exceeds 20 MB limit (${entry.byteSize} bytes).`
        });
        continue;
      }
      try {
        let imageBytes = prefix.bytes;
        let info;
        if (isGifPrefix(prefix.bytes) && prefix.truncated) {
          imageBytes = new Uint8Array(await readFile(entry.source));
          info = sniffImageHeader(imageBytes);
        } else {
          try {
            info = sniffImageHeader(imageBytes);
          } catch (err) {
            if (isJpegPrefix(prefix.bytes) && prefix.truncated) {
              imageBytes = new Uint8Array(await readFile(entry.source));
              info = sniffImageHeader(imageBytes);
            } else {
              throw err;
            }
          }
        }
        out.push({
          ...base,
          role: "visual",
          kind: info.format === "gif" ? "gif" : "image",
          format: info.format,
          animated: info.animated,
          classifiedBy: "header"
        });
      } catch (err) {
        const code = err instanceof StikSoundError ? err.code : "unsupported-image";
        out.push({
          ...base,
          classifiedBy: "header",
          skipCode: code,
          errorMessage: err instanceof Error ? err.message : String(err)
        });
      }
      continue;
    }

    // 2c. Check audio container signatures.
    try {
      const audioInfo = sniffAudioContainer(prefix.bytes);
      // Guard against random bytes triggering bare 0xFF MP3 sync on non-audio extensions.
      if (audioInfo.format === "mp3" && !hasId3Header(prefix.bytes) && hasBareMp3Sync(prefix.bytes) && !isAudioHint) {
        out.push({ ...base, classifiedBy: "header", skipCode: "unsupported" });
        continue;
      }
      if (entry.byteSize > LIMITS.MAX_AUDIO_BYTES) {
        out.push({
          ...base,
          classifiedBy: "header",
          skipCode: "file-too-large",
          errorMessage: `Audio exceeds 25 MB limit (${entry.byteSize} bytes).`
        });
        continue;
      }
      out.push({
        ...base,
        role: "audio",
        kind: "audio",
        format: audioInfo.format,
        classifiedBy: "header"
      });
    } catch {
      out.push({
        ...base,
        classifiedBy: "header",
        skipCode: "unsupported"
      });
    }
  }

  return out;
}
