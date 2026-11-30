# Avisos de Terceros y Licencias

**🌐 Idioma / Language / Idioma:** **🇪🇸 Español (Principal)** · [🇺🇸 English](#english-third-party-notices) · [🇧🇷 Português](#português-avisos-de-terceiros)

StikSound se publica bajo licencia doble **MIT OR Apache-2.0** (ver [LICENSE-MIT](../../LICENSE-MIT) y [LICENSE-APACHE](../../LICENSE-APACHE)).

Este documento registra el software de terceros, códecs y bibliotecas incluidas o utilizadas por StikSound en sus versiones de escritorio, extensión de navegador, CLI y web.

## Política de medios en Desktop 2.0 y Web

- **Stickers clásicos (Desktop, Extensión y Web):** Las imágenes estáticas, GIFs y audios locales/MyInstants se siguen procesando localmente mediante Rust (`image`, `gif`, `symphonia`), WebCodecs (`VideoEncoder` / `AudioEncoder`) y muxers puros en TypeScript (`mp4-muxer`, `webm-muxer`).
- **Pipeline de video social y Animated WebP (Desktop 2.0):**
  - **FFmpeg / FFprobe (LGPLv2.1+):** Invocados como subprocesos externos desacoplados (`crates/video-engine`) únicamente con compilaciones LGPLv2.1+ sin banderas `--enable-gpl` ni `--enable-nonfree` (los usuarios pueden sustituir los binarios mediante `STIKSOUND_FFMPEG` / `STIKSOUND_FFPROBE` o en el `PATH`).
  - **libwebp (`webp-animation`):** Enlazado para generar stickers Animated WebP de `512×512` `≤ 500 KiB` compatibles con WhatsApp (`webp-animation` bajo `MIT OR Apache-2.0`, `libwebp` bajo `BSD-3-Clause`).
  - **Extractor público opcional (`yt-dlp`):** Descargado **únicamente bajo consentimiento explícito del usuario (opt-in)** en una versión fijada (nunca redistribuido ni incluido en el instalador de StikSound) como herramienta independiente `--onedir` verificada por `SHA2-256SUMS` y ejecutada con `--no-cookies-from-browser` (sin acceso a credenciales ni sesiones privadas). Aunque el código fuente de `yt-dlp` es `Unlicense`, los binarios oficiales precompilados constituyen una **obra combinada bajo GPLv3** debido a sus dependencias empaquetadas; el usuario también puede usar su propio `yt-dlp` instalado en el sistema (`PATH` o `STIKSOUND_YTDLP`).
  - **Almacenamiento efímero:** Los videos descargados permanecen únicamente en un directorio temporal aislado por trabajo y se eliminan automáticamente al cancelar, reiniciar o cerrar la aplicación; nunca se guardan dentro de `.stiksound.zip`.

## Crates de Rust (`crates/*` y `apps/desktop/src-tauri`)

| Crate | Licencia | Propósito |
| --- | --- | --- |
| `serde` / `serde_json` | MIT OR Apache-2.0 | Serialización de manifiestos JSON y metadatos `ffprobe`/`yt-dlp` |
| `thiserror` | MIT OR Apache-2.0 | Tipos de error estructurados |
| `image` | MIT OR Apache-2.0 | Decodificación y codificación de PNG, JPEG, WebP estático y GIF |
| `gif` | MIT OR Apache-2.0 | Inspección y decodificación de GIF animados |
| `webp-animation` (`libwebp`) | MIT OR Apache-2.0 / BSD-3-Clause | Codificación Animated WebP `512×512` `≤ 500 KiB` |
| `symphonia` | MPL-2.0 | Lectura/decodificación de audio en Rust puro (MP3, WAV, OGG, AAC) |
| `zip` | MIT | Lectura y escritura de proyectos `.stiksound.zip` y extracción segura de herramientas |
| `sha2` | MIT OR Apache-2.0 | Verificación criptográfica `SHA-256` del extractor opcional |
| `tauri` | MIT OR Apache-2.0 | Contenedor nativo de aplicación de escritorio y protocolo `stiksound-job://` |
| `reqwest` | MIT OR Apache-2.0 | Cliente HTTPS con DNS-pinning y lista permitida (MyInstants / resolución de enlaces) |
| `tokio` | MIT | Runtime asíncrono para subprocesos aislados y E/S |
| `url` | MIT OR Apache-2.0 | Análisis y validación estricta de URLs |

## Paquetes TypeScript y Navegador (`packages/*`, `apps/desktop`, `apps/extension`, `apps/web`)

| Paquete | Licencia | Propósito |
| --- | --- | --- |
| `react` / `react-dom` | MIT | Componentes de interfaz compartidos |
| `@tauri-apps/api` | Apache-2.0 OR MIT | Puente IPC entre el frontend React y Rust en escritorio |
| `fflate` | MIT | Compresión/descompresión ZIP en JS puro |
| `mp4-muxer` | MIT | Multiplexado MP4 ISO-BMFF para WebCodecs |
| `webm-muxer` | MIT | Multiplexado WebM VP9/Opus para WebCodecs |
| `vitest` | MIT | Ejecutor de pruebas unitarias y de integración |

## Paquetes de CLI y servidor MCP (`apps/cli`)

| Paquete | Licencia | Propósito |
| --- | --- | --- |
| `@jsquash/webp` | Apache-2.0 | Codificación WebP estática en WebAssembly (`libwebp`) |
| `@modelcontextprotocol/sdk` | MIT | Servidor local opcional de Model Context Protocol (MCP) |
| `@resvg/resvg-wasm` | MPL-2.0 | Renderizado SVG a PNG en WebAssembly para stickers de texto |
| `@expo-google-fonts/archivo-black` | MIT AND OFL-1.1 | Fuente tipográfica embebida Archivo Black para stickers de texto |
| `zod` | MIT | Validación de esquemas de herramientas MCP |

## Aviso sobre derechos de contenido

Los sonidos obtenidos desde MyInstants y los videos públicos procesados por el usuario pertenecen a sus respectivos autores y plataformas. StikSound no otorga ninguna licencia de redistribución ni evade controles de acceso, sesiones privadas ni muros de autenticación.

---

<details id="english-third-party-notices">
<summary><strong>🇺🇸 English — Third-Party Notices (Click to expand)</strong></summary>

<br />

StikSound itself is dual-licensed under **MIT OR Apache-2.0** (see [LICENSE-MIT](../../LICENSE-MIT) and [LICENSE-APACHE](../../LICENSE-APACHE)).

- **Local Media Policy (2.0):**
  - Classic stickers (Desktop, Extension, Web) continue to process locally via Rust (`image`, `gif`, `symphonia`), WebCodecs / `MediaRecorder`, and pure-TS muxers (`mp4-muxer`, `webm-muxer`).
  - Desktop 2.0 Social Video & Animated WebP pipeline invokes external LGPLv2.1+ `ffmpeg`/`ffprobe` binaries (non-GPL, user-replaceable via `STIKSOUND_FFMPEG`/`STIKSOUND_FFPROBE` or `PATH`), links `webp-animation` (`MIT OR Apache-2.0`) / `libwebp` (`BSD-3-Clause`) for `512×512 ≤ 500 KiB` Animated WebP stickers, and offers an **opt-in**, pinned-version, SHA-256-verified standalone `yt-dlp` subprocess invoked strictly with `--no-cookies-from-browser`. Note: while `yt-dlp` source is `Unlicense`, official standalone `yt-dlp` binary releases are a combined **GPLv3** work due to bundled dependencies; StikSound (`MIT OR Apache-2.0`) never bundles `yt-dlp`, downloads it separately only upon user opt-in, and supports using a pre-installed system `yt-dlp` (`PATH` or `STIKSOUND_YTDLP`).
  - Source videos live exclusively in an ephemeral per-job cache workspace and are purged on completion, cancellation, reset, or exit; they are never persisted inside `.stiksound.zip`.
- **Rust Crates:** `serde` / `serde_json`, `thiserror`, `image`, `gif`, `webp-animation` (`libwebp` `BSD-3-Clause`), `sha2`, `tauri`, `reqwest`, `url` (`MIT OR Apache-2.0`); `zip`, `tokio` (`MIT`); `symphonia` (`MPL-2.0`).
- **TypeScript & Browser Packages:** `react`, `react-dom`, `fflate`, `mp4-muxer`, `webm-muxer`, `vitest` (`MIT`); `@tauri-apps/api` (`Apache-2.0 OR MIT`).
- **CLI & MCP Packages (`apps/cli`):** `@jsquash/webp` (`Apache-2.0`), `@modelcontextprotocol/sdk` (`MIT`), `@resvg/resvg-wasm` (`MPL-2.0`), `@expo-google-fonts/archivo-black` (`MIT AND OFL-1.1`), `zod` (`MIT`).
- **Content Rights:** Sounds from MyInstants and public videos processed by the user remain the property of their respective owners. StikSound never harvests cookies or bypasses authentication/DRM.

</details>

<details id="português-avisos-de-terceiros">
<summary><strong>🇧🇷 Português — Avisos de Terceiros e Licenças (Clique para expandir)</strong></summary>

<br />

O StikSound é distribuído sob licença dupla **MIT OR Apache-2.0** (veja [LICENSE-MIT](../../LICENSE-MIT) e [LICENSE-APACHE](../../LICENSE-APACHE)).

- **Política de Mídia Local (2.0):** Stickers clássicos continuam sendo processados localmente via Rust (`image`, `gif`, `symphonia`), WebCodecs / `MediaRecorder` e muxers em TypeScript puro (`mp4-muxer`, `webm-muxer`). O pipeline de vídeo social e WebP Animado no Desktop 2.0 utiliza binários externos `ffmpeg`/`ffprobe` sob LGPLv2.1+ (substituíveis pelo usuário via `STIKSOUND_FFMPEG`/`STIKSOUND_FFPROBE` ou `PATH`), `webp-animation` (`MIT OR Apache-2.0`) / `libwebp` (`BSD-3-Clause`), e `yt-dlp` opcional em versão fixada (opt-in, nunca incluído no instalador do StikSound, verificado via `SHA2-256SUMS` e executado com `--no-cookies-from-browser`; enquanto o código-fonte do `yt-dlp` é `Unlicense`, seus binários oficiais são uma obra combinada **GPLv3**, podendo também usar um `yt-dlp` já instalado no sistema). Vídeos temporários nunca são salvos em `.stiksound.zip`.
- **Crates Rust:** `serde` / `serde_json`, `thiserror`, `image`, `gif`, `webp-animation` (`libwebp` `BSD-3-Clause`), `sha2`, `tauri`, `reqwest`, `url` (`MIT OR Apache-2.0`); `zip`, `tokio` (`MIT`); `symphonia` (`MPL-2.0`).
- **Pacotes TypeScript e Navegador:** `react`, `react-dom`, `fflate`, `mp4-muxer`, `webm-muxer`, `vitest` (`MIT`); `@tauri-apps/api` (`Apache-2.0 OR MIT`).
- **Pacotes da CLI e MCP (`apps/cli`):** `@jsquash/webp` (`Apache-2.0`), `@modelcontextprotocol/sdk` (`MIT`), `@resvg/resvg-wasm` (`MPL-2.0`), `@expo-google-fonts/archivo-black` (`MIT AND OFL-1.1`), `zod` (`MIT`).
- **Direitos de Conteúdo:** Os sons do MyInstants e vídeos públicos processados pelo usuário permanecem propriedade de seus respectivos autores.

</details>
