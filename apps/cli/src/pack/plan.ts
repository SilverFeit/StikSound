import { sanitizeExportName } from "@stiksound/core";
import { CliInputError } from "../errors";
import { assertOutputOutsideInput, isExistingDirectory, reservePackDirectory, resolveUserPath } from "../files";
import { isEnabledProfile, type EnabledProfile, type ServiceContext, type ServiceResult } from "../service";
import { classifyPackCandidates, type DiskProber } from "./classify";
import { discoverPackCandidates } from "./discover";
import {
  isPackAudioMode,
  pairPackFiles,
  resolvePackOutputPaths,
  type PackAudioMode,
  type PlannedPackItem,
  type ResolvedPackAudioMode
} from "./pairing";

export interface PlanPackOptions {
  inputDir: string;
  profile?: EnabledProfile;
  audioMode?: PackAudioMode;
  audioPath?: string;
  myinstantsUrl?: string;
  seed?: number;
  recursive?: boolean;
  maxDepth?: number;
  limit?: number;
  name?: string;
  outputPath?: string;
  outputDir?: string;
  zip?: boolean;
  cropX?: number;
  cropY?: number;
  /** Optional override for ffprobe in unit tests. */
  probeDiskFile?: DiskProber;
  /** Internal flag used by createPack to draw roulette pairs when seed is omitted. */
  resolveMissingRouletteSeed?: boolean;
}

export interface PackPlanPayload extends Record<string, unknown> {
  input_dir: string;
  output_dir: string;
  name: string;
  profile: EnabledProfile;
  audio_mode_requested: PackAudioMode;
  audio_mode_resolved: ResolvedPackAudioMode;
  seed?: number;
  limit: number;
  recursive: boolean;
  max_depth: number;
  crop_x?: number;
  crop_y?: number;
  warnings: string[];
  summary: {
    accepted: number;
    to_export: number;
    failed: number;
    skipped: number;
    truncated: number;
    truncated_depth: number;
  };
  items: PlannedPackItem[];
}

export async function planPack(
  context: ServiceContext,
  options: PlanPackOptions
): Promise<ServiceResult<PackPlanPayload>> {
  const inputDir = resolveUserPath(options.inputDir, "input_dir", context.pathOptions);
  if (!(await isExistingDirectory(inputDir))) {
    throw new CliInputError(`input_dir is not an existing directory: ${inputDir}`);
  }

  const profile: EnabledProfile = options.profile ?? "standard-webp";
  if (!isEnabledProfile(profile)) {
    throw new CliInputError(`Unsupported profile "${profile}".`);
  }

  const audioModeRequested: PackAudioMode = options.audioMode ?? "auto";
  if (!isPackAudioMode(audioModeRequested)) {
    throw new CliInputError(`Unsupported audio_mode "${audioModeRequested}".`);
  }

  const recursive = Boolean(options.recursive);
  const maxDepth = options.maxDepth ?? (recursive ? 4 : 0);
  if (recursive && (!Number.isInteger(maxDepth) || maxDepth < 1 || maxDepth > 8)) {
    throw new CliInputError(`max_depth must be an integer between 1 and 8 (got ${maxDepth}).`);
  }
  const limit = options.limit ?? 30;

  const { packName, outputBaseDir, exactPackDir, exactZipPath } = resolvePackOutputPaths(inputDir, {
    name: options.name,
    outputPath: options.outputPath,
    outputDir: options.outputDir,
    zip: options.zip,
    defaultOutputDir: context.outputDir,
    pathOptions: context.pathOptions
  });

  const safeFolderName = sanitizeExportName(packName) || "pack";
  const plannedOutputDir =
    exactPackDir ?? (await reservePackDirectory(outputBaseDir, safeFolderName));

  await assertOutputOutsideInput(inputDir, plannedOutputDir);
  if (exactZipPath) {
    await assertOutputOutsideInput(inputDir, exactZipPath);
  }

  const discovery = await discoverPackCandidates(inputDir, { recursive, maxDepth });
  const classified = await classifyPackCandidates(discovery.candidates, {
    probeDiskFile: options.probeDiskFile
  });
  const paired = await pairPackFiles({
    files: classified,
    profile,
    audioModeRequested,
    audioPath: options.audioPath,
    myinstantsUrl: options.myinstantsUrl,
    seed: options.seed,
    limit,
    truncatedDepth: discovery.truncatedDepth,
    pathOptions: context.pathOptions,
    resolveMissingRouletteSeed: options.resolveMissingRouletteSeed
  });

  return {
    payload: {
      input_dir: inputDir,
      output_dir: plannedOutputDir,
      name: packName,
      profile,
      audio_mode_requested: paired.audioModeRequested,
      audio_mode_resolved: paired.audioModeResolved,
      ...(paired.seed !== undefined ? { seed: paired.seed } : {}),
      limit,
      recursive,
      max_depth: maxDepth,
      ...(options.cropX !== undefined ? { crop_x: options.cropX } : {}),
      ...(options.cropY !== undefined ? { crop_y: options.cropY } : {}),
      warnings: paired.warnings,
      summary: paired.summary,
      items: paired.items
    }
  };
}
