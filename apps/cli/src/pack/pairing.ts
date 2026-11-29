import { randomInt } from "node:crypto";
import path from "node:path";
import { EXPORT_PROFILES, LIMITS, StikSoundError } from "@stiksound/core";
import { sniffAudioContainer } from "@stiksound/media-web";
import { CliInputError } from "../errors";
import { readInputFile, resolveUserPath, type ResolvePathOptions } from "../files";
import type { EnabledProfile } from "../service";
import type { ClassifiedBy, ClassifiedFile, PackFileRole, PackMediaKind } from "./classify";

export const PACK_AUDIO_MODES = ["auto", "none", "shared", "match", "embedded", "roulette"] as const;
export type PackAudioMode = (typeof PACK_AUDIO_MODES)[number];
export type ResolvedPackAudioMode = "none" | "shared" | "match" | "embedded" | "roulette";
export type PackPlanAction = "export" | "skip" | "fail";

export interface PlannedPackItem {
  source: string;
  relativePath: string;
  stem: string;
  role: PackFileRole;
  kind: PackMediaKind | null;
  format: string | null;
  animated: boolean;
  has_audio_track?: boolean;
  classified_by: ClassifiedBy;
  audio_mode?: ResolvedPackAudioMode;
  audio: string | null;
  audio_type?: "local" | "url" | "embedded";
  action: PackPlanAction;
  code?: string;
  message?: string;
}

export interface PairingInput {
  files: ClassifiedFile[];
  profile: EnabledProfile;
  audioModeRequested: PackAudioMode;
  audioPath?: string;
  myinstantsUrl?: string;
  seed?: number;
  limit: number;
  truncatedDepth: number;
  pathOptions: ResolvePathOptions;
  /** When true (createPack), generates a random seed if roulette has no explicit seed. */
  resolveMissingRouletteSeed?: boolean;
}

export interface PairingResult {
  audioModeRequested: PackAudioMode;
  audioModeResolved: ResolvedPackAudioMode;
  seed?: number;
  items: PlannedPackItem[];
  warnings: string[];
  summary: {
    accepted: number;
    to_export: number;
    failed: number;
    skipped: number;
    truncated: number;
    truncated_depth: number;
  };
}

export function isPackAudioMode(value: string): value is PackAudioMode {
  return (PACK_AUDIO_MODES as readonly string[]).includes(value);
}

/** Deterministic PRNG (mulberry32) so `--seed <uint32>` replays identically on every OS. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizePathForCompare(p: string): string {
  const norm = path.normalize(p);
  return process.platform === "win32" ? norm.toLowerCase() : norm;
}

async function validateExplicitAudioFile(
  rawAudioPath: string,
  pathOptions: ResolvePathOptions
): Promise<string> {
  const input = await readInputFile(rawAudioPath, LIMITS.MAX_AUDIO_BYTES, "audio_path", pathOptions);
  try {
    sniffAudioContainer(input.bytes);
  } catch (err) {
    if (err instanceof StikSoundError) {
      throw new CliInputError(`--audio is not a supported audio file (${err.code}): ${input.path}`);
    }
    throw new CliInputError(`--audio is not a supported audio file: ${input.path}`);
  }
  return input.path;
}

function toBaseItem(file: ClassifiedFile): PlannedPackItem {
  return {
    source: file.source,
    relativePath: file.relativePath,
    stem: file.stem,
    role: file.role,
    kind: file.kind,
    format: file.format,
    animated: file.animated,
    ...(file.hasAudioTrack !== undefined ? { has_audio_track: file.hasAudioTrack } : {}),
    classified_by: file.classifiedBy,
    audio: null,
    action: "skip"
  };
}

/**
 * Validates mode/profile conflicts and pairs classified visuals with audio tracks.
 */
export async function pairPackFiles(input: PairingInput): Promise<PairingResult> {
  const { profile, audioModeRequested, limit, truncatedDepth, pathOptions } = input;
  const requiresAudio = EXPORT_PROFILES[profile].requiresAudio;
  const hasAudioFile = Boolean(input.audioPath?.trim());
  const hasAudioUrl = Boolean(input.myinstantsUrl?.trim());
  const hasExplicitSharedSource = hasAudioFile || hasAudioUrl;

  if (!Number.isInteger(limit) || limit < 1 || limit > 60) {
    throw new CliInputError(`limit must be an integer between 1 and 60 (got ${limit}).`);
  }
  if (hasAudioFile && hasAudioUrl) {
    throw new CliInputError("Pass either --audio / audio_path or --url / myinstants_url, not both.");
  }
  if (input.seed !== undefined && audioModeRequested !== "roulette") {
    throw new CliInputError("--seed can only be used with --audio-mode roulette.");
  }
  if (input.seed !== undefined && (!Number.isInteger(input.seed) || input.seed < 0 || input.seed > 0xffffffff)) {
    throw new CliInputError("seed must be an unsigned 32-bit integer (0..4294967295).");
  }
  if (!requiresAudio) {
    if (hasExplicitSharedSource) {
      throw new CliInputError(`Profile ${profile} cannot be combined with --audio or --url.`);
    }
    if (audioModeRequested !== "auto" && audioModeRequested !== "none") {
      throw new CliInputError(`Profile ${profile} only supports audio_mode "auto" or "none" (got "${audioModeRequested}").`);
    }
  } else {
    if (audioModeRequested === "none") {
      throw new CliInputError(`Profile ${profile} requires audio and cannot use --audio-mode none.`);
    }
    if (audioModeRequested === "shared" && !hasExplicitSharedSource) {
      throw new CliInputError('--audio-mode shared requires --audio / audio_path or --url / myinstants_url.');
    }
    if (hasExplicitSharedSource && (audioModeRequested === "match" || audioModeRequested === "embedded")) {
      throw new CliInputError(
        `--audio / --url cannot be combined with --audio-mode ${audioModeRequested}.`
      );
    }
  }

  let resolvedAudioPath: string | undefined;
  if (hasAudioFile) {
    resolvedAudioPath = await validateExplicitAudioFile(input.audioPath!, pathOptions);
  }
  const sharedAudioRef = resolvedAudioPath ?? (hasAudioUrl ? input.myinstantsUrl!.trim() : undefined);
  const sharedAudioType: "local" | "url" | undefined = resolvedAudioPath
    ? "local"
    : hasAudioUrl
      ? "url"
      : undefined;

  // Exclude an explicit --audio file if it sits inside the scanned directory.
  const excludedAudioNorm = resolvedAudioPath ? normalizePathForCompare(resolvedAudioPath) : null;
  const filteredFiles = excludedAudioNorm
    ? input.files.filter((f) => normalizePathForCompare(f.source) !== excludedAudioNorm)
    : input.files;

  const warnings: string[] = [];
  const ignoredItems: PlannedPackItem[] = [];
  const allSidecarAudios: ClassifiedFile[] = [];
  const candidateVisuals: ClassifiedFile[] = [];
  const brokenVisualItems: PlannedPackItem[] = [];

  for (const file of filteredFiles) {
    if (file.role === "ignored") {
      ignoredItems.push({
        ...toBaseItem(file),
        action: "skip",
        code: file.skipCode ?? "unsupported",
        ...(file.errorMessage ? { message: file.errorMessage } : {})
      });
    } else if (file.role === "audio") {
      allSidecarAudios.push(file);
    } else if (file.role === "visual") {
      if (file.skipCode) {
        brokenVisualItems.push({
          ...toBaseItem(file),
          action: "fail",
          code: file.skipCode,
          ...(file.errorMessage ? { message: file.errorMessage } : {})
        });
      } else {
        candidateVisuals.push(file);
      }
    }
  }

  // Enforce --limit across accepted visuals (broken pre-limit visuals count separately).
  const activeVisuals = candidateVisuals.slice(0, limit);
  const truncatedVisuals = candidateVisuals.slice(limit);
  const truncatedItems: PlannedPackItem[] = truncatedVisuals.map((file) => ({
    ...toBaseItem(file),
    action: "skip",
    code: "truncated",
    message: `Skipped because --limit (${limit}) was reached.`
  }));
  if (truncatedItems.length > 0) {
    warnings.push(`${truncatedItems.length} visual(s) omitted due to limit (${limit}).`);
  }
  if (truncatedDepth > 0) {
    warnings.push(`${truncatedDepth} file(s) omitted because directory depth exceeded max_depth.`);
  }

  // Resolve effective mode
  let audioModeResolved: ResolvedPackAudioMode;
  if (!requiresAudio) {
    audioModeResolved = "none";
  } else if (hasExplicitSharedSource && audioModeRequested !== "roulette") {
    audioModeResolved = "shared";
  } else if (audioModeRequested !== "auto") {
    audioModeResolved = audioModeRequested;
  } else {
    // "auto" with sound profile: validate directory contents before choosing mode.
    if (activeVisuals.length === 0) {
      throw new CliInputError(`No visual media found for sound profile ${profile}.`);
    }
    if (allSidecarAudios.length === 0) {
      const hasStillOrGif = activeVisuals.some((v) => v.kind !== "video");
      if (hasStillOrGif) {
        throw new CliInputError(
          `Profile ${profile} requires audio, but no audio files were found alongside still/GIF visuals. Pass --audio, --url, or add sidecar audio.`
        );
      }
      audioModeResolved = "embedded";
    } else {
      // Determined per directory below; compute pack-level summary mode afterwards.
      audioModeResolved = "match";
    }
  }

  const plannedVisuals: PlannedPackItem[] = [];
  const plannedAudios: PlannedPackItem[] = [];
  let resolvedSeed = input.seed;

  if (audioModeResolved === "none") {
    for (const v of activeVisuals) {
      if (v.kind === "video" || v.animated) {
        plannedVisuals.push({
          ...toBaseItem(v),
          audio_mode: "none",
          action: "fail",
          code: "animated-webp-unsupported",
          message: "Animated sources cannot be exported with standard-webp."
        });
      } else {
        plannedVisuals.push({
          ...toBaseItem(v),
          audio_mode: "none",
          action: "export"
        });
      }
    }
    if (plannedVisuals.some((v) => v.code === "animated-webp-unsupported")) {
      warnings.push("Animated GIF/WebP or video clips cannot use standard-webp.");
    }
    for (const a of allSidecarAudios) {
      plannedAudios.push({
        ...toBaseItem(a),
        action: "skip",
        code: "unused-audio",
        message: "Ignored because profile standard-webp does not include audio."
      });
    }
    if (allSidecarAudios.length > 0) {
      warnings.push(`${allSidecarAudios.length} audio file(s) ignored because profile is ${profile}.`);
    }
  } else if (audioModeResolved === "shared") {
    if (activeVisuals.length === 0) {
      throw new CliInputError(`No visual media found for profile ${profile}.`);
    }
    for (const v of activeVisuals) {
      plannedVisuals.push({
        ...toBaseItem(v),
        audio_mode: "shared",
        audio: sharedAudioRef!,
        audio_type: sharedAudioType,
        action: "export"
      });
    }
    for (const a of allSidecarAudios) {
      plannedAudios.push({
        ...toBaseItem(a),
        action: "skip",
        code: "unused-audio",
        message: "Ignored because an explicit shared audio source was provided."
      });
    }
  } else if (audioModeResolved === "embedded" && audioModeRequested === "embedded") {
    if (activeVisuals.length === 0) {
      throw new CliInputError(`No visual media found for profile ${profile}.`);
    }
    for (const v of activeVisuals) {
      if (v.kind !== "video") {
        plannedVisuals.push({
          ...toBaseItem(v),
          audio_mode: "embedded",
          action: "skip",
          code: "needs-audio",
          message: "Still images have no embedded audio track."
        });
      } else if (v.hasAudioTrack === false) {
        plannedVisuals.push({
          ...toBaseItem(v),
          audio_mode: "embedded",
          action: "fail",
          code: "needs-audio",
          message: "Video clip has no audio stream."
        });
      } else {
        plannedVisuals.push({
          ...toBaseItem(v),
          audio_mode: "embedded",
          audio: v.source,
          audio_type: "embedded",
          action: "export"
        });
      }
    }
    for (const a of allSidecarAudios) {
      plannedAudios.push({
        ...toBaseItem(a),
        action: "skip",
        code: "unused-audio",
        message: "Ignored in embedded audio mode."
      });
    }
  } else if (audioModeResolved === "roulette") {
    if (activeVisuals.length === 0) {
      throw new CliInputError(`No visual media found for roulette mode.`);
    }
    const hat: Array<{ ref: string; type: "local" | "url" }> = allSidecarAudios.map((a) => ({
      ref: a.source,
      type: "local"
    }));
    if (sharedAudioRef && sharedAudioType) {
      hat.push({ ref: sharedAudioRef, type: sharedAudioType });
    }
    if (hat.length === 0) {
      throw new CliInputError("Roulette mode requires at least one audio file or --audio / --url.");
    }
    if (hat.length === 1) {
      warnings.push("pool size 1: every visual will receive the single available audio.");
    }

    if (resolvedSeed === undefined && input.resolveMissingRouletteSeed) {
      resolvedSeed = randomInt(0, 0x100000000);
    }

    if (resolvedSeed !== undefined) {
      const rng = mulberry32(resolvedSeed);
      for (const v of activeVisuals) {
        const pick = hat[Math.floor(rng() * hat.length)]!;
        plannedVisuals.push({
          ...toBaseItem(v),
          audio_mode: "roulette",
          audio: pick.ref,
          audio_type: pick.type,
          action: "export"
        });
      }
    } else {
      warnings.push(`Roulette draw without seed: audio pairs will be chosen at export from ${hat.length} candidate(s).`);
      for (const v of activeVisuals) {
        plannedVisuals.push({
          ...toBaseItem(v),
          audio_mode: "roulette",
          audio: null,
          action: "export"
        });
      }
    }

    const usedAudios = new Set(plannedVisuals.map((v) => v.audio).filter(Boolean));
    for (const a of allSidecarAudios) {
      if (resolvedSeed !== undefined && !usedAudios.has(a.source)) {
        plannedAudios.push({
          ...toBaseItem(a),
          action: "skip",
          code: "unpaired-audio"
        });
      }
    }
  } else if (audioModeRequested === "match") {
    if (activeVisuals.length === 0) {
      throw new CliInputError(`No visual media found for profile ${profile}.`);
    }
    pairDirectoryMatch(activeVisuals, allSidecarAudios, plannedVisuals, plannedAudios);
  } else {
    // "auto" with sound profile: evaluate per directory
    const visualsByDir = new Map<string, ClassifiedFile[]>();
    const audiosByDir = new Map<string, ClassifiedFile[]>();
    for (const v of activeVisuals) {
      const list = visualsByDir.get(v.dirKey) ?? [];
      list.push(v);
      visualsByDir.set(v.dirKey, list);
    }
    for (const a of allSidecarAudios) {
      const list = audiosByDir.get(a.dirKey) ?? [];
      list.push(a);
      audiosByDir.set(a.dirKey, list);
    }

    const dirModes = new Set<ResolvedPackAudioMode>();
    for (const [dirKey, dirVisuals] of visualsByDir.entries()) {
      const dirAudios = audiosByDir.get(dirKey) ?? [];
      if (dirAudios.length === 0) {
        if (dirVisuals.some((v) => v.kind !== "video")) {
          throw new CliInputError(
            `Directory "${dirKey || "."}" has still/GIF visuals but no audio files for profile ${profile}.`
          );
        }
        dirModes.add("embedded");
        for (const v of dirVisuals) {
          if (v.hasAudioTrack === false) {
            plannedVisuals.push({
              ...toBaseItem(v),
              audio_mode: "embedded",
              action: "fail",
              code: "needs-audio",
              message: "Video clip has no audio stream."
            });
          } else {
            plannedVisuals.push({
              ...toBaseItem(v),
              audio_mode: "embedded",
              audio: v.source,
              audio_type: "embedded",
              action: "export"
            });
          }
        }
      } else if (dirAudios.length === 1) {
        const singleAudio = dirAudios[0]!;
        const matchesStem = dirVisuals.some((v) => v.stem === singleAudio.stem);
        if (matchesStem) {
          dirModes.add("match");
          pairDirectoryMatch(dirVisuals, dirAudios, plannedVisuals, plannedAudios);
        } else {
          dirModes.add("shared");
          for (const v of dirVisuals) {
            plannedVisuals.push({
              ...toBaseItem(v),
              audio_mode: "shared",
              audio: singleAudio.source,
              audio_type: "local",
              action: "export"
            });
          }
        }
      } else {
        dirModes.add("match");
        pairDirectoryMatch(dirVisuals, dirAudios, plannedVisuals, plannedAudios);
      }
    }

    // Any sidecar audio in subdirectories with zero visuals is unpaired.
    for (const [dirKey, dirAudios] of audiosByDir.entries()) {
      if (!visualsByDir.has(dirKey)) {
        for (const a of dirAudios) {
          plannedAudios.push({
            ...toBaseItem(a),
            action: "skip",
            code: "unpaired-audio"
          });
        }
      }
    }

    if (dirModes.size === 1) {
      audioModeResolved = [...dirModes][0]!;
    } else if (dirModes.has("match")) {
      audioModeResolved = "match";
    } else if (dirModes.has("shared")) {
      audioModeResolved = "shared";
    } else {
      audioModeResolved = "embedded";
    }
  }

  const missingAudioCount = plannedVisuals.filter((v) => v.code === "missing-audio").length;
  if (missingAudioCount > 0) {
    warnings.push(`${missingAudioCount} visual(s) failed: missing same-name audio.`);
  }

  const allItems = [...plannedVisuals, ...brokenVisualItems, ...plannedAudios, ...ignoredItems, ...truncatedItems];
  allItems.sort((a, b) => (a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0));

  const toExport = allItems.filter((item) => item.action === "export").length;
  const failed = allItems.filter((item) => item.action === "fail").length;
  const skipped = allItems.filter((item) => item.action === "skip").length;

  return {
    audioModeRequested,
    audioModeResolved,
    ...(resolvedSeed !== undefined ? { seed: resolvedSeed } : {}),
    items: allItems,
    warnings,
    summary: {
      accepted: activeVisuals.length,
      to_export: toExport,
      failed,
      skipped,
      truncated: truncatedItems.length,
      truncated_depth: truncatedDepth
    }
  };
}

function pairDirectoryMatch(
  dirVisuals: ClassifiedFile[],
  dirAudios: ClassifiedFile[],
  plannedVisuals: PlannedPackItem[],
  plannedAudios: PlannedPackItem[]
): void {
  const visualsByDirAndStem = new Map<string, ClassifiedFile[]>();
  const audiosByDirAndStem = new Map<string, ClassifiedFile[]>();

  for (const v of dirVisuals) {
    const key = `${v.dirKey}\0${v.stem}`;
    const list = visualsByDirAndStem.get(key) ?? [];
    list.push(v);
    visualsByDirAndStem.set(key, list);
  }
  for (const a of dirAudios) {
    const key = `${a.dirKey}\0${a.stem}`;
    const list = audiosByDirAndStem.get(key) ?? [];
    list.push(a);
    audiosByDirAndStem.set(key, list);
  }

  const usedAudios = new Set<string>();
  for (const [key, vList] of visualsByDirAndStem.entries()) {
    const aList = audiosByDirAndStem.get(key) ?? [];
    if (vList.length > 1) {
      for (const v of vList) {
        plannedVisuals.push({
          ...toBaseItem(v),
          audio_mode: "match",
          action: "fail",
          code: "ambiguous-visual",
          message: `Multiple visual files share the stem "${v.stem}" in the same directory.`
        });
      }
      continue;
    }
    const visual = vList[0]!;
    if (aList.length === 0) {
      plannedVisuals.push({
        ...toBaseItem(visual),
        audio_mode: "match",
        action: "fail",
        code: "missing-audio",
        message: `No matching audio file found for stem "${visual.stem}".`
      });
    } else if (aList.length > 1) {
      plannedVisuals.push({
        ...toBaseItem(visual),
        audio_mode: "match",
        action: "fail",
        code: "ambiguous-audio",
        message: `Multiple audio files share the stem "${visual.stem}" in the same directory.`
      });
    } else {
      const audio = aList[0]!;
      usedAudios.add(audio.source);
      plannedVisuals.push({
        ...toBaseItem(visual),
        audio_mode: "match",
        audio: audio.source,
        audio_type: "local",
        action: "export"
      });
    }
  }

  for (const a of dirAudios) {
    if (!usedAudios.has(a.source)) {
      plannedAudios.push({
        ...toBaseItem(a),
        action: "skip",
        code: "unpaired-audio",
        message: `No unique visual matched stem "${a.stem}".`
      });
    }
  }
}

export function resolvePackOutputPaths(
  inputDir: string,
  options: {
    name?: string;
    outputPath?: string;
    outputDir?: string;
    zip?: boolean;
    defaultOutputDir: string;
    pathOptions: ResolvePathOptions;
  }
): { packName: string; outputBaseDir: string; exactPackDir?: string; exactZipPath?: string } {
  const defaultName = path.basename(inputDir) || "pack";
  const packName = (options.name?.trim() || defaultName).slice(0, 80);
  if (options.outputPath && options.outputDir) {
    throw new CliInputError("Pass either --output or --output-dir, not both.");
  }
  if (options.outputPath) {
    const resolvedOut = resolveUserPath(options.outputPath, "output", options.pathOptions);
    if (options.zip && resolvedOut.toLowerCase().endsWith(".zip")) {
      return {
        packName,
        outputBaseDir: path.dirname(resolvedOut),
        exactZipPath: resolvedOut
      };
    }
    return {
      packName,
      outputBaseDir: path.dirname(resolvedOut),
      exactPackDir: resolvedOut
    };
  }
  const parentDir = options.outputDir
    ? resolveUserPath(options.outputDir, "output_dir", options.pathOptions)
    : options.defaultOutputDir;
  return {
    packName,
    outputBaseDir: parentDir
  };
}
