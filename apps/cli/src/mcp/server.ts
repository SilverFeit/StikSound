import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import packageJson from "../../package.json";
import { CliInputError } from "../errors";
import {
  ENABLED_PROFILES,
  PACK_AUDIO_MODES,
  TEXT_STICKER_STYLES,
  createPack,
  createServiceContext,
  createSoundSticker,
  exportSavedProject,
  planPack,
  probeMedia,
  runDoctor,
  searchMemeGifs,
  searchSounds,
  type ServiceOptions
} from "../service";
import { guarded, jsonResult } from "./results";

export const MCP_INSTRUCTIONS = [
  "StikSound turns an image, GIF, short clip, or rendered text plus a sound into a square video or sticker file, entirely on this machine.",
  "Prompt-only text flow: when the user asks for a text sticker, pass `text` (and optional `text_style`, `text_color`, `background_color`, `transparent_background`) to create_sound_sticker with no `image_path` needed.",
  "Visual source default: if the user did not give a local image, call search_meme_gifs. Use their words as `query`. If they asked for a random meme or did not describe the picture, call it with `random: true` and pass the returned `path` to create_sound_sticker. Do not generate an image or a GIF with an image tool unless the user explicitly asks to draw or generate it with AI. After that explicit ask, save the generated file and pass its absolute path. Never do this to recover from a failed search. Show the GIF title and source page with the sticker.",
  "Sound search: when the user describes a sound instead of giving a local file or URL, call search_sounds first, pick the best matching result's `page_url`, and pass it as `myinstants_url` to create_sound_sticker (prefer `trim: \"loudest\"` if the user did not specify timestamps).",
  "For existing local media, call probe_media on the image to check the crop and on the audio to find the loudest window before create_sound_sticker.",
  "Bulk folder packs: to turn a folder of pictures or clips into stickers, call plan_sticker_pack first and show the counts and resolved pairing to the user. Call create_sticker_pack only after the user agrees, with `confirm: true`. Do not loop create_sound_sticker over a directory; create_sound_sticker remains the tool for one file or for `text`. Default profile is `standard-webp` (if the plan warns that audio files were ignored and the user wants sound, call again with a sound profile and `audio_mode: \"auto\"`). Explain the resolved pairing before confirm: one loose sound is shared by every picture (`shared`); several sounds pair only when the file stem matches in the same folder (`match`); a single picture and a single sound pair even when the names differ; files are never lined up by sort order; sound inside each clip is `embedded`. `roulette` is opt-in only when the user asks for a random soundtrack: with `seed`, the plan shows the pairs; without `seed`, pairs are chosen at export. If the plan's resolved mode is an error, or the user has not agreed to the pairs, do not call create_sticker_pack.",
  "All file paths must be absolute or start with ~/. The server cannot see files attached to the chat, only files on disk.",
  "Outbound network access is restricted to myinstants.com and pinned Tenor API/CDN hosts (tenor.googleapis.com, media.tenor.com, c.tenor.com, media1.tenor.com) over HTTPS; no other host is contacted.",
  "No output is a native WhatsApp sticker pack: this export does not implement that handoff. An MP4 is a video; sending it in a chat does not add a sticker. On Android or iPhone, the user can save it to the gallery and use Stickers → Create → keep the original sound if the account already has the feature. It does not work on WhatsApp Desktop or WhatsApp Web. Always relay the note returned with an export (and pack_dir / pack.json notes for packs)."
].join(" ");

/** Builds the MCP server backed by the shared CLI headless services. */
export function createMcpServer(options: ServiceOptions = {}): McpServer {
  const context = createServiceContext({ ...options, allowRelativePaths: false });
  const server = new McpServer(
    { name: "stiksound", title: "StikSound", version: packageJson.version },
    { instructions: MCP_INSTRUCTIONS }
  );

  server.registerTool(
    "probe_media",
    {
      title: "Inspect a media file",
      description:
        "Reads a local image, GIF, clip, audio file or .stiksound.zip project and reports what StikSound would do with it, without writing anything. " +
        "Images and clips: format, size, transparency, animation, square output size and a crop preview. " +
        "Audio: duration, level, leading silence and the loudest 5 s and 10 s windows.",
      inputSchema: {
        path: z.string().describe("Absolute path (or ~/...) to an image, GIF, short video clip, audio file or .stiksound.zip."),
        crop_x: z.number().min(0).max(1).optional().describe("Preview a horizontal crop anchor (0 to 1)."),
        crop_y: z.number().min(0).max(1).optional().describe("Preview a vertical crop anchor (0 to 1).")
      },
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    (args) =>
      guarded(async () => {
        const result = await probeMedia(context, {
          path: args.path,
          cropX: args.crop_x,
          cropY: args.crop_y,
          includePreview: true
        });
        return jsonResult(result.payload, result.preview);
      })
  );

  server.registerTool(
    "search_sounds",
    {
      title: "Search sounds on MyInstants",
      description:
        "Searches myinstants.com by keyword or sound description and returns matching sound titles and page_url values that can be passed to create_sound_sticker's myinstants_url.",
      inputSchema: {
        query: z.string().min(1).max(120).describe('Sound keywords or description, e.g. "vine boom" or "airhorn".'),
        limit: z.number().int().min(1).max(20).optional().describe("Maximum results to return (1 to 20). Default 5."),
        locale: z
          .string()
          .regex(/^[a-z]{2}(?:-[a-z]{2})?$/i)
          .optional()
          .describe('Optional MyInstants locale path segment, e.g. "en" or "es". Default "en".')
      },
      annotations: { readOnlyHint: true, openWorldHint: true }
    },
    (args) =>
      guarded(async () => {
        const result = await searchSounds(context, {
          query: args.query,
          limit: args.limit,
          locale: args.locale
        });
        return jsonResult(result.payload);
      })
  );

  server.registerTool(
    "create_sound_sticker",
    {
      title: "Create a sound sticker",
      description:
        "Combines an image, GIF, short clip, OR rendered text sticker with an audio fragment of up to 5 or 10 seconds and writes the result to disk locally with FFmpeg. " +
        "Pass either `image_path` (local visual file) or `text` (renders a 512x512 text sticker locally without needing an image file). " +
        "Returns the output path, applied trim and a framing preview. " +
        "The result is a file to share, not an installed WhatsApp sticker; relay the returned note to the user.",
      inputSchema: {
        image_path: z
          .string()
          .optional()
          .describe("Absolute path (or ~/...) to the sticker source: PNG, JPG, WebP, GIF, or short MP4/MOV/WebM clip. Omit when using `text`."),
        text: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe("Text to render directly into a 512x512 sticker (1-200 chars, supports \\n line breaks). Use instead of `image_path`."),
        text_color: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional()
          .describe("Text fill color as #RRGGBB when using `text`. Defaults to high-contrast white/dark."),
        text_style: z
          .enum(TEXT_STICKER_STYLES)
          .optional()
          .describe('Visual style when using `text`: "meme" (default, bold uppercase with outline), "card" (rounded card), or "minimal".'),
        transparent_background: z
          .boolean()
          .optional()
          .describe("When using `text`, render on a transparent background (ideal for video-webm-alpha or standard-webp)."),
        audio_path: z
          .string()
          .optional()
          .describe("Absolute path to a local MP3, WAV, OGG, M4A or AAC file (max 25 MB, 3 minutes). Omit for a video clip to use its own sound."),
        myinstants_url: z
          .string()
          .optional()
          .describe("A myinstants.com instant page (e.g. from search_sounds) or direct /media/sounds/ URL. Use instead of audio_path."),
        start_ms: z.number().int().min(0).optional().describe("Start of the audio fragment in milliseconds. Default 0."),
        end_ms: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("End of the audio fragment in milliseconds. Default: start_ms plus max duration, capped at audio length."),
        trim: z
          .enum(["start", "loudest"])
          .optional()
          .describe('Used only when start_ms and end_ms are omitted. "start" (default) or "loudest".'),
        max_duration_s: z
          .union([z.literal(5), z.literal(10)])
          .optional()
          .describe("Maximum fragment length, 5 or 10 seconds. Default 10."),
        volume: z.number().min(0).max(1).optional().describe("Audio gain from 0 to 1. Default 1."),
        crop_x: z.number().min(0).max(1).optional().describe("Horizontal 1:1 crop anchor: 0 left, 0.5 center, 1 right."),
        crop_y: z.number().min(0).max(1).optional().describe("Vertical 1:1 crop anchor: 0 top, 0.5 center, 1 bottom."),
        background_color: z
          .string()
          .regex(/^(?:#[0-9a-fA-F]{6}|transparent)$/i)
          .optional()
          .describe('#RRGGBB matte/background color (or "transparent" when using `text`). Default #FFFFFF for image MP4 matte, #111827 for text MP4.'),
        profile: z
          .enum(ENABLED_PROFILES)
          .optional()
          .describe("video-mp4 (default), video-webm-alpha, whatsapp-status-mp4, sound-bundle or standard-webp."),
        status_background_path: z
          .string()
          .optional()
          .describe("Absolute path (or ~/...) to background photo when profile is whatsapp-status-mp4."),
        status_x: z.number().min(0).max(1).optional().describe("Horizontal sticker center on 9:16 Status canvas (0..1)."),
        status_y: z.number().min(0).max(1).optional().describe("Vertical sticker center on 9:16 Status canvas (0..1)."),
        status_scale: z.number().min(0.15).max(0.95).optional().describe("Sticker width ratio on 9:16 Status canvas (0.15..0.95)."),
        status_rotation: z.number().min(-180).max(180).optional().describe("Sticker rotation in degrees (-180..180)."),
        name: z.string().max(80).optional().describe("Project name; output filename derives from it."),
        output_dir: z
          .string()
          .optional()
          .describe("Absolute output folder. Default ~/Downloads/StikSound. Existing files are never overwritten."),
        save_project: z.boolean().optional().describe("Also save an editable .stiksound.zip project."),
        copy_to_clipboard: z.boolean().optional().describe("Copy the exported file to the system clipboard.")
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
    },
    (args) =>
      guarded(async () => {
        const result = await createSoundSticker(context, {
          imagePath: args.image_path,
          text: args.text,
          textColor: args.text_color,
          textStyle: args.text_style,
          transparentBackground: args.transparent_background,
          audioPath: args.audio_path,
          myinstantsUrl: args.myinstants_url,
          startMs: args.start_ms,
          endMs: args.end_ms,
          trim: args.trim,
          maxDurationS: args.max_duration_s,
          volume: args.volume,
          cropX: args.crop_x,
          cropY: args.crop_y,
          backgroundColor: args.background_color,
          profile: args.profile,
          statusBackgroundPath: args.status_background_path,
          statusX: args.status_x,
          statusY: args.status_y,
          statusScale: args.status_scale,
          statusRotation: args.status_rotation,
          name: args.name,
          outputDir: args.output_dir,
          saveProject: args.save_project,
          copyToClipboard: args.copy_to_clipboard,
          includePreview: true
        });
        return jsonResult(result.payload, result.preview);
      })
  );

  server.registerTool(
    "check_environment",
    {
      title: "Check local StikSound environment",
      description:
        "Checks FFmpeg, ffprobe, H.264/AAC/VP9/Opus encoders, WebP WASM encoder, and the text-sticker renderer so you know which export profiles are ready.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    () =>
      guarded(async () => {
        const report = await runDoctor(context);
        return jsonResult(report as unknown as Record<string, unknown>);
      })
  );

  server.registerTool(
    "export_project",
    {
      title: "Export a saved project",
      description:
        "Opens a .stiksound.zip project, validates it, and exports it again with its stored crop and trim, optionally with another profile.",
      inputSchema: {
        project_path: z.string().describe("Absolute path (or ~/...) to a .stiksound.zip project."),
        profile: z.enum(ENABLED_PROFILES).optional().describe("Export profile. Default: the one stored in the project."),
        status_background_path: z
          .string()
          .optional()
          .describe("Absolute path (or ~/...) to background photo when exporting as whatsapp-status-mp4."),
        status_x: z.number().min(0).max(1).optional().describe("Horizontal sticker center on 9:16 Status canvas (0..1)."),
        status_y: z.number().min(0).max(1).optional().describe("Vertical sticker center on 9:16 Status canvas (0..1)."),
        status_scale: z.number().min(0.15).max(0.95).optional().describe("Sticker width ratio on 9:16 Status canvas (0.15..0.95)."),
        status_rotation: z.number().min(-180).max(180).optional().describe("Sticker rotation in degrees (-180..180)."),
        max_duration_s: z
          .union([z.literal(5), z.literal(10)])
          .optional()
          .describe("Maximum fragment length used to validate the stored trim. Default 10."),
        output_dir: z.string().optional().describe("Absolute output folder. Default ~/Downloads/StikSound."),
        copy_to_clipboard: z.boolean().optional().describe("Copy the exported file to the system clipboard.")
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
    },
    (args) =>
      guarded(async () => {
        const result = await exportSavedProject(context, {
          projectPath: args.project_path,
          profile: args.profile,
          statusBackgroundPath: args.status_background_path,
          statusX: args.status_x,
          statusY: args.status_y,
          statusScale: args.status_scale,
          statusRotation: args.status_rotation,
          maxDurationS: args.max_duration_s,
          outputDir: args.output_dir,
          copyToClipboard: args.copy_to_clipboard,
          includePreview: true
        });
        return jsonResult(result.payload, result.preview);
      })
  );

  server.registerTool(
    "search_meme_gifs",
    {
      title: "Search meme GIFs on Tenor",
      description:
        "Searches Tenor's free GIF catalog for reaction or meme GIFs. Use `pick: \"list\"` (default) to list candidates without writing files, or `pick: \"one\"` / `random: true` to download a verified GIF locally and return its absolute `path` for create_sound_sticker.",
      inputSchema: {
        query: z
          .string()
          .min(1)
          .max(80)
          .optional()
          .describe('Reaction or meme words (1-80 chars). Omit only when `random` is true.'),
        random: z
          .boolean()
          .optional()
          .describe("Default false. When true and query is omitted, picks a random meme GIF from featured hits."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(10)
          .optional()
          .describe("Maximum results to return (1 to 10, default 5). Ignored when pick is \"one\"."),
        pick: z
          .enum(["list", "one"])
          .optional()
          .describe('"list" (default) returns candidates; "one" downloads a single GIF locally and returns its path. random: true defaults pick to "one".'),
        save_dir: z
          .string()
          .optional()
          .describe("Absolute directory or ~/... for the downloaded GIF. Default ~/Downloads/StikSound/sources.")
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true }
    },
    (args) =>
      guarded(async () => {
        const result = await searchMemeGifs(context, {
          query: args.query,
          random: args.random,
          limit: args.limit,
          pick: args.pick,
          saveDir: args.save_dir
        });
        return jsonResult(result.payload);
      })
  );

  server.registerTool(
    "plan_sticker_pack",
    {
      title: "Plan a bulk sticker pack from a folder",
      description:
        "Read-only dry run for a directory of images, GIFs, video clips, and optional audio files. Classifies files by header/ffprobe and shows the exact resolved pairing mode and item actions without writing anything.",
      inputSchema: {
        input_dir: z.string().describe("Absolute path or ~/... to an existing input directory."),
        profile: z.enum(ENABLED_PROFILES).optional().describe("Default standard-webp."),
        audio_mode: z
          .enum(PACK_AUDIO_MODES)
          .optional()
          .describe('auto (default), none, shared, match, embedded, or roulette (only when the user asks for random pairing).'),
        seed: z
          .number()
          .int()
          .min(0)
          .max(0xffffffff)
          .optional()
          .describe("Optional deterministic uint32 seed (only with roulette)."),
        audio_path: z.string().optional().describe("Absolute path to a shared audio file (forces shared)."),
        myinstants_url: z
          .string()
          .optional()
          .describe("Shared MyInstants URL (forces shared; mutually exclusive with audio_path)."),
        recursive: z.boolean().optional().describe("Walk subdirectories (default false)."),
        max_depth: z.number().int().min(1).max(8).optional().describe("Maximum recursion depth (default 4, 1-8)."),
        limit: z.number().int().min(1).max(60).optional().describe("Maximum accepted visuals (default 30, 1-60)."),
        crop_x: z.number().min(0).max(1).optional().describe("Planned horizontal crop anchor (0 to 1)."),
        crop_y: z.number().min(0).max(1).optional().describe("Planned vertical crop anchor (0 to 1).")
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
    },
    (args) =>
      guarded(async () => {
        const result = await planPack(context, {
          inputDir: args.input_dir,
          profile: args.profile,
          audioMode: args.audio_mode,
          seed: args.seed,
          audioPath: args.audio_path,
          myinstantsUrl: args.myinstants_url,
          recursive: args.recursive,
          maxDepth: args.max_depth,
          limit: args.limit,
          cropX: args.crop_x,
          cropY: args.crop_y
        });
        return jsonResult(result.payload);
      })
  );

  server.registerTool(
    "create_sticker_pack",
    {
      title: "Create a bulk sticker pack from a folder",
      description:
        "Exports all planned visuals in a directory into a local sticker pack folder + pack.json (and optional .stikpack.zip). Requires confirm: true after calling plan_sticker_pack and getting user agreement.",
      inputSchema: {
        input_dir: z.string().describe("Absolute path or ~/... to an existing input directory."),
        profile: z.enum(ENABLED_PROFILES).optional().describe("Default standard-webp."),
        audio_mode: z.enum(PACK_AUDIO_MODES).optional().describe("auto (default), none, shared, match, embedded, or roulette."),
        seed: z.number().int().min(0).max(0xffffffff).optional().describe("Optional deterministic uint32 seed (only with roulette)."),
        audio_path: z.string().optional().describe("Absolute path to a shared audio file."),
        myinstants_url: z.string().optional().describe("Shared MyInstants URL (mutually exclusive with audio_path)."),
        recursive: z.boolean().optional().describe("Walk subdirectories (default false)."),
        max_depth: z.number().int().min(1).max(8).optional().describe("Maximum recursion depth (default 4, 1-8)."),
        limit: z.number().int().min(1).max(60).optional().describe("Maximum accepted visuals (default 30, 1-60)."),
        crop_x: z.number().min(0).max(1).optional().describe("Horizontal 1:1 crop anchor (0 to 1)."),
        crop_y: z.number().min(0).max(1).optional().describe("Vertical 1:1 crop anchor (0 to 1)."),
        name: z.string().max(80).optional().describe("Pack name (default: input directory base name)."),
        output_dir: z.string().optional().describe("Absolute parent directory or ~/... (default ~/Downloads/StikSound)."),
        start_ms: z.number().int().min(0).optional().describe("Start of audio fragment in ms."),
        end_ms: z.number().int().min(1).optional().describe("End of audio fragment in ms."),
        trim: z.enum(["start", "loudest"]).optional().describe('Auto-trim strategy when start_ms/end_ms are omitted.'),
        max_duration_s: z.union([z.literal(5), z.literal(10)]).optional().describe("Maximum duration 5 or 10 seconds (default 10)."),
        volume: z.number().min(0).max(1).optional().describe("Audio gain (0 to 1)."),
        background_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().describe("#RRGGBB matte for sound profiles."),
        save_projects: z.boolean().optional().describe("Also save .stiksound.zip projects inside projects/ (default false)."),
        zip: z.boolean().optional().describe("Also write <name>.stikpack.zip next to the pack folder (default false)."),
        fail_fast: z.boolean().optional().describe("Stop scheduling new items after the first item failure (default false)."),
        confirm: z
          .boolean()
          .describe("Must be true. Call plan_sticker_pack first and ask the user to confirm before passing confirm: true.")
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
    },
    (args) =>
      guarded(async () => {
        if (args.confirm !== true) {
          throw new CliInputError(
            "Call plan_sticker_pack first, show the resolved plan and pairing to the user, and call create_sticker_pack again with confirm: true after they agree."
          );
        }
        const result = await createPack(context, {
          inputDir: args.input_dir,
          profile: args.profile,
          audioMode: args.audio_mode,
          seed: args.seed,
          audioPath: args.audio_path,
          myinstantsUrl: args.myinstants_url,
          recursive: args.recursive,
          maxDepth: args.max_depth,
          limit: args.limit,
          cropX: args.crop_x,
          cropY: args.crop_y,
          name: args.name,
          outputDir: args.output_dir,
          startMs: args.start_ms,
          endMs: args.end_ms,
          trim: args.trim,
          maxDurationS: args.max_duration_s,
          volume: args.volume,
          backgroundColor: args.background_color,
          saveProjects: args.save_projects,
          zip: args.zip,
          failFast: args.fail_fast
        });
        return jsonResult(result.payload);
      })
  );

  return server;
}

/** Connects the MCP server over stdio. Stdout is reserved for MCP JSON-RPC messages. */
export async function runMcpStdio(options: ServiceOptions = {}): Promise<void> {
  const server = createMcpServer(options);
  await server.connect(new StdioServerTransport());
}
