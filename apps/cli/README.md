# StikSound CLI

A headless, cross-platform CLI (macOS, Windows, and Linux) for creating StikSound sound stickers from the terminal, with an optional built-in MCP server mode (`stiksound mcp`).

It reuses `@stiksound/core` and `@stiksound/providers` directly without modifying or adding dependencies to the Desktop, Chrome Extension, or Web GUI builds.

> **WhatsApp compatibility note:** The exported MP4 is a video. Sending it in a chat sends a normal video and does not add a sticker. On an Android phone or iPhone whose account already has the feature, save it to the gallery, then in WhatsApp use *Stickers → Create → pick the video → keep the original sound*. It does not work on WhatsApp Desktop or WhatsApp Web. If the sound button is missing, the account does not have the feature yet. WebM stays a video and is not added to the sticker tray. The native sound-pack API exists for installed sticker apps; this export does not implement that handoff.

## What the CLI does not do

- **No local library:** the CLI writes directly to `--output` / `--output-dir` and does not manage the GUI library (`IndexedDB` / `library/`).
- **No camera or microphone capture:** pass local media files (or MyInstants URLs).
- **No Instagram or TikTok URLs:** social video import is exclusive to the Desktop 2.0 app.
- **No `animated-webp` or `native-sound-sticker`:** enabled CLI export profiles are `video-mp4`, `video-webm-alpha`, `whatsapp-status-mp4`, `sound-bundle`, and `standard-webp`.

## Requirements

- **Node.js 22+**
- **FFmpeg** (`ffmpeg` and `ffprobe`) installed and available on `PATH` (or pointed to via `STIKSOUND_FFMPEG` / `STIKSOUND_FFPROBE`).
  - macOS: `brew install ffmpeg`
  - Debian / Ubuntu: `sudo apt install ffmpeg`
  - Windows: `winget install Gyan.FFmpeg`

Static WebP encoding uses libwebp compiled to WebAssembly (`@jsquash/webp`), so FFmpeg does not need `libwebp`.

## Build and run

From the repository root:

```bash
npm install
npm run build --workspace=@stiksound/cli
node apps/cli/dist/cli.mjs --help
```

Or install from a GitHub Release archive (`StikSound-<version>-cli.zip`): extract it and run `bin/stiksound` (macOS / Linux) or `bin\stiksound.cmd` (Windows), or add `bin/` to your `PATH`.

## Commands

### `stiksound doctor`

Checks Node, FFmpeg, ffprobe, available encoders (H.264, AAC, VP9, Opus), and the WebP WASM encoder:

```bash
stiksound doctor
stiksound doctor --json
```

### `stiksound probe <file>`

Inspects an image, GIF, short video clip, audio file, or `.stiksound.zip` project without modifying anything.

```bash
stiksound probe ./cat.png
stiksound probe ./cat.png --crop-x 0.2 --preview ./crop-preview.webp
stiksound probe ./sound.mp3 --json
stiksound probe ./saved.stiksound.zip
```

### `stiksound search <query>`

Searches MyInstants by keyword or description under the strict HTTPS `myinstants.com` allowlist:

```bash
stiksound search "vine boom"
stiksound search "airhorn" --limit 5 --locale en --json
```

### `stiksound create (<image> | --text <text>) [options]`

Creates a sticker from a local image (`PNG`, `JPG`, `WebP`, `GIF`), short video clip (`MP4`, `MOV`, `WebM`), or rendered text (`--text`) plus a local audio file (`MP3`, `WAV`, `OGG`, `M4A`, `AAC`) or a `myinstants.com` URL.

```bash
# Default 10s MP4 in ~/Downloads/StikSound
stiksound create cat.png -a boom.mp3

# Text-only sticker + MyInstants sound (no image file required)
stiksound create --text "LITERALMENTE YO" -u "https://www.myinstants.com/en/instant/vine-boom-sound-70972/" --trim loudest

# Transparent text sticker as WebP (no audio)
stiksound create --text "NO PUEDE SER" --text-style meme --transparent --profile standard-webp -o caption.webp

# Pick the loudest 5s window automatically and write to a specific file
stiksound create cat.png -a song.mp3 --trim loudest -d 5 -o ./out/cat-5s.mp4

# Explicit trim using ms, seconds, or mm:ss + custom crop and MP4 matte color
stiksound create cat.png -a song.mp3 --start 0:12.5 --end 17.5s --crop-x 0.2 --matte "#111111"

# Download audio directly from MyInstants (strict HTTPS allowlist + private IP protection)
stiksound create cat.png -u "https://www.myinstants.com/en/instant/vine-boom-sound-70972/"

# Transparent WebM (VP9 + Opus)
stiksound create cat.png -a boom.mp3 --profile video-webm-alpha

# Vertical 9:16 WhatsApp Status MP4 (photo background + placed sound sticker, 5s default)
stiksound create cat.png -a boom.mp3 --profile whatsapp-status-mp4 --status-bg photo.jpg --status-x 0.5 --status-y 0.55 --status-scale 0.6

# Portable sound bundle (sticker.webp + sound.ogg + manifest.json) + editable project
stiksound create cat.png -a boom.mp3 --profile sound-bundle --save-project

# Static 512px WebP sticker (<= 100 KB, no audio)
stiksound create cat.png --profile standard-webp -o cat.webp

# Machine-readable JSON output for scripts
stiksound create cat.png -a boom.mp3 --json
```

Key flags:

| Flag | Default | Description |
| --- | --- | --- |
| `-t, --text <text>` | | Render a 512x512 text sticker directly (alternative to `<image>`) |
| `--text-color <#RRGGBB>` | auto | Text fill color when using `--text` |
| `--text-style <style>` | `meme` | `meme`, `card`, or `minimal` when using `--text` |
| `--transparent` | `false` | Transparent background for `--text` stickers |
| `-a, --audio <path>` | | Local audio file (max 25 MB / 3 min) |
| `-u, --url <url>` | | MyInstants instant page or `/media/sounds/` HTTPS URL |
| `--start <time>`, `--end <time>` | `0` .. max | Trim range (`1500`, `1500ms`, `1.5s`, `0:05`) |
| `--trim <start\|loudest>` | `start` | Auto-trim strategy when `--start`/`--end` are omitted |
| `-d, --max-duration <5\|10>` | `10` | Maximum fragment duration in seconds |
| `--volume <0..1>` | `1` | Audio gain |
| `--crop-x <0..1>`, `--crop-y <0..1>` | `0.5` | Square crop anchor |
| `--matte, --bg <#RRGGBB>` | `#FFFFFF` | Background color behind transparency in MP4 |
| `-p, --profile <profile>` | `video-mp4` | `video-mp4`, `video-webm-alpha`, `whatsapp-status-mp4`, `sound-bundle`, `standard-webp` |
| `--status-bg <path>` | | Background photo path when using `whatsapp-status-mp4` |
| `--status-x <0..1>`, `--status-y <0..1>` | `0.5` | Normalized sticker center on the `9:16` Status canvas |
| `--status-scale <0.15..0.95>` | `0.55` | Sticker width ratio on the `9:16` Status canvas |
| `--status-rotation <-180..180>` | `0` | Sticker rotation in degrees on the `9:16` Status canvas |
| `-n, --name <name>` | image name | Project and output base name |
| `-o, --output <path>` | | Explicit destination file or directory (refuses overwrite without `--force`) |
| `--output-dir <dir>` | `~/Downloads/StikSound` | Destination folder (auto-suffixes `-2`, `-3`, ...; never overwrites) |
| `-f, --force` | `false` | Overwrite destination file when using `--output <file>` |
| `--save-project [path]` | `false` | Also write an editable `.stiksound.zip` |
| `--copy` | `false` | Copy exported file to the system clipboard (macOS, Windows, Linux Wayland/X11) |
| `--json` | `false` | Print structured JSON output to stdout |

### `stiksound export <project.stiksound.zip> [options]`

Reopens a saved `.stiksound.zip` project and exports it again, optionally changing `--profile`, `--start`, `--end`, `--volume`, `--crop-x`, `--crop-y`, `--matte`, or `--name`.

```bash
stiksound export ./cat.stiksound.zip --profile video-webm-alpha -o ./cat.webm
```

### `stiksound pack <dir> [options]`

Converts a folder of static images (`PNG`, `JPG`, `WebP`), animated `GIF`s, or short clips (`MP4`, `MOV`, `WebM`) into one local sticker pack folder containing exported stickers and a `pack.json` manifest (`schema_version: 1`, `whatsapp_sample_min_stickers: 3`). Optionally packages a `.stikpack.zip` with `--zip`.

> **Static WebP limitation in CLI:** `standard-webp` only accepts static images (`PNG`, `JPG`, `WebP`); animated GIFs or videos require `video-mp4`, `video-webm-alpha`, or `sound-bundle`. Partial failures are recorded in `pack.json` while valid siblings keep exporting (unless `--fail-fast` is passed); `stiksound pack` exits `1` when one or more items fail.

Audio pairing modes (`--audio-mode`):
- `auto` (default): in `standard-webp`, exports without audio and warns if audio files were skipped; in sound profiles, resolves per folder:
  - 1 loose audio + visuals -> `shared`
  - stem matches (exact NFC lowercase stem) -> `match` (plus one remaining loose audio shared onto unmatched visuals)
  - MP4/MOV/WebM clips with internal audio tracks -> `embedded`
- `none`: export without audio
- `shared`: apply one folder audio (or explicit `-a <path>` / `-u <myinstants-url>`) to every visual
- `match`: require an exact unique stem match (`cat.png` + `cat.mp3`)
- `embedded`: extract audio from video clips (`.mp4`, `.mov`, `.webm`)
- `roulette`: assign sounds from the folder deterministically with `--seed <uint32>` (or a random generated seed)

```bash
# Dry-run inspection before exporting
stiksound pack ./memes --dry-run

# Sound sticker pack pairing local files by stem / single shared audio + archive
stiksound pack ./memes --profile video-mp4 --audio-mode auto --zip

# Shared MyInstants audio (downloaded once per run) + save editable .stiksound.zip projects
stiksound pack ./memes --profile video-mp4 -u "https://www.myinstants.com/en/instant/vine-boom-sound-70972/" --save-projects

# Reproducible random soundtrack across folder audio files
stiksound pack ./memes --profile video-mp4 --audio-mode roulette --seed 42
```

### `stiksound mcp` (optional MCP server)

Starts a local Model Context Protocol (MCP) server over stdio exposing `search_sounds`, `search_meme_gifs`, `probe_media`, `create_sound_sticker`, `export_project`, `plan_sticker_pack`, `create_sticker_pack`, and `check_environment`. The MCP SDK is only loaded when this subcommand is invoked.

- **GIF-first media workflow:** when no local image is given (and not using text-only `--text`), the server instructs clients to search meme GIFs with `search_meme_gifs` (powered by Tenor v2) instead of AI image generation unless the user explicitly asks to draw or generate artwork.
- **Bulk pack confirmation gate:** clients call `plan_sticker_pack` (read-only) first, present the resolved pairing and counts, and pass `confirm: true` to `create_sticker_pack` only after user approval.

With a single prompt (for example *"Make a sticker that says 'LITERALMENTE YO' with a vine boom sound"*), an MCP client can call `search_sounds` to find the MyInstants URL and then `create_sound_sticker` with `text` + `myinstants_url` without needing any pre-existing files on disk.

Print ready-to-use client configuration snippets (Claude Code, Claude Desktop, Cursor, Codex):

```bash
stiksound mcp --print-config
```

Or start directly as a stdio MCP server:

```bash
stiksound mcp [--output-dir /path/to/output]
```

In MCP mode, all file paths must be absolute or start with `~/`.

#### Client setup locations

Replace `/ABSOLUTE/PATH/stiksound-cli/cli.mjs` with the path where you extracted `StikSound-<version>-cli.zip` (or `apps/cli/dist/cli.mjs` when built from source).

- **Standard `mcpServers` JSON** (`Claude Desktop`, `Gemini CLI`, `Antigravity`, `Cursor`, `Windsurf`):

  ```json
  {
    "mcpServers": {
      "stiksound": {
        "command": "node",
        "args": ["/ABSOLUTE/PATH/stiksound-cli/cli.mjs", "mcp"]
      }
    }
  }
  ```

  - **Claude Desktop:** `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows), then restart Claude Desktop.
  - **Gemini CLI:** `~/.gemini/settings.json`, or run `gemini mcp add stiksound node "/ABSOLUTE/PATH/stiksound-cli/cli.mjs" mcp`.
  - **Google Antigravity:** `~/.gemini/antigravity/mcp_config.json`.
  - **Cursor:** `~/.cursor/mcp.json` or `.cursor/mcp.json`.
  - **Windsurf:** `~/.codeium/windsurf/mcp_config.json`.
- **Claude Code:**

  ```bash
  claude mcp add stiksound --scope user -- node "/ABSOLUTE/PATH/stiksound-cli/cli.mjs" mcp
  ```

- **OpenAI Codex CLI** (`~/.codex/config.toml`):

  ```toml
  [mcp_servers.stiksound]
  command = "node"
  args = ["/ABSOLUTE/PATH/stiksound-cli/cli.mjs", "mcp"]
  ```

  Or: `codex mcp add stiksound -- node "/ABSOLUTE/PATH/stiksound-cli/cli.mjs" mcp`.

  > **Note on ChatGPT web/desktop connectors:** ChatGPT cloud MCP connectors only support remote HTTPS endpoints (Streamable HTTP/SSE) and cannot launch local `stdio` processes directly. Use **Codex CLI**, **VS Code / GitHub Copilot**, or **Cursor** for local stdio MCP.

- **VS Code / GitHub Copilot** (`.vscode/mcp.json`):

  ```json
  {
    "servers": {
      "stiksound": {
        "type": "stdio",
        "command": "node",
        "args": ["/ABSOLUTE/PATH/stiksound-cli/cli.mjs", "mcp"]
      }
    }
  }
  ```

## Environment variables

| Variable | Description |
| --- | --- |
| `STIKSOUND_FFMPEG` | Explicit path to `ffmpeg` (implies sibling `ffprobe` unless `STIKSOUND_FFPROBE` is set) |
| `STIKSOUND_FFPROBE` | Explicit path to `ffprobe` |
| `STIKSOUND_TENOR_KEY` | Google Tenor v2 API key required by `search_meme_gifs` (optional otherwise; existing tools work without it) |

## Security and privacy

- All media processing runs locally on your machine.
- Outbound network access is restricted to `myinstants.com` (`MyInstantsProvider`) and pinned Tenor API/CDN hosts (`tenor.googleapis.com`, `media.tenor.com`, `c.tenor.com`, `media1.tenor.com`, max 2 redirects, 20 s limits) over HTTPS, with pre-connection validation rejecting disallowed hosts and loopback/private/link-local/reserved IP addresses.
- FFmpeg and clipboard utilities are always invoked with argument arrays (`shell: false`), never interpolated into a shell command string.
