import { StikSoundError } from "./errors";
import { LIMITS } from "./limits";
import type { ProjectManifest } from "./types";

const ASSET_PATH_PATTERN = /^assets\/[A-Za-z0-9._-]+$/;
const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
const ALLOWED_STATIC_IMAGE_FORMATS = new Set(["png", "jpeg", "webp", "gif"]);
const ALLOWED_IMAGE_FORMATS = new Set(["png", "jpeg", "webp", "gif", "mp4", "mov", "webm"]);
const ALLOWED_AUDIO_FORMATS = new Set(["mp3", "wav", "ogg", "m4a", "aac"]);
const ALLOWED_PROFILES = new Set([
  "video-mp4",
  "video-webm-alpha",
  "whatsapp-status-mp4",
  "sound-bundle",
  "standard-webp",
  "animated-webp",
  "native-sound-sticker"
]);
const ALLOWED_STATUS_FITS = new Set(["cover", "contain"]);
const ALLOWED_AUDIO_MODES = new Set(["original", "replaced", "none"]);
const ALLOWED_SOCIAL_PLATFORMS = new Set(["instagram", "tiktok", "local"]);

export function assertSafeAssetPath(filePath: string): void {
  if (typeof filePath !== "string" || filePath.length === 0) {
    throw new StikSoundError("package-invalid", "Asset path is empty.");
  }
  if (filePath.includes("..") || filePath.includes("\\") || filePath.startsWith("/")) {
    throw new StikSoundError("package-invalid", `Unsafe asset path: ${filePath}`);
  }
  if (/^[A-Za-z]:/.test(filePath)) {
    throw new StikSoundError("package-invalid", `Drive letter in asset path: ${filePath}`);
  }
  if (!ASSET_PATH_PATTERN.test(filePath)) {
    throw new StikSoundError("package-invalid", `Asset path must match assets/<name>: ${filePath}`);
  }
}

export function assertSafeZipEntryPath(entryPath: string): void {
  if (typeof entryPath !== "string" || entryPath.length === 0) {
    throw new StikSoundError("package-invalid", "Empty zip entry path.");
  }
  if (entryPath.includes("\\") || entryPath.startsWith("/") || /^[A-Za-z]:/.test(entryPath)) {
    throw new StikSoundError("package-invalid", `Illegal zip entry path: ${entryPath}`);
  }
  const segments = entryPath.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) {
    throw new StikSoundError("package-invalid", `Path traversal in zip entry: ${entryPath}`);
  }
  if (entryPath === "manifest.json" || entryPath === "sticker.webp" || entryPath === "sound.ogg") return;
  if (segments.length === 2 && segments[0] === "assets" && ASSET_PATH_PATTERN.test(entryPath)) return;
  throw new StikSoundError("package-invalid", `Disallowed zip entry path: ${entryPath}`);
}

export function sanitizeExportName(projectName: string): string {
  const safe = projectName
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[<>:"/\\|?*\x00-\x1f.]+/g, "")
    .replace(/[^a-z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return safe.length > 0 ? safe : "stiksound";
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertAllowedKeys(obj: Record<string, unknown>, allowed: readonly string[], label: string): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) {
      throw new StikSoundError("package-invalid", `Unexpected property '${key}' in ${label}.`);
    }
  }
}

export function validateProjectManifest(raw: unknown): ProjectManifest {
  if (!isPlainObject(raw)) {
    throw new StikSoundError("package-invalid", "Manifest must be a JSON object.");
  }
  assertAllowedKeys(
    raw,
    ["schema_version", "project", "stickers", "audios", "associations", "active_association_id", "export", "status", "bundle"],
    "root"
  );

  if (raw.schema_version !== "1.0" && raw.schema_version !== "2.0") {
    throw new StikSoundError("package-invalid", `Unsupported schema_version: ${String(raw.schema_version)}`);
  }

  if (!isPlainObject(raw.project)) {
    throw new StikSoundError("package-invalid", "Missing project object.");
  }
  assertAllowedKeys(raw.project, ["id", "name", "created_at", "updated_at"], "project");
  if (typeof raw.project.id !== "string" || raw.project.id.length < 4 || raw.project.id.length > 64) {
    throw new StikSoundError("package-invalid", "Invalid project.id.");
  }
  if (typeof raw.project.name !== "string" || raw.project.name.length < 1 || raw.project.name.length > 80) {
    throw new StikSoundError("package-invalid", "Invalid project.name.");
  }
  if (typeof raw.project.created_at !== "string" || typeof raw.project.updated_at !== "string") {
    throw new StikSoundError("package-invalid", "Invalid project timestamps.");
  }

  if (!Array.isArray(raw.stickers) || raw.stickers.length > 30) {
    throw new StikSoundError("package-invalid", "Invalid stickers array.");
  }
  if (!Array.isArray(raw.audios) || raw.audios.length > 30) {
    throw new StikSoundError("package-invalid", "Invalid audios array.");
  }
  if (!Array.isArray(raw.associations) || raw.associations.length > 30) {
    throw new StikSoundError("package-invalid", "Invalid associations array.");
  }

  const stickerIds = new Set<string>();
  for (const s of raw.stickers) {
    if (!isPlainObject(s)) throw new StikSoundError("package-invalid", "Invalid sticker item.");
    assertAllowedKeys(
      s,
      [
        "id",
        "file",
        "source_name",
        "format",
        "width",
        "height",
        "has_alpha",
        "animated",
        "duration_ms",
        "audio_mode",
        "has_original_audio",
        "social_source",
        "edit"
      ],
      "sticker"
    );
    if (typeof s.id !== "string" || s.id.length < 4 || s.id.length > 64) {
      throw new StikSoundError("package-invalid", "Invalid sticker.id.");
    }
    assertSafeAssetPath(String(s.file));
    if (typeof s.source_name !== "string" || s.source_name.length > 255) {
      throw new StikSoundError("package-invalid", "Invalid sticker.source_name.");
    }
    if (typeof s.format !== "string" || !ALLOWED_IMAGE_FORMATS.has(s.format)) {
      throw new StikSoundError("package-invalid", `Unsupported sticker.format: ${String(s.format)}`);
    }
    if (
      typeof s.width !== "number" ||
      !Number.isInteger(s.width) ||
      s.width < 1 ||
      s.width > LIMITS.MAX_IMAGE_DIMENSION ||
      typeof s.height !== "number" ||
      !Number.isInteger(s.height) ||
      s.height < 1 ||
      s.height > LIMITS.MAX_IMAGE_DIMENSION
    ) {
      throw new StikSoundError("package-invalid", "Invalid sticker dimensions.");
    }
    if (typeof s.has_alpha !== "boolean" || typeof s.animated !== "boolean") {
      throw new StikSoundError("package-invalid", "Invalid sticker boolean flags.");
    }
    if (
      s.duration_ms !== undefined &&
      (typeof s.duration_ms !== "number" ||
        !Number.isInteger(s.duration_ms) ||
        s.duration_ms < 0 ||
        s.duration_ms > LIMITS.MAX_SOURCE_VIDEO_DURATION_MS)
    ) {
      throw new StikSoundError("package-invalid", "Invalid sticker.duration_ms.");
    }
    if (s.audio_mode !== undefined && (typeof s.audio_mode !== "string" || !ALLOWED_AUDIO_MODES.has(s.audio_mode))) {
      throw new StikSoundError("package-invalid", "Invalid sticker.audio_mode.");
    }
    if (s.has_original_audio !== undefined && typeof s.has_original_audio !== "boolean") {
      throw new StikSoundError("package-invalid", "Invalid sticker.has_original_audio.");
    }
    if (s.social_source !== undefined) {
      if (!isPlainObject(s.social_source)) {
        throw new StikSoundError("package-invalid", "Invalid sticker.social_source.");
      }
      assertAllowedKeys(s.social_source, ["platform", "canonical_url", "video_id", "author", "title"], "socialSource");
      if (typeof s.social_source.platform !== "string" || !ALLOWED_SOCIAL_PLATFORMS.has(s.social_source.platform)) {
        throw new StikSoundError("package-invalid", "Invalid sticker.social_source.platform.");
      }
    }
    if (!isPlainObject(s.edit)) {
      throw new StikSoundError("package-invalid", "Missing sticker.edit.");
    }
    assertAllowedKeys(
      s.edit,
      [
        "fit",
        "offset_x",
        "offset_y",
        "scale",
        "stroke",
        "matte_color",
        "crop_x",
        "crop_y",
        "crop_zoom",
        "video_start_ms",
        "video_end_ms"
      ],
      "stickerEdit"
    );
    if (s.edit.fit !== "contain") {
      throw new StikSoundError("package-invalid", "Invalid sticker.edit.fit.");
    }
    if (s.edit.matte_color !== undefined && (typeof s.edit.matte_color !== "string" || !HEX_COLOR_PATTERN.test(s.edit.matte_color))) {
      throw new StikSoundError("package-invalid", "Invalid sticker.edit.matte_color.");
    }
    if (s.edit.crop_x !== undefined && (typeof s.edit.crop_x !== "number" || s.edit.crop_x < 0 || s.edit.crop_x > 1)) {
      throw new StikSoundError("package-invalid", "Invalid sticker.edit.crop_x.");
    }
    if (s.edit.crop_y !== undefined && (typeof s.edit.crop_y !== "number" || s.edit.crop_y < 0 || s.edit.crop_y > 1)) {
      throw new StikSoundError("package-invalid", "Invalid sticker.edit.crop_y.");
    }
    if (
      s.edit.crop_zoom !== undefined &&
      (typeof s.edit.crop_zoom !== "number" ||
        !Number.isFinite(s.edit.crop_zoom) ||
        s.edit.crop_zoom < LIMITS.MIN_CROP_ZOOM ||
        s.edit.crop_zoom > LIMITS.MAX_CROP_ZOOM)
    ) {
      throw new StikSoundError("package-invalid", "Invalid sticker.edit.crop_zoom.");
    }
    if (
      s.edit.video_start_ms !== undefined &&
      (typeof s.edit.video_start_ms !== "number" ||
        !Number.isFinite(s.edit.video_start_ms) ||
        s.edit.video_start_ms < 0 ||
        s.edit.video_start_ms > LIMITS.MAX_SOURCE_VIDEO_DURATION_MS)
    ) {
      throw new StikSoundError("package-invalid", "Invalid sticker.edit.video_start_ms.");
    }
    if (s.edit.video_end_ms !== undefined) {
      const vStart = typeof s.edit.video_start_ms === "number" ? s.edit.video_start_ms : 0;
      if (
        typeof s.edit.video_end_ms !== "number" ||
        !Number.isFinite(s.edit.video_end_ms) ||
        s.edit.video_end_ms <= vStart ||
        s.edit.video_end_ms > LIMITS.MAX_SOURCE_VIDEO_DURATION_MS
      ) {
        throw new StikSoundError("package-invalid", "Invalid sticker.edit.video_end_ms.");
      }
      const clipSpan = s.edit.video_end_ms - vStart;
      if (clipSpan < LIMITS.MIN_TRIM_DURATION_MS || clipSpan > LIMITS.MAX_STICKER_CLIP_MS) {
        throw new StikSoundError(
          "package-invalid",
          `Invalid sticker.edit video clip span (${clipSpan}ms exceeds ${LIMITS.MAX_STICKER_CLIP_MS}ms).`
        );
      }
    }
    stickerIds.add(s.id);
  }

  const audioIds = new Set<string>();
  for (const a of raw.audios) {
    if (!isPlainObject(a)) throw new StikSoundError("package-invalid", "Invalid audio item.");
    assertAllowedKeys(
      a,
      ["id", "file", "source_name", "format", "duration_ms", "sample_rate", "channels", "source"],
      "audio"
    );
    if (typeof a.id !== "string" || a.id.length < 4 || a.id.length > 64) {
      throw new StikSoundError("package-invalid", "Invalid audio.id.");
    }
    assertSafeAssetPath(String(a.file));
    if (typeof a.source_name !== "string" || a.source_name.length > 255) {
      throw new StikSoundError("package-invalid", "Invalid audio.source_name.");
    }
    if (typeof a.format !== "string" || !ALLOWED_AUDIO_FORMATS.has(a.format)) {
      throw new StikSoundError("package-invalid", `Unsupported audio.format: ${String(a.format)}`);
    }
    if (
      typeof a.duration_ms !== "number" ||
      !Number.isInteger(a.duration_ms) ||
      a.duration_ms < LIMITS.MIN_AUDIO_DURATION_MS ||
      a.duration_ms > LIMITS.MAX_AUDIO_DURATION_MS
    ) {
      throw new StikSoundError("package-invalid", "Invalid audio.duration_ms.");
    }
    if (
      typeof a.sample_rate !== "number" ||
      !Number.isInteger(a.sample_rate) ||
      a.sample_rate < 8000 ||
      a.sample_rate > 192000
    ) {
      throw new StikSoundError("package-invalid", "Invalid audio.sample_rate.");
    }
    if (typeof a.channels !== "number" || !Number.isInteger(a.channels) || a.channels < 1 || a.channels > 8) {
      throw new StikSoundError("package-invalid", "Invalid audio.channels.");
    }
    if (!isPlainObject(a.source)) {
      throw new StikSoundError("package-invalid", "Missing audio.source.");
    }
    assertAllowedKeys(a.source, ["type", "page_url", "media_url", "title"], "audioSource");
    if (a.source.type !== "local" && a.source.type !== "myinstants" && a.source.type !== "video-track") {
      throw new StikSoundError("package-invalid", "Invalid audio.source.type.");
    }
    if (a.source.type === "myinstants" && typeof a.source.media_url !== "string") {
      throw new StikSoundError("package-invalid", "MyInstants source requires media_url.");
    }
    audioIds.add(a.id);
  }

  for (const asc of raw.associations) {
    if (!isPlainObject(asc)) throw new StikSoundError("package-invalid", "Invalid association item.");
    assertAllowedKeys(
      asc,
      ["id", "sticker_id", "audio_id", "start_ms", "end_ms", "audio_offset_ms", "volume", "fade_in_ms", "fade_out_ms"],
      "association"
    );
    if (typeof asc.sticker_id !== "string" || !stickerIds.has(asc.sticker_id)) {
      throw new StikSoundError("package-invalid", "Association references missing sticker_id.");
    }
    if (typeof asc.audio_id !== "string" || !audioIds.has(asc.audio_id)) {
      throw new StikSoundError("package-invalid", "Association references missing audio_id.");
    }
    if (
      typeof asc.start_ms !== "number" ||
      !Number.isInteger(asc.start_ms) ||
      asc.start_ms < 0 ||
      typeof asc.end_ms !== "number" ||
      !Number.isInteger(asc.end_ms) ||
      asc.end_ms < 1 ||
      asc.end_ms <= asc.start_ms
    ) {
      throw new StikSoundError("package-invalid", "Invalid association trim range.");
    }
    if (typeof asc.volume !== "number" || asc.volume < 0 || asc.volume > 1) {
      throw new StikSoundError("package-invalid", "Invalid association volume.");
    }
    if (
      asc.audio_offset_ms !== undefined &&
      (typeof asc.audio_offset_ms !== "number" ||
        !Number.isInteger(asc.audio_offset_ms) ||
        asc.audio_offset_ms < 0 ||
        asc.audio_offset_ms > LIMITS.MAX_AUDIO_TRIM_MS)
    ) {
      throw new StikSoundError("package-invalid", "Invalid association audio_offset_ms.");
    }
  }

  if (!isPlainObject(raw.export)) {
    throw new StikSoundError("package-invalid", "Missing export object.");
  }
  assertAllowedKeys(raw.export, ["profile", "target"], "export");
  if (typeof raw.export.profile !== "string" || !ALLOWED_PROFILES.has(raw.export.profile)) {
    throw new StikSoundError("package-invalid", "Invalid export.profile.");
  }
  if (raw.export.target !== "whatsapp") {
    throw new StikSoundError("package-invalid", "Invalid export.target.");
  }

  if (raw.status !== undefined) {
    if (!isPlainObject(raw.status)) {
      throw new StikSoundError("package-invalid", "Invalid status block.");
    }
    assertAllowedKeys(raw.status, ["width", "height", "background", "placement", "duration_ms"], "status");
    if (
      typeof raw.status.width !== "number" ||
      !Number.isInteger(raw.status.width) ||
      raw.status.width < 2 ||
      raw.status.width > LIMITS.MAX_VIDEO_DIMENSION ||
      raw.status.width % 2 !== 0 ||
      typeof raw.status.height !== "number" ||
      !Number.isInteger(raw.status.height) ||
      raw.status.height < 2 ||
      raw.status.height > LIMITS.MAX_VIDEO_DIMENSION ||
      raw.status.height % 2 !== 0
    ) {
      throw new StikSoundError("package-invalid", "Invalid status dimensions.");
    }
    if (
      raw.status.duration_ms !== undefined &&
      (typeof raw.status.duration_ms !== "number" ||
        !Number.isInteger(raw.status.duration_ms) ||
        raw.status.duration_ms < LIMITS.MIN_TRIM_DURATION_MS ||
        raw.status.duration_ms > LIMITS.MAX_STICKER_CLIP_MS)
    ) {
      throw new StikSoundError("package-invalid", "Invalid status.duration_ms.");
    }

    if (!isPlainObject(raw.status.background)) {
      throw new StikSoundError("package-invalid", "Missing status.background.");
    }
    if (raw.status.background.kind === "photo") {
      assertAllowedKeys(raw.status.background, ["kind", "asset"], "statusBackground");
      const asset = raw.status.background.asset;
      if (!isPlainObject(asset)) {
        throw new StikSoundError("package-invalid", "Missing status.background.asset.");
      }
      assertAllowedKeys(
        asset,
        ["id", "file", "source_name", "format", "width", "height", "fit", "crop_x", "crop_y"],
        "statusBackgroundAsset"
      );
      if (typeof asset.id !== "string" || asset.id.length < 4 || asset.id.length > 64) {
        throw new StikSoundError("package-invalid", "Invalid status.background.asset.id.");
      }
      assertSafeAssetPath(String(asset.file));
      if (typeof asset.source_name !== "string" || asset.source_name.length > 255) {
        throw new StikSoundError("package-invalid", "Invalid status.background.asset.source_name.");
      }
      if (typeof asset.format !== "string" || !ALLOWED_STATIC_IMAGE_FORMATS.has(asset.format)) {
        throw new StikSoundError("package-invalid", `Unsupported status background format: ${String(asset.format)}`);
      }
      if (
        typeof asset.width !== "number" ||
        !Number.isInteger(asset.width) ||
        asset.width < 1 ||
        asset.width > LIMITS.MAX_IMAGE_DIMENSION ||
        typeof asset.height !== "number" ||
        !Number.isInteger(asset.height) ||
        asset.height < 1 ||
        asset.height > LIMITS.MAX_IMAGE_DIMENSION
      ) {
        throw new StikSoundError("package-invalid", "Invalid status.background.asset dimensions.");
      }
      if (typeof asset.fit !== "string" || !ALLOWED_STATUS_FITS.has(asset.fit)) {
        throw new StikSoundError("package-invalid", "Invalid status.background.asset.fit.");
      }
      if (
        asset.crop_x !== undefined &&
        (typeof asset.crop_x !== "number" || !Number.isFinite(asset.crop_x) || asset.crop_x < 0 || asset.crop_x > 1)
      ) {
        throw new StikSoundError("package-invalid", "Invalid status.background.asset.crop_x.");
      }
      if (
        asset.crop_y !== undefined &&
        (typeof asset.crop_y !== "number" || !Number.isFinite(asset.crop_y) || asset.crop_y < 0 || asset.crop_y > 1)
      ) {
        throw new StikSoundError("package-invalid", "Invalid status.background.asset.crop_y.");
      }
    } else {
      throw new StikSoundError(
        "package-invalid",
        `Unsupported status.background.kind: ${String(raw.status.background.kind)}`
      );
    }

    if (!isPlainObject(raw.status.placement)) {
      throw new StikSoundError("package-invalid", "Missing status.placement.");
    }
    assertAllowedKeys(raw.status.placement, ["x", "y", "scale", "rotation_deg"], "statusPlacement");
    if (
      typeof raw.status.placement.x !== "number" ||
      !Number.isFinite(raw.status.placement.x) ||
      raw.status.placement.x < 0 ||
      raw.status.placement.x > 1 ||
      typeof raw.status.placement.y !== "number" ||
      !Number.isFinite(raw.status.placement.y) ||
      raw.status.placement.y < 0 ||
      raw.status.placement.y > 1
    ) {
      throw new StikSoundError("package-invalid", "Invalid status.placement coordinates.");
    }
    if (
      typeof raw.status.placement.scale !== "number" ||
      !Number.isFinite(raw.status.placement.scale) ||
      raw.status.placement.scale < LIMITS.MIN_STATUS_STICKER_SCALE ||
      raw.status.placement.scale > LIMITS.MAX_STATUS_STICKER_SCALE
    ) {
      throw new StikSoundError("package-invalid", "Invalid status.placement.scale.");
    }
    if (
      raw.status.placement.rotation_deg !== undefined &&
      (typeof raw.status.placement.rotation_deg !== "number" ||
        !Number.isFinite(raw.status.placement.rotation_deg) ||
        raw.status.placement.rotation_deg < -180 ||
        raw.status.placement.rotation_deg > 180)
    ) {
      throw new StikSoundError("package-invalid", "Invalid status.placement.rotation_deg.");
    }
  }

  if (raw.bundle !== undefined) {
    if (!isPlainObject(raw.bundle)) {
      throw new StikSoundError("package-invalid", "Invalid bundle block.");
    }
    if (raw.bundle.whatsapp_native !== false) {
      throw new StikSoundError("package-invalid", "bundle.whatsapp_native must be false.");
    }
  }

  return raw as unknown as ProjectManifest;
}
