<div align="center">

<img src="docs/assets/app-icon.svg" alt="StikSound App Icon" width="120" height="120" />

# StikSound

**Create local stickers from a square still, GIF, or (where supported) a short video clip or camera take paired with up to 5 or 10 seconds of audio — plus desktop-only public Instagram/TikTok import and animated WebP in StikSound 2.0, and CLI text stickers, bulk packs, and MCP.**

[![Use on the Web](https://img.shields.io/badge/Use%20on%20the%20Web-GitHub%20Pages-0ea5e9?style=for-the-badge&logo=githubpages&logoColor=white)](https://silverfeit.github.io/StikSound/)
[![Download](https://img.shields.io/github/v/release/SilverFeit/StikSound?style=for-the-badge&label=Download&color=25D366)](https://github.com/SilverFeit/StikSound/releases/latest)

[![Platforms](https://img.shields.io/badge/Platforms-Web%20%7C%20Windows%20%7C%20macOS%20%7C%20Chrome%20%7C%20CLI%20%26%20MCP-25D366?style=flat-square)](#web-vs-install)
[![Local Processing](https://img.shields.io/badge/Processing-100%25%20local-10b981?style=flat-square)](#privacy)
[![License](https://img.shields.io/badge/License-MIT%20OR%20Apache--2.0-6366f1?style=flat-square)](LICENSE-MIT)

[**Use on the Web**](https://silverfeit.github.io/StikSound/) · [**Download**](https://github.com/SilverFeit/StikSound/releases/latest) · [**Library**](#library) · [**CLI & MCP**](#cli-and-mcp) · [**Step-by-step guide**](#step-by-step-classic-sticker) · [**How it works**](#how-it-works) · [**Development**](#development)

**🌐 Idioma / Language / Idioma:** [**🇪🇸 Español (Principal)**](README.md) · **🇺🇸 English** · [**🇧🇷 Português**](README.pt.md)

</div>

---

## Web vs. install

You can use **StikSound directly in your browser** with zero installation (PC, Android, and iPhone as a PWA), load the Chrome extension (toolbar popup, Chrome side panel, and full editor tab `editor.html`), install **StikSound 2.0** on Windows/macOS, or automate batches with the CLI/MCP. All GUI surfaces store saved assets in an **opt-in local library** (IndexedDB in the browser/extension; on-disk `library/` folder on desktop), while the **2.0 video editor** with zoom, frame step, public Instagram/TikTok links, and animated WebP export is exclusive to the desktop app.

> [!IMPORTANT]
> **Web version ([silverfeit.github.io/StikSound](https://silverfeit.github.io/StikSound/)) and MyInstants links:** because of browser CORS security rules, MyInstants blocks direct downloads from static web pages. On the web, upload a downloaded audio file (`MP3`, `WAV`, `M4A`, `OGG`, `AAC`), record with your microphone, or extract audio from a short local video. To paste direct MyInstants URLs, install the [Desktop app or Chrome Extension](https://github.com/SilverFeit/StikSound/releases/latest).

| Capability | Web (GitHub Pages / PWA) | Chrome extension | Desktop 2.0 | CLI / MCP |
| --- | --- | --- | --- | --- |
| Install | None ([silverfeit.github.io/StikSound](https://silverfeit.github.io/StikSound/)) | Unpacked `StikSound-*-chrome-extension.zip` | Windows and macOS installers from Releases | `StikSound-*-cli.zip`, Node.js 22+, FFmpeg on `PATH` |
| Processing | On device | On device | On device | On device |
| PNG, JPG, WebP still, GIF | Yes | Yes | Yes | Yes |
| Local video as a sticker source (`mp4`, `mov`, `m4v`, `webm`) | Yes, classic web engine. Not the FFmpeg editor | No. `videoStickers` is not enabled | Yes, FFmpeg ephemeral job | Yes, as `create` and `pack` input |
| Camera photo and camera video | Yes | No. No camera bridge | Yes | No |
| Microphone | Yes. Recording stops at 30 s; the editor still trims to 5 s or 10 s | Yes, same 30 s cap | Yes, same 30 s cap | No. Audio files only |
| Paste a MyInstants URL | No. Browser CORS. User downloads the file first | Yes | Yes | Yes |
| Public Instagram or TikTok URL | No | No | Yes. Optional pinned `yt-dlp`, explicit install, SHA-256, no cookies | No |
| `5s \| 10s` export window (default 10 s) | Yes | Yes | Yes | Yes (`-d`) |
| Transparent WebM (VP9 + alpha) | No. Web forces `transparentVideo: false` and exports MP4 | Yes, when the browser encoder supports it | Yes | Yes (`video-webm-alpha`) |
| MP4 with a solid matte | Yes | Yes | Yes | Yes |
| Static WebP, no audio, `<= 100 KiB`, 512 px | Yes | Yes | Yes | Yes (`standard-webp`) |
| Animated WebP, no audio, `512×512`, `<= 500 KiB` | No | No | Yes. GIF path and the video editor | No. Not in `ENABLED_PROFILES` |
| Text sticker (`--text`) and bulk packs (`pack`) | No | No | No | Yes |
| Sound bundle / `.stiksound.zip` project | Yes | Yes | Yes | Yes |
| Local library | Yes. IndexedDB after consent | Yes. IndexedDB after consent | Yes. App data folder `library/` after consent | No |
| MCP stdio server | No | No | No | Yes. Eight tools |
| Copy video to the clipboard | Best-effort. Phones use the share sheet | Best-effort | Yes, native clipboard command | `--copy` |
| FFmpeg required | No | No | Yes for the video editor and animated WebP. Windows installers ship pinned LGPL shared binaries. macOS uses system FFmpeg or `STIKSOUND_FFMPEG` | Yes |
| `yt-dlp` required | No | No | Only if the user imports a social URL. Never bundled | No |

---

## What it does

StikSound packs four 100% local workflows into one project model:

- **Classic sound stickers (`5s | 10s`):** combine a square still (`PNG` with alpha, `JPG`, `WebP`, or animated `GIF`) or a short clip where supported with local audio (`MP3`, `WAV`, `OGG`, `M4A`, `AAC`), microphone recording (up to 30 s before trimming), or a MyInstants URL (extension, desktop, and CLI).
- **Desktop 2.0 video editor:** import local clips (`MP4`, `MOV`, `M4V`, `WebM`), camera recordings, or public **Instagram** (Reels, videos, and public photo posts) and **TikTok** links; frame `1:1` with `1.0×–4.0×` zoom, trim frame-by-frame, pick **Original**, **Replace** (with offset), or **Mute** audio, and export **animated WebP**, **MP4**, or **transparent WebM**.
- **Local library and `.stiksound.zip` projects:** keep reusable stickers and sounds on-device after consent, organize them into collections, and save portable editable projects.
- **Headless CLI and local MCP server:** render text stickers (`--text`), batch-convert folders into sticker packs (`stiksound pack`), and connect AI clients over `stdio` with eight local tools.
- **9 UI languages:** `ES`, `EN`, `PT`, `FR`, `DE`, `IT`, `RU`, `ZH`, and `AR`, selectable from `⋯`.

> [!WARNING]
> **WhatsApp compatibility (do not mix up the formats):**
> - **MP4 sound sticker:** today, importing the MP4 as a sound sticker **only works directly on Android with WhatsApp Beta** (*Stickers → Create → pick MP4 from gallery*), and only if Meta has enabled that account. **It does not work on WhatsApp Desktop, WhatsApp Web, or iPhone (iOS).** Pasting or sending the MP4 in a chat always sends a regular video.
> - **Animated WebP (Desktop):** a **silent** animated sticker file (`512×512`, `<= 500 KiB`) matching WhatsApp sticker limits. It does not carry audio.
> - **Static WebP:** still image with no audio (`<= 100 KiB`).
> - **`.stiksound.zip` / `sound-bundle`:** contains `sticker.webp` + `sound.ogg` (Opus, 48 kHz, mono, 64 kbps) + `manifest.json`. WhatsApp does not treat that ZIP as one combined sound sticker.
> - **`native-sound-sticker`:** remains disabled because WhatsApp has no public API for native sound stickers.

---

## Step-by-step: classic sticker

1. **Load the sticker:** paste with `Ctrl + V` / `Cmd + V`, drag a file onto the drop zone, or click to select a `PNG`, `JPG`, `WebP`, or `GIF`. StikSound sniffs the raw header bytes to verify format, dimensions, alpha channel, and whether a GIF is animated.
2. **Frame `1:1`:** non-square images get an automatic centered `1:1` crop. On desktop hover over the image **without clicking** to pan; on touch devices drag inside the viewer. Output never upscales beyond the short edge, capped at `512 × 512 px` with even dimensions.
3. **Add audio:** drop an audio file (`MP3`, `WAV`, `OGG`, `M4A`, `AAC`), pick a file, record with your microphone (auto-stops at 30 s so you can trim down to `5s` or `10s`), or paste a valid MyInstants URL (extension or desktop).
4. **Trim the window (`5s | 10s`):** the bottom bar renders the waveform (1024 peak buckets). For an animated GIF, the shortest allowed trim is **one full GIF loop** (never below `100 ms` and never above the active `5 s` or `10 s` cap).
5. **Choose transparent or solid matte:** where WebM VP9 alpha is enabled (extension, desktop, and CLI; the web app forces `transparentVideo: false` and exports MP4), pick **Transparent** or a solid matte color for MP4.
6. **Preview, copy, or download:**
   - `➔` renders the compatible export and attempts a clipboard copy (touch devices invoke `navigator.share` when file sharing is supported; desktop uses native clipboard copy).
   - `⬇` downloads the chosen format (`MP4`, `WebM`, `ZIP`, or `WebP`).
   - `✕` resets the workspace.

---

## Step-by-step: video, camera, and social links (Desktop 2.0)

The full video editor activates only when `shell.socialVideo` is available in **Desktop 2.0**:

- **Supported sources:** local video (`MP4`, `MOV`, `M4V`, `WebM`), OS drag-and-drop (path import; the file stays on disk), live camera recording, or a public HTTPS link from **Instagram** (Reels, videos, or public photo posts) and **TikTok**.
  - *Platform note:* the **web app** (`videoStickers: true`) supports short local videos and camera capture through the classic `WebMediaEngine`, but **does not** get this FFmpeg editor (Original/Replace/Mute, zoom, frame step), social URLs, or animated WebP. The **Chrome extension** has neither camera capture nor video sticker import.
- **`1:1` crop with zoom:** zoom from `1.0×` to `4.0×`, pan, center, or reset.
- **Timeline trim and frame step:** scrub within the source clip (up to 3 minutes) and step previous/next frame to nail the start of your `5 s` or `10 s` export window.
- **Audio modes:**
  - **Original:** keep the video's own audio track.
  - **Replace:** attach a local audio file, microphone take, or MyInstants clip and adjust an **offset** relative to the video.
  - **Mute:** export without an audio track (never fabricates a silent audio track when none exists).
- **Ephemeral per-job cache:** the source video lives in an isolated per-job workspace on disk and is deleted on cancel, reset, or quit. It is never stored inside `.stiksound.zip`.
- **Export:** export **animated WebP** (`512×512`, `<= 500 KiB`, silent), **MP4**, or **transparent WebM**.

---

## Library

StikSound includes an optional local library so you can reuse stickers, GIFs, videos, and audio clips without re-importing them:

- **Consent-first:** opening **Library** for the first time asks before creating storage. Declining creates nothing and keeps **Create** working as usual.
- **Storage location:**
  - **Web and Extension:** browser origin storage (`IndexedDB`), which can be lost if you clear site data.
  - **Desktop:** under the app data directory (`app.stiksound.desktop`) in `library/`. The Library view displays the path and provides an **Open folder** button.
- **Configurable auto-save:** auto-save defaults to on once accepted and can be paused or resumed without deleting existing files.
- **Organization and resilience:** browse **Images**, **GIFs**, **Videos** (when `videoStickers` is enabled), and **Audio**; star favorites (`★`), create/rename/delete collections, rename items, and search by name with `SHA-256` deduplication. Missing files on disk or damaged catalog rows are flagged clearly instead of faking success and can be cleaned up with confirmation. **Nothing in the library is uploaded.**

---

## Projects

Saved projects use **`.stiksound.zip`** (schema `1.0` and `2.0`), checked against path traversal when opened:

```text
manifest.json
assets/<visual-asset>
assets/<audio-asset>
```

`manifest.json` records asset IDs, dimensions, alpha, `start_ms`, `end_ms`, volume, `fade_in_ms`, `fade_out_ms`, square framing (`crop_x`, `crop_y`), and the active export profile. Schema `2.0` adds video edit fields (`crop_zoom`, `video_start_ms`, `video_end_ms`, `audio_mode`, `audio_offset_ms`, and social provenance). Social source videos are **not** stored inside `.stiksound.zip`.

---

## Formats and limits

### Input and validation limits

| Rule | Limit (`limits.ts`) |
| --- | --- |
| Image file | `20 MB` |
| Image edge | `8000 px` |
| Decoded image | `40 megapixels` |
| GIF frames | `300` frames (`64 MiB` canvas, `16,777,216 px`/frame, `256 MiB` decoded budget) |
| Audio file | `25 MB` |
| Audio duration | `3 minutes` (`180,000 ms`) |
| Shortest selection | `100 ms`, except an animated GIF |
| Animated GIF shortest selection | One full loop, never below `100 ms` and never above the active `5 s` or `10 s` cap |
| Exported sticker window | `5 s` or `10 s` (default `10 s`) |
| Output square | Up to `512 × 512 px`, even dimensions, no upscale beyond the short side |
| Microphone take | Stops at `30 s`, then trimmed to `5 s` or `10 s` |
| Video source | `100 MB`, `3 minutes` (`180,000 ms`), `4096 px` on the long edge |
| Crop zoom (desktop video editor) | `1.0` to `4.0` |
| Static WebP | `100 KiB` (`102,400 B`) |
| Animated WebP | `500 KiB` (`512,000 B`), minimum frame duration `8 ms` |
| Project zip | `100 MB` uncompressed, `32` files, paths checked for traversal |
| MyInstants | HTTPS, `myinstants.com` and `www.myinstants.com` only, no embedded userinfo, port `443`, max `2` redirects, `25 MB`, `20 s` timeout |
| Social import | Public Instagram and TikTok hosts only (`social-url-policy.ts`), max `4` redirects, DNS checks rejecting private and loopback addresses, no cookies |

Export audio base: **48 kHz mono** (Opus 64 kbps in sound bundles). Waveform: **1024 peak buckets**. Duration check tolerance: **±50 ms**.

### Output formats

| Format / Profile | Available on | Contents |
| --- | --- | --- |
| **MP4 (`video-mp4`)** | Web, Extension, Desktop, CLI | `1:1` square video over a solid matte with AAC audio (or Opus fallback in WebCodecs where needed). |
| **Transparent WebM (`video-webm-alpha`)** | Extension, Desktop, CLI | VP9 video with alpha channel + Opus audio when supported by the encoder. |
| **Animated WebP (`animated-webp`)** | Desktop 2.0 only | `512×512` animated sticker, `<= 500 KiB`, **no audio track**. |
| **Static WebP (`standard-webp`)** | Web, Extension, Desktop, CLI | Still `1:1` sticker up to `512 px`, `<= 100 KiB`, **no audio**. |
| **Sound bundle (`sound-bundle` / `.stiksound.zip`)** | Web, Extension, Desktop, CLI | `sticker.webp` + `sound.ogg` (48 kHz mono, 64 kbps) + `manifest.json`, or editable `.stiksound.zip`. |

---

## CLI and MCP

The cross-platform CLI (`Node.js 22+` and `FFmpeg` on `PATH`) automates single stickers, text stickers (`--text`), folder-to-pack conversion (`stiksound pack`), and an optional local `stdio` MCP server.

```bash
# Check Node, FFmpeg, ffprobe, codecs, WebP WASM, and text renderer
stiksound doctor

# Search sounds on MyInstants
stiksound search "vine boom" --limit 5

# Create an MP4 from a local image + audio
stiksound create cat.png -a boom.mp3 --trim loudest -d 5

# Render a text sticker directly + MyInstants sound
stiksound create --text "LITERALMENTE YO" -u "https://www.myinstants.com/en/instant/vine-boom-sound-70972/" --trim loudest

# Convert a folder into a local sticker pack (.stikpack.zip optional)
stiksound pack ./memes --profile video-mp4 --audio-mode auto --zip
```

**MCP tools exposed by `stiksound mcp` (8 tools):**

- `search_sounds`: searches sound effects on `myinstants.com` under the HTTPS allowlist.
- `search_meme_gifs`: searches meme GIFs on Tenor v2 (requires `STIKSOUND_TENOR_KEY`).
- `probe_media`: inspects an image, GIF, clip, audio file, or `.stiksound.zip` without modifying anything.
- `create_sound_sticker`: creates a sound sticker from a local file or `--text`.
- `export_project`: re-exports a saved `.stiksound.zip` with updated profile, trim, or crop.
- `plan_sticker_pack`: read-only pairing preview for a folder before batch exporting.
- `create_sticker_pack`: creates a bulk sticker pack after explicit confirmation (`confirm: true`).
- `check_environment`: runs the `stiksound doctor` environment check.

Quick `mcpServers` config snippet (or run `stiksound mcp --print-config` to print a ready-to-paste config with your real path):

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

> [!NOTE]
> A prompt that only describes a character does **not** make StikSound download arbitrary images from the web: the assistant either searches a GIF via `search_meme_gifs` (when configured) or generates/receives a local file and passes an **absolute path** to `create_sound_sticker`. StikSound itself only fetches `myinstants.com` (and Tenor when `STIKSOUND_TENOR_KEY` is set). See [**apps/cli/README.md**](apps/cli/README.md) for all flags, profiles, environment variables, and client paths (**Claude Desktop, Claude Code, Gemini CLI, Cursor, Windsurf, Codex, and VS Code**).

---

## How it works

StikSound keeps domain rules in `packages/core` and runs two local media pipelines:

- **Classic pipeline (Web, Extension, Desktop classic, and CLI):** sniffs file bytes, computes the `1:1` crop, loops GIF frames preserving delays across the selected window, decodes/downmixes audio to **48 kHz mono** with 1024 waveform peak buckets, and muxes locally via **WebCodecs** (`mp4-muxer` for H.264/AAC or `webm-muxer` for VP9/Opus) with a `canvas + MediaRecorder` fallback. On desktop, classic probes can go through Rust (`cmd_probe_image`, `cmd_probe_audio`).
- **Desktop 2.0 video job pipeline:** invokes decoupled **FFmpeg / ffprobe** in `crates/video-engine`, optional **`yt-dlp`** in `crates/social-import` (SHA-256 verified, `--no-cookies-from-browser`), an ephemeral per-job directory served to the preview via `stiksound-job://`, and `libwebp` (`webp-animation`) to encode animated WebP within `500 KiB`.

---

## Repository map

```text
apps/web          PWA. WebMediaEngine. No MyInstants URLs. No transparent WebM.
apps/extension    MV3 popup, side panel, editor tab. MyInstants. No camera. No video stickers.
apps/desktop      Tauri. FFmpeg video editor, animated WebP, on-disk library.
apps/cli          Node 22 CLI and stdio MCP server.
packages/core     Project model, limits, export profiles, use cases.
packages/ui       Shared React editor, library UI, 9 locales.
packages/media-web
packages/providers
crates/image-engine
crates/audio-engine
crates/video-engine
crates/social-import
crates/project-store
docs/legal/THIRD_PARTY.md
```

---

## Development

Requirements: **Node.js 22+**, **npm**, and **Rust stable**. Building Tauri on Linux requires the system libraries listed in Tauri's prerequisites documentation. FFmpeg is required for CLI tests and desktop video features, **not** for the web app or Chrome extension.

```bash
git clone https://github.com/SilverFeit/StikSound.git
cd StikSound
npm install
npm run typecheck
npm test
npm run build
cargo test --workspace --exclude stiksound-desktop
npm run dev --workspace=@stiksound/web
npm run dev --workspace=@stiksound/desktop
npm run build --workspace=@stiksound/cli
cd apps/desktop && npx tauri dev
```

To test the extension unpacked during development: run `npm run build --workspace=@stiksound/extension` (or `dev` to watch) and load `apps/extension/dist` in `chrome://extensions/` with **Developer mode** enabled.

---

## Install

Download official builds from [**GitHub Releases**](https://github.com/SilverFeit/StikSound/releases/latest) (verified against `SHA256SUMS.txt`):

| Platform | Release files | Notes |
| --- | --- | --- |
| **Windows 10/11 (x64)** | `StikSound-<version>-windows-x64.exe` *(portable)*, `StikSound-<version>-windows-x64-setup.exe` *(NSIS)*, `StikSound-<version>-windows-x64.msi` *(MSI)* | Windows installers ship pinned LGPL FFmpeg shared binaries. |
| **macOS (Universal)** | `StikSound-<version>-macos-universal.dmg`, `StikSound-<version>-macos-universal.app.zip` | Drag `StikSound.app` to Applications. If Gatekeeper warns about an unverified developer: right-click → **Open**. Video editor uses system FFmpeg or `STIKSOUND_FFMPEG`. |
| **Chrome / Edge / Brave** | `StikSound-<version>-chrome-extension.zip` | Extract to a permanent folder and load via `chrome://extensions/` → **Load unpacked**. |
| **CLI / MCP** | `StikSound-<version>-cli.zip` | Requires Node.js 22+ and FFmpeg on `PATH`. Run `bin/stiksound` or `bin\stiksound.cmd`. |

After installing desktop, classic mode works immediately; the video editor and animated WebP use FFmpeg, and social URLs use the separate opt-in extractor.

---

## Privacy

- There is no StikSound media server: images, GIFs, videos, and audio stay on your device.
- The local library stays on-device (`IndexedDB` in browser/extension or `library/` folder on desktop).
- Camera and microphone captures are local `getUserMedia` streams.
- Social downloads on desktop are **opt-in**, limited to allowed public Instagram/TikTok URLs, use no cookies, and live in ephemeral job files cleaned up on reset or exit.
- The optional update check only queries `https://api.github.com/repos/SilverFeit/StikSound/releases/latest` without sending media and caches the result locally.
- Sounds from MyInstants and public videos remain the property of their respective owners.

---

## Troubleshooting

| Issue | Likely cause | What to do |
| --- | --- | --- |
| Social URL rejected on Web or Extension | Instagram/TikTok import is Desktop 2.0 only | Download the video and open it as a local file, or use the desktop app. |
| Extractor (`yt-dlp`) missing on social import | Never pre-bundled by default | Click **Install** in the social import dialog to fetch the pinned SHA-256 build, or install `yt-dlp` on `PATH` / `STIKSOUND_YTDLP`. |
| FFmpeg missing on desktop video export or CLI `doctor` | Missing from `PATH` on macOS or CLI host | Install FFmpeg (`brew install ffmpeg` / `winget install Gyan.FFmpeg`) or set `STIKSOUND_FFMPEG` and `STIKSOUND_FFPROBE`. |
| Library is empty or prompts again | Consent was declined or browser site data was cleared | Accept the consent prompt when opening Library; on browser, use desktop or `.stiksound.zip` if you frequently clear site data. |
| Animated WebP fails or exceeds `500 KiB` | Clip is too long, detailed, or high-motion | Trim to a shorter window or export as MP4 / WebM instead. |
| Source video has no audio | The selected clip is silent | Choose **Replace** to attach local/MyInstants/mic audio, or export in **Mute** mode on desktop. |
| MP4 sends as a normal video on WhatsApp | Pasted in chat or tested on Desktop/Web/iOS | Use Android WhatsApp Beta (*Stickers → Create → gallery*), or export a silent animated WebP on Desktop. |
| MyInstants URL rejected on the Web | Browser CORS restriction | Download the MP3 from MyInstants first and pick it as a local file, or use the extension/desktop app. |

---

## More docs and license

- Spanish README (primary): [**README.md**](README.md)
- Portuguese README: [**README.pt.md**](README.pt.md)
- CLI & MCP reference: [**apps/cli/README.md**](apps/cli/README.md)
- Third-party notices & licenses: [**docs/legal/THIRD_PARTY.md**](docs/legal/THIRD_PARTY.md)

Dual-licensed under either **MIT** or **Apache-2.0** (`MIT OR Apache-2.0`, see [LICENSE-MIT](LICENSE-MIT) and [LICENSE-APACHE](LICENSE-APACHE)).
