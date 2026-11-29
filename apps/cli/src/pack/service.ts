import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { zipSync } from "fflate";
import { LIMITS, StikSoundError, sanitizeExportName } from "@stiksound/core";
import { withTempDir } from "../engine/temp";
import { CliInputError } from "../errors";
import { publishFile, writeExactFile } from "../files";
import {
  PROFILE_NOTES,
  createSoundSticker,
  type EnabledProfile,
  type ServiceContext,
  type ServiceResult
} from "../service";
import { resolvePackOutputPaths, type PackAudioMode, type ResolvedPackAudioMode } from "./pairing";
import { planPack, type PlanPackOptions } from "./plan";

export interface CreatePackOptions extends PlanPackOptions {
  startMs?: number;
  endMs?: number;
  trim?: "start" | "loudest";
  maxDurationS?: 5 | 10;
  volume?: number;
  backgroundColor?: string;
  saveProjects?: boolean;
  failFast?: boolean;
  force?: boolean;
}

export interface PackManifestItem {
  index?: number;
  source: string;
  role: "visual" | "audio" | "ignored";
  kind: "image" | "gif" | "video" | "audio" | null;
  format: string | null;
  audio_mode?: ResolvedPackAudioMode;
  audio?: string | null;
  status: "ok" | "failed" | "skipped";
  output?: string;
  project_path?: string;
  bytes?: number;
  note?: string;
  code?: string;
  message?: string;
}

export interface PackResultPayload extends Record<string, unknown> {
  kind: "stiksound-pack";
  schema_version: 1;
  name: string;
  profile: EnabledProfile;
  audio_mode_requested: PackAudioMode;
  audio_mode_resolved: ResolvedPackAudioMode;
  seed?: number;
  created_at: string;
  input_dir: string;
  pack_dir: string;
  zip_path?: string;
  limits: {
    max_items: number;
    max_duration_s: number;
  };
  whatsapp_sample_min_stickers: number;
  notes: string[];
  warnings: string[];
  summary: {
    accepted: number;
    exported: number;
    failed: number;
    skipped: number;
    truncated: number;
    truncated_depth: number;
  };
  items: PackManifestItem[];
}

function assertSafePackZipEntryPath(entryPath: string): void {
  if (!entryPath || entryPath.startsWith("/") || entryPath.includes("\\") || entryPath.includes("\0")) {
    throw new StikSoundError("package-invalid", `Disallowed pack zip entry path: ${entryPath}`);
  }
  const segments = entryPath.split("/");
  if (segments.some((s) => !s || s === "." || s === "..")) {
    throw new StikSoundError("package-invalid", `Unsafe pack zip entry path: ${entryPath}`);
  }
}

function extractErrorInfo(err: unknown): { code: string; message: string } {
  if (err instanceof StikSoundError) {
    return { code: err.code, message: err.detail ?? err.getLocalized("en").action };
  }
  if (err instanceof CliInputError) {
    return { code: err.code, message: err.message };
  }
  return { code: "internal-error", message: err instanceof Error ? err.message : String(err) };
}

async function resolveRemoteAudioToTemp(
  context: ServiceContext,
  url: string,
  tempDir: string,
  index: number
): Promise<string> {
  const provider = context.providers.find((p) => p.canResolve(url));
  if (!provider) {
    throw new StikSoundError("url-rejected", `No configured sound provider accepts URL: ${url}`);
  }
  const resolved = await provider.resolve(url);
  if (resolved.bytes.byteLength === 0 || resolved.bytes.byteLength > LIMITS.MAX_AUDIO_BYTES) {
    throw new StikSoundError("unsupported-audio", "Downloaded audio payload has an invalid size.");
  }
  const extMatch = /\.([a-z0-9]+)(?:\?|#|$)/i.exec(resolved.media_url);
  const ext = extMatch ? extMatch[1]!.toLowerCase() : "mp3";
  const dest = path.join(tempDir, `shared-audio-${index}.${ext}`);
  await writeFile(dest, resolved.bytes);
  return dest;
}

export async function createPack(
  context: ServiceContext,
  options: CreatePackOptions
): Promise<ServiceResult<PackResultPayload>> {
  const planned = await planPack(context, {
    ...options,
    resolveMissingRouletteSeed: true
  });
  const plan = planned.payload;
  const packDir = plan.output_dir;

  const { packName, outputBaseDir, exactZipPath } = resolvePackOutputPaths(plan.input_dir, {
    name: options.name,
    outputPath: options.outputPath,
    outputDir: options.outputDir,
    zip: options.zip,
    defaultOutputDir: context.outputDir,
    pathOptions: context.pathOptions
  });

  await mkdir(packDir, { recursive: true });
  const projectsDir = options.saveProjects ? path.join(packDir, "projects") : undefined;
  if (projectsDir) {
    await mkdir(projectsDir, { recursive: true });
  }

  const manifestItems: PackManifestItem[] = [];
  const writtenFilesForZip: Array<{ relPath: string; fullPath: string }> = [];
  const maxDurationS = options.maxDurationS ?? (LIMITS.DEFAULT_VIDEO_MAX_AUDIO_MS / 1000) as 5 | 10;

  let exported = 0;
  let failed = 0;
  let skipped = 0;
  let exportIndex = 0;
  let abortedFailFast = false;

  await withTempDir(async (tempDir) => {
    const cachedRemoteAudio = new Map<string, string>();
    let remoteIndex = 0;

    for (const item of plan.items) {
      if (item.action === "skip") {
        skipped += 1;
        manifestItems.push({
          source: item.source,
          role: item.role,
          kind: item.kind,
          format: item.format,
          status: "skipped",
          ...(item.code ? { code: item.code } : {}),
          ...(item.message ? { message: item.message } : {})
        });
        continue;
      }

      if (item.action === "fail") {
        failed += 1;
        manifestItems.push({
          source: item.source,
          role: item.role,
          kind: item.kind,
          format: item.format,
          ...(item.audio_mode ? { audio_mode: item.audio_mode } : {}),
          status: "failed",
          ...(item.code ? { code: item.code } : {}),
          ...(item.message ? { message: item.message } : {})
        });
        if (options.failFast) {
          abortedFailFast = true;
          break;
        }
        continue;
      }

      if (abortedFailFast) {
        continue;
      }

      exportIndex += 1;
      const padded = String(exportIndex).padStart(3, "0");
      const stemSlug = sanitizeExportName(item.stem) || "sticker";
      const itemName = `${padded}-${stemSlug}`;

      try {
        let localAudioPath: string | undefined;
        if (item.audio_type === "url" && item.audio) {
          localAudioPath = cachedRemoteAudio.get(item.audio);
          if (!localAudioPath) {
            remoteIndex += 1;
            localAudioPath = await resolveRemoteAudioToTemp(context, item.audio, tempDir, remoteIndex);
            cachedRemoteAudio.set(item.audio, localAudioPath);
          }
        } else if (item.audio_type === "local" && item.audio) {
          localAudioPath = item.audio;
        }

        const result = await createSoundSticker(context, {
          imagePath: item.source,
          ...(localAudioPath ? { audioPath: localAudioPath } : {}),
          startMs: options.startMs,
          endMs: options.endMs,
          trim: options.trim,
          maxDurationS: options.maxDurationS,
          volume: options.volume,
          cropX: options.cropX,
          cropY: options.cropY,
          backgroundColor: options.backgroundColor,
          profile: plan.profile,
          name: itemName,
          outputDir: packDir,
          saveProject: projectsDir ? `${projectsDir}${path.sep}` : false,
          copyToClipboard: false,
          includePreview: false
        });

        const outputPath = String(result.payload.output_path);
        const sizeBytes = Number(result.payload.size_bytes ?? 0);
        const note = String(result.payload.note ?? PROFILE_NOTES[plan.profile]);
        const projectPath = result.payload.project_path ? String(result.payload.project_path) : undefined;

        exported += 1;
        writtenFilesForZip.push({
          relPath: path.relative(packDir, outputPath).split(path.sep).join("/"),
          fullPath: outputPath
        });
        if (projectPath) {
          writtenFilesForZip.push({
            relPath: path.relative(packDir, projectPath).split(path.sep).join("/"),
            fullPath: projectPath
          });
        }

        manifestItems.push({
          index: exportIndex,
          source: item.source,
          role: item.role,
          kind: item.kind,
          format: item.format,
          ...(item.audio_mode ? { audio_mode: item.audio_mode } : {}),
          ...(item.audio ? { audio: item.audio } : {}),
          status: "ok",
          output: outputPath,
          ...(projectPath ? { project_path: projectPath } : {}),
          bytes: sizeBytes,
          note
        });
      } catch (err) {
        const info = extractErrorInfo(err);
        failed += 1;
        manifestItems.push({
          index: exportIndex,
          source: item.source,
          role: item.role,
          kind: item.kind,
          format: item.format,
          ...(item.audio_mode ? { audio_mode: item.audio_mode } : {}),
          ...(item.audio ? { audio: item.audio } : {}),
          status: "failed",
          code: info.code,
          message: info.message
        });
        if (options.failFast) {
          abortedFailFast = true;
          break;
        }
      }
    }
  });

  const notes: string[] = [
    "Files in this pack are exports on disk, not stickers installed inside WhatsApp.",
    PROFILE_NOTES[plan.profile]
  ];

  const payload: PackResultPayload = {
    kind: "stiksound-pack",
    schema_version: 1,
    name: packName,
    profile: plan.profile,
    audio_mode_requested: plan.audio_mode_requested,
    audio_mode_resolved: plan.audio_mode_resolved,
    ...(plan.seed !== undefined ? { seed: plan.seed } : {}),
    created_at: new Date().toISOString(),
    input_dir: plan.input_dir,
    pack_dir: packDir,
    limits: {
      max_items: plan.limit,
      max_duration_s: maxDurationS
    },
    whatsapp_sample_min_stickers: 3,
    notes,
    warnings: plan.warnings,
    summary: {
      accepted: plan.summary.accepted,
      exported,
      failed,
      skipped,
      truncated: plan.summary.truncated,
      truncated_depth: plan.summary.truncated_depth
    },
    items: manifestItems
  };

  const manifestPath = path.join(packDir, "pack.json");
  const manifestBytes = new TextEncoder().encode(JSON.stringify(payload, null, 2));
  await writeExactFile(manifestPath, manifestBytes, true);

  if (options.zip) {
    const record: Record<string, Uint8Array> = {};
    assertSafePackZipEntryPath("pack.json");
    record["pack.json"] = manifestBytes;
    for (const file of writtenFilesForZip) {
      assertSafePackZipEntryPath(file.relPath);
      record[file.relPath] = new Uint8Array(await readFile(file.fullPath));
    }
    const zipBytes = zipSync(record, { level: 6 });
    const defaultZipName = `${sanitizeExportName(packName) || "pack"}.stikpack.zip`;
    const zipPath = exactZipPath
      ? await writeExactFile(exactZipPath, zipBytes, Boolean(options.force))
      : await publishFile(outputBaseDir, defaultZipName, zipBytes);
    payload.zip_path = zipPath;
    // Update pack.json to include zip_path
    await writeExactFile(manifestPath, new TextEncoder().encode(JSON.stringify(payload, null, 2)), true);
  }

  return { payload };
}
