import type { LibraryEntryMeta, LibraryKind, LibraryPutInput } from "./types";

const VIDEO_FORMATS = new Set(["mp4", "mov", "webm"]);
const AUDIO_FORMATS = new Set(["mp3", "wav", "ogg", "m4a", "aac"]);
const IMAGE_FORMATS = new Set(["png", "jpeg", "jpg", "webp"]);
const VALID_KINDS = new Set<LibraryKind>(["image", "gif", "video", "audio"]);

const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_THUMB_BYTES = 512 * 1024;

export function libraryKindForFormat(format: string): LibraryKind {
  const normalized = format.trim().toLowerCase();
  if (normalized === "gif") return "gif";
  if (VIDEO_FORMATS.has(normalized)) return "video";
  if (AUDIO_FORMATS.has(normalized)) return "audio";
  if (IMAGE_FORMATS.has(normalized)) return "image";
  throw new Error("unsupported-format");
}

export function maxLibraryBytes(kind: LibraryKind): number {
  if (kind === "video") return MAX_VIDEO_BYTES;
  if (kind === "audio") return MAX_AUDIO_BYTES;
  return MAX_IMAGE_BYTES;
}

export function cleanLibrarySourceName(name: string, format: string): string {
  const cleaned = name
    .replace(/[\u0000-\u001f]/g, "")
    .replace(/[\\/]/g, " ")
    .trim()
    .slice(0, 255);
  if (cleaned) return cleaned;
  return `asset.${format === "jpeg" ? "jpg" : format}`;
}

export function cleanCollectionName(name: string): string {
  const cleaned = name
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, 60);
  if (!cleaned) {
    throw new Error("empty-collection-name");
  }
  return cleaned;
}

export interface PreparedLibraryAsset {
  kind: LibraryKind;
  format: string;
  sourceName: string;
  byteLength: number;
  width?: number;
  height?: number;
  durationMs?: number;
  animated?: boolean;
  contentHash: string;
  bytes: Uint8Array;
  thumbBytes?: Uint8Array;
  thumbMime?: string;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function randomHexId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export function newLibraryId(): string {
  return randomHexId("lib");
}

export function newCollectionId(): string {
  return randomHexId("col");
}

export function nowIso(): string {
  return new Date().toISOString();
}

export async function prepareLibraryPut(input: LibraryPutInput): Promise<PreparedLibraryAsset> {
  if (input.bytes.byteLength === 0) {
    throw new Error("empty-asset");
  }
  const rawFormat = input.format.trim().toLowerCase();
  const format = rawFormat === "jpg" ? "jpeg" : rawFormat;
  const kind = libraryKindForFormat(format);
  if (input.bytes.byteLength > maxLibraryBytes(kind)) {
    throw new Error("file-too-large");
  }
  const bytes = new Uint8Array(input.bytes.byteLength);
  bytes.set(input.bytes);

  let thumbBytes: Uint8Array | undefined;
  let thumbMime: string | undefined;
  if (
    input.thumbBytes &&
    input.thumbBytes.byteLength > 0 &&
    input.thumbBytes.byteLength <= MAX_THUMB_BYTES &&
    input.thumbMime &&
    /^image\/(webp|jpeg|png)$/i.test(input.thumbMime)
  ) {
    thumbBytes = new Uint8Array(input.thumbBytes.byteLength);
    thumbBytes.set(input.thumbBytes);
    thumbMime = input.thumbMime.toLowerCase();
  }

  return {
    kind,
    format,
    sourceName: cleanLibrarySourceName(input.sourceName, format),
    byteLength: bytes.byteLength,
    ...(input.width && input.width > 0 ? { width: input.width } : {}),
    ...(input.height && input.height > 0 ? { height: input.height } : {}),
    ...(input.durationMs && input.durationMs > 0 ? { durationMs: Math.round(input.durationMs) } : {}),
    ...(input.animated || kind === "gif" ? { animated: true } : {}),
    contentHash: await sha256Hex(bytes),
    bytes,
    ...(thumbBytes && thumbMime ? { thumbBytes, thumbMime } : {})
  };
}

/**
 * Validates and normalizes an untrusted catalog row (e.g. from IndexedDB).
 * If the row has an id but corrupted metadata, returns an `invalid: true`
 * placeholder so the user can inspect or delete it without breaking the library.
 */
export function normalizeStoredEntry(raw: unknown): LibraryEntryMeta | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" && obj.id.trim().length > 0 ? obj.id.trim() : null;
  if (!id) return null;

  const rawKind = obj.kind;
  const kind: LibraryKind | null =
    typeof rawKind === "string" && VALID_KINDS.has(rawKind as LibraryKind) ? (rawKind as LibraryKind) : null;
  const format = typeof obj.format === "string" && obj.format.trim().length > 0 ? obj.format.trim().toLowerCase() : null;
  const sourceName =
    typeof obj.sourceName === "string" && obj.sourceName.trim().length > 0 ? obj.sourceName.trim() : null;
  const byteLength =
    typeof obj.byteLength === "number" && Number.isFinite(obj.byteLength) && obj.byteLength >= 0
      ? obj.byteLength
      : null;
  const contentHash = typeof obj.contentHash === "string" ? obj.contentHash : "";
  const createdAt = typeof obj.createdAt === "string" && obj.createdAt ? obj.createdAt : "1970-01-01T00:00:00.000Z";
  const lastUsedAt = typeof obj.lastUsedAt === "string" && obj.lastUsedAt ? obj.lastUsedAt : createdAt;

  const collectionIds = Array.isArray(obj.collectionIds)
    ? Array.from(new Set(obj.collectionIds.filter((v): v is string => typeof v === "string" && v.length > 0)))
    : [];

  if (!kind || !format || !sourceName || byteLength === null) {
    return {
      id,
      kind: kind ?? "image",
      format: format ?? "bin",
      sourceName: sourceName ?? id,
      byteLength: byteLength ?? 0,
      favorite: obj.favorite === true,
      collectionIds,
      contentHash,
      createdAt,
      lastUsedAt,
      invalid: true,
      missing: true
    };
  }

  return {
    id,
    kind,
    format,
    sourceName,
    byteLength,
    ...(typeof obj.width === "number" && obj.width > 0 ? { width: obj.width } : {}),
    ...(typeof obj.height === "number" && obj.height > 0 ? { height: obj.height } : {}),
    ...(typeof obj.durationMs === "number" && obj.durationMs > 0 ? { durationMs: obj.durationMs } : {}),
    ...(obj.animated === true || kind === "gif" ? { animated: true } : {}),
    favorite: obj.favorite === true,
    collectionIds,
    contentHash,
    createdAt,
    lastUsedAt,
    ...(obj.missing === true ? { missing: true } : {}),
    ...(obj.invalid === true ? { invalid: true } : {})
  };
}
