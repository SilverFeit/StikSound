<div align="center">

<img src="docs/assets/app-icon.svg" alt="StikSound App Icon" width="120" height="120" />

# StikSound

**Create sound stickers (5 or 10 seconds) and animated stickers 100% on your device: paste an image, GIF, or video, add local audio, record your voice, or paste a MyInstants, Instagram, or TikTok link, and export instantly.**

[![Use on the Web](https://img.shields.io/badge/Use%20on%20the%20Web-GitHub%20Pages-0ea5e9?style=for-the-badge&logo=githubpages&logoColor=white)](https://silverfeit.github.io/StikSound/)
[![Download](https://img.shields.io/github/v/release/SilverFeit/StikSound?style=for-the-badge&label=Download&color=25D366)](https://github.com/SilverFeit/StikSound/releases/latest)

[![Platforms](https://img.shields.io/badge/Platforms-Web%20%7C%20Windows%20%7C%20macOS%20%7C%20Chrome%20%7C%20CLI%20%26%20MCP-25D366?style=flat-square)](#web-version-vs-install)
[![Local Processing](https://img.shields.io/badge/Processing-100%25%20local-10b981?style=flat-square)](#privacy--security)
[![License](https://img.shields.io/badge/License-MIT%20OR%20Apache--2.0-6366f1?style=flat-square)](LICENSE-MIT)

[**Use on the Web**](https://silverfeit.github.io/StikSound/) · [**Download**](https://github.com/SilverFeit/StikSound/releases/latest) · [**Step-by-Step Guide**](#step-by-step-guide) · [**Installation**](#installation) · [**Privacy**](#privacy--security) · [**Troubleshooting**](#troubleshooting)

**🌐 Idioma / Language / Idioma:** [**🇪🇸 Español (Principal)**](README.md) · **🇺🇸 English** · [**🇧🇷 Português**](README.pt.md)

</div>

---

## 🌐 Web Version vs. Install

You can use **StikSound right in your browser** with zero installation (PC, Android, and iPhone), add the **Chrome extension**, or install **StikSound 2.0 on Windows or macOS** for the full video editor, public Instagram/TikTok links, and animated WebP stickers. Everything runs on your device.

> [!IMPORTANT]
> **Web version ([silverfeit.github.io/StikSound](https://silverfeit.github.io/StikSound/)) and MyInstants links:** due to browser security rules, MyInstants blocks direct downloads from static web pages. On the web, upload an audio file already on your device (`MP3`, `WAV`, `M4A`, `OGG`, `AAC`), record with your microphone, or use the sound from a short video. To paste direct MyInstants URLs, install the [Desktop app or Chrome Extension](https://github.com/SilverFeit/StikSound/releases/latest).

| What you can do | 🌐 Web (no install) | 🧩 Chrome Extension | 💻 Desktop App 2.0 |
| --- | :---: | :---: | :---: |
| **Installation** | None ([open now](https://silverfeit.github.io/StikSound/)) | Zip in Chrome/Edge/Brave | Windows / macOS installer |
| **100% local & private** | ✅ | ✅ | ✅ |
| **Images & GIFs (`PNG`, `JPG`, `WebP`, `GIF`)** | ✅ | ✅ | ✅ |
| **Microphone recording** | ✅ | ✅ | ✅ |
| **Camera (photo & video)** | ✅ | ❌ | ✅ |
| **Local short videos (`MP4`, `MOV`, `WebM`)** | ✅ *(basic)* | ❌ | ✅ *(full editor)* |
| **Paste direct MyInstants links** | ❌ *(download MP3 first)* | ✅ | ✅ |
| **Paste public Instagram / TikTok links** | ❌ | ❌ | ✅ *(optional)* |
| **`5s \| 10s` duration switch** | ✅ | ✅ | ✅ |
| **Export MP4 video with audio** | ✅ | ✅ | ✅ |
| **Export WhatsApp Status 9:16 (photo + sticker + audio)** | ✅ | ✅ | ✅ |
| **Export transparent WebM video** | ❌ | ✅ | ✅ |
| **Export Animated WebP sticker (WhatsApp)** | ❌ | ❌ | ✅ |
| **Export Static WebP sticker** | ✅ | ✅ | ✅ |
| **Local library (favorites & collections)** | ✅ *(in your browser)* | ✅ *(in your browser)* | ✅ *(folder on your PC)* |

> *Using the terminal or AI assistants?* StikSound also ships a **cross-platform CLI** (text stickers, folder-to-pack batching) and a **local MCP server** inside the collapsible advanced section below.

---

## What StikSound Does

- **Sound stickers (`5s | 10s`):** pair an image (`PNG`, `JPG`, `WebP`, or animated `GIF`) with local audio, a microphone recording, or a MyInstants link (desktop or extension).
- **Video editor & social links (Desktop 2.0):** import local videos, record with your camera, or paste public **Instagram** (Reels, videos, and public photo posts) and **TikTok** links. Frame `1:1` with zoom, trim frame-by-frame, choose **Original**, **Replace** (with audio offset), or **Mute**, and export as **Animated WebP**, **MP4**, or **transparent WebM**.
- **Optional local library:** keep your favorite stickers, GIFs, videos, and sounds on your device organized into collections so you don't have to re-import them.
- **9 built-in languages:** Spanish, English, Portuguese, French, German, Italian, Russian, Chinese, and Arabic (selectable from `⋯`).

> [!WARNING]
> **Real WhatsApp compatibility (don't mix up formats):**
> - **MP4 with sound (1:1):** the file is a video. Sending or pasting it in a chat sends a normal video and does not add a sticker. On an Android phone or iPhone whose account already has the feature, save it to the gallery, then in WhatsApp use *Stickers → Create → pick the video → keep the original sound*. It does not work on WhatsApp Desktop or WhatsApp Web. If the sound button is missing, the account does not have the feature yet.
> - **WhatsApp Status MP4 (`9:16` · 5 s):** composes a background photo with your sound sticker into a standard vertical video (`720×1280`, 5 s default matching a photo Status). Works immediately on **Android, iPhone, and WhatsApp Web/Desktop** when shared as a Status update.
> - **Animated WebP (Desktop):** a **silent** animated sticker (`512×512`, up to `500 KB`) ready for WhatsApp.
> - **Static WebP:** a still image without audio (up to `100 KB`).
> - **`.stiksound.zip`:** stores an editable project or the sticker and audio separately; WhatsApp does not import a ZIP as a sound sticker.

---

## Step-by-Step Guide

### 1. Classic sound sticker

1. **Load your image or GIF:** paste with `Ctrl + V` / `Cmd + V`, drag a file onto the center area, or click to pick a `PNG`, `JPG`, `WebP`, or `GIF`.
2. **Frame it square (`1:1`):** non-square images are centered automatically. Hover with your mouse (no click needed) or drag on touch screens to pick the framing.
3. **Add sound:** drop an audio file (`MP3`, `WAV`, `OGG`, `M4A`, `AAC`), record with your **microphone** (up to 30 s, then trim), or paste a **MyInstants** link (desktop or extension).
4. **Trim your clip (`5s | 10s`):** slide the trim bar over the waveform to pick the exact moment.
5. **Transparent or solid background:** for transparent images on desktop or extension, pick **Transparent** (WebM) or a solid background color for MP4.
6. **Copy or download:**
   - `➔` generates the video and copies it to your clipboard (or opens the mobile Share sheet).
   - `⬇` downloads directly in your chosen format (`MP4`, `WebM`, `WebP`, or `.stiksound.zip`).
   - `✕` clears everything to start over.

### 2. Video, camera, and Instagram / TikTok links (Desktop 2.0)

1. **Import a video:** drag a video file (`MP4`, `MOV`, `WebM`), use your **camera**, or click **Video URL** to paste a public Instagram or TikTok link.
   - *Note:* downloaded URL videos are temporary and deleted when you close or reset; saved projects store the resulting sticker, not the original URL video.
2. **Frame with zoom:** zoom from `1.0×` to `4.0×` and drag to center the `1:1` square.
3. **Trim precisely:** choose a window up to `5 s` or `10 s` and step frame-by-frame to nail the start point.
4. **Pick audio mode:** keep **Original** audio, choose **Replace** (local file, mic, or MyInstants with sync offset), or choose **Mute**.
5. **Download as sticker or video:** click `⬇` to export an **Animated WebP Sticker** (silent, WhatsApp-ready) or **MP4 / WebM video**.

### 3. Local library

When you open **Library** for the first time, StikSound asks before saving anything. If you accept:

- Your stickers, GIFs, videos, and audio clips are saved automatically on your device (in a `library/` folder on desktop with an **Open folder** button, or inside your browser on web/extension).
- Star favorites (`★`), organize collections, rename, and search without re-downloading files.
- You can pause auto-save anytime, and **nothing is uploaded to the internet**.

---

<details>
<summary><strong>For advanced users: CLI, local MCP server, projects, technical formats & limits, internals, and development</strong> (click to expand)</summary>

<br />

## 🤖 CLI and MCP

The cross-platform CLI (`Node.js 22+` and `FFmpeg` on `PATH`) automates single stickers, text stickers (`--text`), folder-to-pack conversion (`stiksound pack`), and an optional local `stdio` MCP server.

```bash
# Check Node, FFmpeg, ffprobe, codecs, WebP WASM, and text renderer
stiksound doctor

# Search sounds on MyInstants
stiksound search "vine boom" --limit 5

# Create an MP4 from a local image + audio
stiksound create cat.png -a boom.mp3 --trim loudest -d 5

# Create a 9:16 WhatsApp Status MP4 (background photo + sound sticker, 5s default)
stiksound create cat.png -a boom.mp3 --profile whatsapp-status-mp4 --status-bg photo.jpg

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

## Projects (`.stiksound.zip`)

Saved projects use **`.stiksound.zip`** (schema `1.0` and `2.0`), checked against path traversal when opened:

```text
manifest.json
assets/<visual-asset>
assets/<audio-asset>
```

`manifest.json` records asset IDs, dimensions, alpha, `start_ms`, `end_ms`, volume, `fade_in_ms`, `fade_out_ms`, square framing (`crop_x`, `crop_y`), and the active export profile. Schema `2.0` adds video edit fields (`crop_zoom`, `video_start_ms`, `video_end_ms`, `audio_mode`, `audio_offset_ms`, and social provenance). Social source videos are **not** stored inside `.stiksound.zip`.

---

## Formats and Technical Limits

### Input and validation limits

| Rule | Limit (`limits.ts`) |
| --- | --- |
| Image file | `20 MB` |
| Image edge | `8000 px` |
| Decoded image | `40 megapixels` |
| GIF frames | `300` frames (`64 MiB` canvas, `16,777,216 px`/frame, `256 MiB` decoded budget) |
| Audio file | `25 MB` |
| Audio duration | `3 minutes` (`180,000 ms`) |
| Shortest selection | `100 ms`, except an animated GIF (one full loop, clamped between `100 ms` and the active `5 s`/`10 s` cap) |
| Exported sticker window | `5 s` or `10 s` (default `10 s`) |
| Output square | Up to `512 × 512 px`, even dimensions, no upscale beyond the short side |
| Microphone take | Stops at `30 s`, then trimmed to `5 s` or `10 s` |
| Video source | `100 MB`, `3 minutes` (`180,000 ms`), `4096 px` on the long edge |
| Crop zoom (desktop video editor) | `1.0` to `4.0` |
| Static / Animated WebP | `100 KiB` (`102,400 B`) / `500 KiB` (`512,000 B`, min frame duration `8 ms`) |
| Project zip | `100 MB` uncompressed, `32` files, paths checked for traversal |
| MyInstants | HTTPS, `myinstants.com` and `www.myinstants.com` only, no embedded userinfo, port `443`, max `2` redirects, `25 MB`, `20 s` timeout |
| Social import | Public Instagram and TikTok hosts only (`social-url-policy.ts`), max `4` redirects, DNS checks rejecting private/loopback addresses, no cookies |

Export audio base: **48 kHz mono** (Opus 64 kbps in sound bundles). Waveform: **1024 peak buckets**. Duration check tolerance: **±50 ms**.

### Output formats & platform matrix

| Format / Profile | Available on | Contents |
| --- | --- | --- |
| **MP4 (`video-mp4`)** | Web, Extension, Desktop, CLI | `1:1` square video over a solid matte with AAC audio (or Opus fallback in WebCodecs where needed). |
| **WhatsApp Status (`whatsapp-status-mp4`)** | Web, Extension, Desktop, CLI | Vertical `9:16` video (`720×1280`, `5 s` default) composing an extensible photo background with the sound sticker. |
| **Transparent WebM (`video-webm-alpha`)** | Extension, Desktop, CLI | VP9 video with alpha channel + Opus audio when supported (Web forces `transparentVideo: false`). |
| **Animated WebP (`animated-webp`)** | Desktop 2.0 only | `512×512` animated sticker, `<= 500 KiB`, **no audio track** (not in CLI `ENABLED_PROFILES`). |
| **Static WebP (`standard-webp`)** | Web, Extension, Desktop, CLI | Still `1:1` sticker up to `512 px`, `<= 100 KiB`, **no audio**. |
| **Sound bundle (`sound-bundle` / `.stiksound.zip`)** | Web, Extension, Desktop, CLI | `sticker.webp` + `sound.ogg` (48 kHz mono, 64 kbps) + `manifest.json`, or editable `.stiksound.zip`. |

- **Surface notes:** Web (`videoStickers: true`, IndexedDB) runs classic `WebMediaEngine`; Extension (`videoStickers: false`, IndexedDB) provides popup, side panel, and `editor.html` tab; Desktop 2.0 uses FFmpeg (pinned LGPL shared binaries bundled on Windows installers; system FFmpeg or `STIKSOUND_FFMPEG` on macOS) and an optional pinned `yt-dlp` binary never bundled in installers. `native-sound-sticker` remains disabled: the sound-pack API already exists for native apps, and this export does not implement it.

---

## How It Works Internally

StikSound keeps domain rules in `packages/core` and runs two local media pipelines:

- **Classic pipeline (Web, Extension, Desktop classic, and CLI):** sniffs file bytes, computes the `1:1` crop, loops GIF frames preserving delays across the selected window, decodes/downmixes audio to **48 kHz mono** with 1024 waveform peak buckets, and muxes locally via **WebCodecs** (`mp4-muxer` for H.264/AAC or `webm-muxer` for VP9/Opus) with a `canvas + MediaRecorder` fallback. On desktop, classic probes can go through Rust (`cmd_probe_image`, `cmd_probe_audio`).
- **Desktop 2.0 video job pipeline:** invokes decoupled **FFmpeg / ffprobe** in `crates/video-engine`, optional **`yt-dlp`** in `crates/social-import` (SHA-256 verified, `--no-cookies-from-browser`), an ephemeral per-job directory served to the preview via `stiksound-job://`, and `libwebp` (`webp-animation`) to encode animated WebP within `500 KiB`.

---

## Repository Map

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

</details>

---

## Installation

Download official builds from [**GitHub Releases**](https://github.com/SilverFeit/StikSound/releases/latest) (verified against `SHA256SUMS.txt`):

### Windows & macOS (Desktop App 2.0)

1. Open [**Releases**](https://github.com/SilverFeit/StikSound/releases/latest) and download the build for your OS:
   - **Windows 10/11 (x64):** `.exe` (NSIS), `.msi`, or portable `.exe` (includes FFmpeg ready to use).
   - **macOS (Universal):** `.dmg` or `.app.zip`. Drag `StikSound.app` to Applications. If Gatekeeper warns about an unverified developer: right-click → **Open**. The video editor uses system FFmpeg (e.g. `brew install ffmpeg`).
2. Classic mode works immediately after install; the public social URL extractor (`yt-dlp`) is only downloaded if you opt in inside the import dialog.

### Chrome, Edge, or Brave Extension

1. Download `StikSound-*-chrome-extension.zip` from [**Releases**](https://github.com/SilverFeit/StikSound/releases/latest) and extract it to a permanent folder.
2. Open `chrome://extensions/` and enable **Developer mode**.
3. Click **Load unpacked** and select that folder.

### CLI & MCP Server

Download `StikSound-*-cli.zip` (requires **Node.js 22+** and **FFmpeg**) and run `bin/stiksound doctor` (or `bin\stiksound.cmd doctor` on Windows). See the advanced section above or [**apps/cli/README.md**](apps/cli/README.md).

---

## Privacy & Security

- There is no StikSound media server: images, GIFs, videos, audio, and camera/mic captures stay on your device.
- The local library is opt-in and stays strictly on your device.
- Public Instagram and TikTok imports on desktop are **optional**, use no cookies or private accounts, and automatically delete temporary files on reset or quit.
- The optional update check only queries the latest GitHub release without sending any of your media.
- Sounds from MyInstants and public videos remain the property of their respective owners.

---

## Troubleshooting

| Issue | Likely cause | What to do |
| --- | --- | --- |
| Instagram or TikTok link rejected on Web or Extension | That feature is Desktop 2.0 only | Download the video first and open it as a local file, or use StikSound Desktop. |
| Prompted to install extractor on social URL import | Never pre-bundled by default | Click **Install** in the import dialog, or import a local video file from your computer. |
| FFmpeg missing on macOS video export | macOS does not preinstall FFmpeg | Install FFmpeg with `brew install ffmpeg` and reopen StikSound. |
| Animated WebP fails or exceeds 500 KB | Clip is too long or has lots of motion | Trim to a shorter clip (e.g. 5 s) or export as MP4 / WebM instead. |
| MP4 sends as a regular video on WhatsApp | Pasted into the chat, or the account does not have the sound button yet | On Android or iPhone, save it to the gallery, then use *Stickers → Create → pick the video → keep the original sound*. It does not work on WhatsApp Desktop or WhatsApp Web. |
| MyInstants link rejected on the Web | Browser security (CORS) restriction | Download the MP3 from MyInstants and upload it as a file, or use the extension/desktop app. |
| Library looks empty in the browser | Consent was declined or browser site data was cleared | Accept the prompt when opening Library; if you clear browser data often, use the desktop app or save `.stiksound.zip`. |

---

## More Docs & License

- Spanish README (primary): [**README.md**](README.md)
- Portuguese README: [**README.pt.md**](README.pt.md)
- CLI & MCP reference: [**apps/cli/README.md**](apps/cli/README.md)
- Third-party notices & licenses: [**docs/legal/THIRD_PARTY.md**](docs/legal/THIRD_PARTY.md)

Dual-licensed under either **MIT** or **Apache-2.0** (`MIT OR Apache-2.0`, see [LICENSE-MIT](LICENSE-MIT) and [LICENSE-APACHE](LICENSE-APACHE)).
