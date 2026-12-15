<div align="center">

<img src="docs/assets/app-icon.svg" alt="StikSound App Icon" width="120" height="120" />

# StikSound

**Crea stickers con sonido (5 o 10 segundos) y stickers animados 100 % en tu dispositivo: pega una imagen, GIF o video, agrega un audio local, graba tu voz o pega un enlace de MyInstants, Instagram o TikTok, y exporta al instante.**

[![Usar en la Web](https://img.shields.io/badge/Usar%20en%20la%20Web-GitHub%20Pages-0ea5e9?style=for-the-badge&logo=githubpages&logoColor=white)](https://silverfeit.github.io/StikSound/)
[![Descargar](https://img.shields.io/github/v/release/SilverFeit/StikSound?style=for-the-badge&label=Descargar&color=25D366)](https://github.com/SilverFeit/StikSound/releases/latest)

[![Platforms](https://img.shields.io/badge/Platforms-Web%20%7C%20Windows%20%7C%20macOS%20%7C%20Chrome%20%7C%20CLI%20%26%20MCP-25D366?style=flat-square)](#usar-en-la-web-vs-instalar)
[![Local Processing](https://img.shields.io/badge/Procesamiento-100%25%20local-10b981?style=flat-square)](#privacidad-y-seguridad)
[![License](https://img.shields.io/badge/License-MIT%20OR%20Apache--2.0-6366f1?style=flat-square)](LICENSE-MIT)

[**Usar en la Web**](https://silverfeit.github.io/StikSound/) · [**Descargar**](https://github.com/SilverFeit/StikSound/releases/latest) · [**Guía paso a paso**](#guía-de-uso-paso-a-paso) · [**Instalación**](#instalación) · [**Privacidad**](#privacidad-y-seguridad) · [**Solución de problemas**](#solución-de-problemas)

**🌐 Idioma / Language / Idioma:** **🇪🇸 Español (Principal)** · [**🇺🇸 English**](README.en.md) · [**🇧🇷 Português**](README.pt.md)

</div>

---

## 🌐 Usar en la Web vs. Instalar

Puedes usar **StikSound directamente en tu navegador** sin instalar nada (PC, Android y iPhone), usar la **extensión de Chrome**, o instalar **StikSound 2.0 en Windows o macOS** para tener el editor completo de video, enlaces de Instagram/TikTok y stickers animados WebP. Todo se procesa en tu dispositivo.

> [!IMPORTANT]
> **Versión Web ([silverfeit.github.io/StikSound](https://silverfeit.github.io/StikSound/)) y enlaces de MyInstants:** por seguridad de los navegadores, MyInstants bloquea descargas directas desde páginas web. En la web puedes subir un audio ya descargado (`MP3`, `WAV`, `M4A`, `OGG`, `AAC`), grabar con tu micrófono o usar el audio de un video corto. Para pegar enlaces directos de MyInstants, instala la [app de escritorio o la extensión de Chrome](https://github.com/SilverFeit/StikSound/releases/latest).

| Qué puedes hacer | 🌐 Web (sin instalar) | 🧩 Extensión Chrome | 💻 App Escritorio 2.0 |
| --- | :---: | :---: | :---: |
| **Instalación** | Ninguna ([abrir aquí](https://silverfeit.github.io/StikSound/)) | Zip en Chrome/Edge/Brave | Instalador Windows / macOS |
| **100 % local y privado** | ✅ | ✅ | ✅ |
| **Imágenes y GIFs (`PNG`, `JPG`, `WebP`, `GIF`)** | ✅ | ✅ | ✅ |
| **Grabar audio con micrófono** | ✅ | ✅ | ✅ |
| **Cámara (foto y video)** | ✅ | ❌ | ✅ |
| **Videos locales cortos (`MP4`, `MOV`, `WebM`)** | ✅ *(básico)* | ❌ | ✅ *(editor completo)* |
| **Pegar enlaces de MyInstants** | ❌ *(descarga el MP3 primero)* | ✅ | ✅ |
| **Pegar enlaces públicos de Instagram / TikTok** | ❌ | ❌ | ✅ *(opcional)* |
| **Switch de duración `5s \| 10s`** | ✅ | ✅ | ✅ |
| **Exportar Video MP4 con sonido** | ✅ | ✅ | ✅ |
| **Exportar Estado de WhatsApp 9:16 (foto + sticker + sonido)** | ✅ | ✅ | ✅ |
| **Exportar Video WebM transparente** | ❌ | ✅ | ✅ |
| **Exportar Sticker WebP animado (WhatsApp)** | ❌ | ❌ | ✅ |
| **Exportar Sticker WebP estático** | ✅ | ✅ | ✅ |
| **Biblioteca local (favoritos y colecciones)** | ✅ *(en tu navegador)* | ✅ *(en tu navegador)* | ✅ *(carpeta en tu PC)* |

> *¿Usas terminal o asistentes de IA?* StikSound también incluye una **CLI multiplataforma** (stickers de texto, packs desde carpetas) y un **servidor MCP local** en la sección avanzada desplegable más abajo.

<details>
<summary><strong>🇺🇸 English — Overview, Web vs. Desktop & Quick Guide (Click to expand)</strong></summary>

<br />

- **Full English README:** [**README.en.md**](README.en.md)
- **Web version ([silverfeit.github.io/StikSound](https://silverfeit.github.io/StikSound/)):** zero install (PC, Android & iPhone). Runs **100% locally** with images, GIFs, short local videos, camera capture, microphone recording, and downloaded audio files (`MP3`, `WAV`, `M4A`, `OGG`, `AAC`).
- **Desktop 2.0 (Windows/macOS):** adds direct **MyInstants** links, public **Instagram & TikTok** video/photo links, the full video editor (zoom, frame-by-frame trim, Original/Replace/Mute audio), **Animated WebP** stickers for WhatsApp, and an on-disk **Local Library**.
- **In-app languages (9):** Español, English, Português, Français, Deutsch, Italiano, Русский, 中文, and العربية (selectable from `⋯`).

</details>

<details>
<summary><strong>🇧🇷 Português — Visão Geral, Web vs. Desktop e Guia Rápido (Clique para expandir)</strong></summary>

<br />

- **README completo em Português:** [**README.pt.md**](README.pt.md)
- **Versão Web ([silverfeit.github.io/StikSound](https://silverfeit.github.io/StikSound/)):** sem instalação (PC, Android e iPhone). Funciona **100% localmente** com imagens, GIFs, vídeos curtos locais, câmera, microfone e áudios já baixados (`MP3`, `WAV`, `M4A`, `OGG`, `AAC`).
- **Desktop 2.0 (Windows/macOS):** adiciona links diretos do **MyInstants**, links públicos do **Instagram e TikTok**, editor completo de vídeo (zoom, quadro a quadro, áudio Original/Substituir/Sem som), figurinhas **WebP animadas** para WhatsApp e **Biblioteca local** em pasta.
- **Idiomas no app (9):** Español, English, Português, Français, Deutsch, Italiano, Русский, 中文 e العربية (no menu `⋯`).

</details>

---

## Qué hace StikSound

- **Stickers con sonido (`5s | 10s`):** combina una imagen (`PNG`, `JPG`, `WebP` o `GIF` animado) con un audio de tu dispositivo, una grabación de micrófono o un sonido de MyInstants (en la app de escritorio o la extensión).
- **Editor de video y enlaces sociales (App de escritorio 2.0):** importa videos de tu computadora, graba con la cámara o pega enlaces públicos de **Instagram** (Reels, videos y fotos públicas) y **TikTok**. Puedes encuadrar en `1:1` con zoom, recortar cuadro a cuadro, elegir si quieres el sonido **Original**, **Reemplazar** con otro audio o dejarlo **Sin audio**, y exportar como **WebP animado**, **MP4** o **WebM transparente**.
- **Biblioteca local opcional:** guarda tus stickers, GIFs, videos y sonidos favoritos en tu dispositivo para reutilizarlos cuando quieras, organizados en colecciones.
- **9 idiomas integrados:** Español, Inglés, Portugués, Francés, Alemán, Italiano, Ruso, Chino y Árabe (desde el menú `⋯`).

> [!WARNING]
> **Compatibilidad real con WhatsApp (para no confundir formatos):**
> - **MP4 con sonido (1:1):** el archivo es un video. Si lo pegas o lo envías en un chat, WhatsApp lo manda como video normal y no lo añade a los stickers. En un Android o un iPhone cuya cuenta ya tenga la función, guárdalo en la galería y, dentro de WhatsApp, usa *Stickers → Crear → elegir el video → conservar el sonido original*. No funciona en WhatsApp Desktop ni en WhatsApp Web. Si no aparece el botón de sonido, esa cuenta todavía no tiene la función.
> - **Estado de WhatsApp MP4 (`9:16` · 5 s):** combina una foto de fondo con tu sticker con sonido en un video vertical estándar (`720×1280`, 5 s por defecto como un estado de foto). Funciona directamente en **Android, iPhone y WhatsApp Web/Desktop** al publicarlo como Estado.
> - **WebP animado (App de escritorio):** es un sticker animado **sin sonido** (`512×512`, máximo `500 KB`) listo para WhatsApp.
> - **WebP estático:** imagen fija sin sonido (máximo `100 KB`).
> - **Archivo `.stiksound.zip`:** guarda el proyecto editable o el sticker y el audio por separado; WhatsApp no importa un ZIP como sticker con sonido.

---

## Guía de uso paso a paso

### 1. Sticker clásico con sonido

1. **Carga tu imagen o GIF:** pega con `Ctrl + V` / `Cmd + V`, arrastra el archivo al centro o haz clic para elegir un `PNG`, `JPG`, `WebP` o `GIF`.
2. **Ajusta el encuadre cuadrado (`1:1`):** si la imagen no es cuadrada, StikSound la centra automáticamente. Mueve el ratón encima (sin hacer clic) o arrastra con el dedo en el móvil para elegir qué parte se ve.
3. **Agrega el sonido:** suelta un audio (`MP3`, `WAV`, `OGG`, `M4A`, `AAC`), graba con el **micrófono** (hasta 30 s para luego recortar) o pega un enlace de **MyInstants** (en escritorio o extensión).
4. **Elige el fragmento (`5s | 10s`):** arrastra el recorte sobre la onda de audio para quedarte con la parte exacta.
5. **Fondo transparente o de color:** si usas una imagen transparente en escritorio o extensión, puedes elegir **Transparente** (WebM) o un color de fondo para MP4.
6. **Copia o descarga:**
   - `➔` genera el video y lo copia al portapapeles (o abre el menú Compartir en el móvil).
   - `⬇` te deja descargar directamente en el formato que prefieras (`MP4`, `WebM`, `WebP` o `.stiksound.zip`).
   - `✕` limpia todo para empezar de cero.

### 2. Video, cámara y enlaces de Instagram / TikTok (App de escritorio 2.0)

1. **Importa el video:** arrastra un video (`MP4`, `MOV`, `WebM`), usa la **cámara** o pulsa el botón de **URL de video** para pegar un enlace público de Instagram o TikTok.
   - *Nota:* el video descargado desde una URL es temporal y se borra al cerrar o reiniciar; si guardas el proyecto, se guarda el sticker resultante, no el video original.
2. **Encuadra con zoom:** usa el control de zoom (`1.0×` a `4.0×`) y arrastra para centrar la escena en formato cuadrado `1:1`.
3. **Recorta con precisión:** elige una ventana de hasta `5 s` o `10 s` y usa los botones de cuadro anterior/siguiente si quieres clavar el instante exacto.
4. **Elige el audio:** quédate con el audio **Original**, elige **Reemplazar** (con archivo local, micrófono o MyInstants y ajuste de sincronía) o elige **Sin audio**.
5. **Descarga como sticker o video:** pulsa `⬇` para elegir **Sticker WebP Animado** (sin sonido, listo para WhatsApp) o **Video MP4 / WebM**.

### 3. Biblioteca local

Al abrir **Biblioteca** por primera vez, StikSound te pedirá permiso antes de guardar nada. Si aceptas:

- Tus stickers, GIFs, videos y audios se guardan automáticamente en tu dispositivo (en una carpeta `library/` en escritorio con botón **Abrir carpeta**, o en tu navegador en web/extensión).
- Puedes marcar favoritos (`★`), crear colecciones, renombrar y buscar sin volver a descargar archivos.
- Puedes pausar el autoguardado cuando quieras y **nada se sube a internet**.

---

<details>
<summary><strong>Para usuarios avanzados: CLI, servidor MCP, proyectos, formatos y límites técnicos, arquitectura y desarrollo</strong> (clic para expandir)</summary>

<br />

## 🤖 CLI y servidor MCP

La CLI multiplataforma (`Node.js 22+` y `FFmpeg` en `PATH`) permite automatizar stickers individuales, renderizar texto (`--text`), convertir carpetas completas en packs (`stiksound pack`) y exponer un servidor MCP local por `stdio`.

```bash
# Verificar entorno (Node, FFmpeg, ffprobe, códecs, WebP WASM y texto)
stiksound doctor

# Buscar sonidos en MyInstants
stiksound search "vine boom" --limit 5

# Crear MP4 desde archivo local + audio
stiksound create cat.png -a boom.mp3 --trim loudest -d 5

# Crear Estado de WhatsApp 9:16 (foto de fondo + sticker + sonido, 5 s por defecto)
stiksound create cat.png -a boom.mp3 --profile whatsapp-status-mp4 --status-bg photo.jpg

# Crear sticker tipográfico con texto y sonido de MyInstants
stiksound create --text "LITERALMENTE YO" -u "https://www.myinstants.com/en/instant/vine-boom-sound-70972/" --trim loudest

# Convertir una carpeta en un pack local (.stikpack.zip opcional)
stiksound pack ./memes --profile video-mp4 --audio-mode auto --zip
```

**Herramientas MCP expuestas por `stiksound mcp` (8 herramientas):**

- `search_sounds`: busca efectos de sonido en `myinstants.com` bajo la lista permitida HTTPS.
- `search_meme_gifs`: busca GIFs de memes en Tenor v2 (requiere `STIKSOUND_TENOR_KEY`).
- `probe_media`: inspecciona una imagen, GIF, clip, audio o `.stiksound.zip` sin modificar archivos.
- `create_sound_sticker`: crea un sticker con audio desde un archivo local o `--text`.
- `export_project`: re-exporta un `.stiksound.zip` cambiando perfil, recorte o encuadre.
- `plan_sticker_pack`: genera en solo lectura el plan de emparejamiento de una carpeta antes de exportar.
- `create_sticker_pack`: ejecuta la creación de un pack masivo tras confirmación explícita (`confirm: true`).
- `check_environment`: ejecuta el diagnóstico equivalente a `stiksound doctor`.

Configuración rápida (`mcpServers`), o ejecuta `stiksound mcp --print-config` para imprimir la plantilla con tu ruta real:

```json
{
  "mcpServers": {
    "stiksound": {
      "command": "node",
      "args": ["/RUTA/ABSOLUTA/stiksound-cli/cli.mjs", "mcp"]
    }
  }
}
```

> [!NOTE]
> Un prompt que solo describe un personaje **no** hace que StikSound descargue imágenes arbitrarias de la web: el asistente busca un GIF con `search_meme_gifs` (si está configurado), genera o recibe el archivo local y pasa su **ruta absoluta** a `create_sound_sticker`. StikSound por sí mismo solo consulta `myinstants.com` (y Tenor si activas `STIKSOUND_TENOR_KEY`). Para todas las banderas, perfiles, variables de entorno y rutas de **Claude Desktop, Claude Code, Gemini CLI, Cursor, Windsurf, Codex y VS Code**, consulta [**apps/cli/README.md**](apps/cli/README.md).

---

## Proyectos (`.stiksound.zip`)

Los proyectos guardados usan la extensión **`.stiksound.zip`** (esquema `1.0` y `2.0`), con validación anti *path traversal* al abrirse:

```text
manifest.json
assets/<archivo-visual>
assets/<archivo-de-audio>
```

El `manifest.json` almacena metadatos de los assets, dimensiones, transparencia, `start_ms`, `end_ms`, volumen, `fade_in_ms`, `fade_out_ms`, encuadre (`crop_x`, `crop_y`) y perfil de exportación. En el esquema `2.0` añade los campos de edición de video (`crop_zoom`, `video_start_ms`, `video_end_ms`, `audio_mode`, `audio_offset_ms` y procedencia social). Los archivos de video fuente importados desde redes sociales **no** se guardan dentro del `.stiksound.zip`.

---

## Formatos y límites técnicos

### Límites de entrada y validación

| Regla | Límite (`limits.ts`) |
| --- | --- |
| Archivo de imagen | `20 MB` |
| Lado máximo de imagen | `8000 px` |
| Imagen decodificada | `40 megapíxeles` |
| Cuadros en GIF | `300` cuadros (`64 MiB` lienzo, `16.777.216 px`/cuadro, `256 MiB` decodificados) |
| Archivo de audio | `25 MB` |
| Duración máxima de audio | `3 minutos` (`180.000 ms`) |
| Selección más corta | `100 ms`, excepto en GIF animado (un ciclo completo, acotado entre `100 ms` y el tope de `5 s`/`10 s`) |
| Ventana de exportación | `5 s` o `10 s` (por defecto `10 s`) |
| Cuadrado de salida | Hasta `512 × 512 px`, dimensiones pares, sin escalar hacia arriba |
| Toma de micrófono | Se detiene a los `30 s`; luego recortas a `5 s` o `10 s` |
| Video fuente | `100 MB`, `3 minutos` (`180.000 ms`), `4096 px` en el lado mayor |
| Zoom de recorte (video desktop) | `1.0` a `4.0` |
| WebP estático / animado | `100 KiB` (`102.400 B`) / `500 KiB` (`512.000 B`, cuadro mín. `8 ms`) |
| ZIP de proyecto | `100 MB` sin comprimir, `32` archivos, rutas verificadas contra *path traversal* |
| MyInstants | Solo HTTPS (`myinstants.com` y `www.myinstants.com`), sin credenciales embebidas, puerto `443`, máx. `2` redirecciones, `25 MB`, `20 s` |
| Importación social | Solo hosts públicos de Instagram y TikTok (`social-url-policy.ts`), máx. `4` redirecciones, validación DNS anti-IP privada/loopback, sin cookies |

Base de audio para exportación: **48 kHz mono** (Opus a 64 kbps en paquetes de sonido). Forma de onda: **1024 picos**. Tolerancia de validación de duración: **±50 ms**.

### Formatos de salida y matriz técnica

| Formato / Perfil | Dónde está disponible | Qué contiene |
| --- | --- | --- |
| **MP4 (`video-mp4`)** | Web, Extensión, Desktop, CLI | Video cuadrado `1:1` sobre fondo sólido (matte) con audio AAC (o fallback Opus en WebCodecs cuando aplica). |
| **Estado WhatsApp (`whatsapp-status-mp4`)** | Web, Extensión, Desktop, CLI | Video vertical `9:16` (`720×1280`, `5 s` por defecto) que compone una foto de fondo extensible con el sticker con sonido. |
| **WebM transparente (`video-webm-alpha`)** | Extensión, Desktop, CLI | Video VP9 con canal alfa + audio Opus cuando el codificador del entorno lo soporta (Web fuerza `transparentVideo: false`). |
| **WebP animado (`animated-webp`)** | Solo Desktop 2.0 | Sticker animado `512×512`, `<= 500 KiB`, **sin pista de audio** (no está en `ENABLED_PROFILES` del CLI). |
| **WebP estático (`standard-webp`)** | Web, Extensión, Desktop, CLI | Sticker fijo `1:1` hasta `512 px`, `<= 100 KiB`, **sin audio**. |
| **Paquete de sonido (`sound-bundle` / `.stiksound.zip`)** | Web, Extensión, Desktop, CLI | `sticker.webp` + `sound.ogg` (48 kHz mono, 64 kbps) + `manifest.json`, o proyecto editable `.stiksound.zip`. |

- **Notas técnicas por superficie:** Web (`videoStickers: true`, IndexedDB) usa `WebMediaEngine` clásico; Extensión (`videoStickers: false`, IndexedDB) ofrece popup, panel lateral y pestaña `editor.html`; Desktop 2.0 usa FFmpeg (empaquetado LGPL en instaladores de Windows; FFmpeg del sistema o `STIKSOUND_FFMPEG` en macOS) y `yt-dlp` opcional fijado y nunca empaquetado. `native-sound-sticker` permanece deshabilitado: la API de packs con sonido ya existe para apps nativas, y esta exportación no la implementa.

---

## Cómo funciona internamente

StikSound mantiene las reglas de dominio en `packages/core` y separa dos pipelines locales:

- **Pipeline clásico (Web, Extensión, Desktop clásico y CLI):** valida los bytes de cabecera, calcula el recorte cuadrado `1:1`, decodifica los cuadros del GIF manteniendo sus retardos, mezcla el audio a **48 kHz mono** con 1024 picos y multiplexa localmente mediante **WebCodecs** (`mp4-muxer` para H.264/AAC o `webm-muxer` para VP9/Opus) con respaldo `canvas + MediaRecorder`. En escritorio, el sondeo clásico puede ejecutarse en Rust (`cmd_probe_image`, `cmd_probe_audio`).
- **Pipeline de video en Desktop 2.0:** usa **FFmpeg / ffprobe** desacoplados en `crates/video-engine`, el extractor opcional **`yt-dlp`** en `crates/social-import` (verificado por SHA-256 y ejecutado con `--no-cookies-from-browser`), un directorio temporal por trabajo servido mediante el protocolo local `stiksound-job://` y `libwebp` (`webp-animation`) para codificar WebP animado dentro de los `500 KiB`.

---

## Mapa del repositorio

```text
apps/web          PWA. WebMediaEngine. Sin URLs de MyInstants. Sin WebM transparente.
apps/extension    MV3 popup, panel lateral y pestaña editor. MyInstants. Sin cámara ni video stickers.
apps/desktop      Tauri. Editor de video FFmpeg, WebP animado, biblioteca en disco.
apps/cli          CLI Node 22 y servidor MCP stdio.
packages/core     Modelo de proyecto, límites, perfiles de exportación y casos de uso.
packages/ui       Editor React compartido, UI de biblioteca, 9 idiomas.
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

## Desarrollo

Requisitos: **Node.js 22+**, **npm** y **Rust stable**. Para compilar Tauri en Linux pueden requerirse las dependencias indicadas en la [documentación oficial de Tauri](https://v2.tauri.app/start/prerequisites/). FFmpeg es necesario para las pruebas de la CLI y el editor de video en escritorio, **no** para la app web ni para la extensión.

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

Para probar la extensión descomprimida en desarrollo: ejecuta `npm run build --workspace=@stiksound/extension` (o `dev` para modo watch) y carga la carpeta `apps/extension/dist` en `chrome://extensions/` con el **Modo de desarrollador** activado.

</details>

---

## Instalación

Descarga las versiones oficiales desde [**GitHub Releases**](https://github.com/SilverFeit/StikSound/releases/latest) (con verificación `SHA256SUMS.txt`):

### Windows y macOS (App de escritorio 2.0)

1. Abre [**Releases**](https://github.com/SilverFeit/StikSound/releases/latest) y descarga el instalador para tu sistema:
   - **Windows 10/11 (x64):** instalador `.exe` (NSIS), `.msi` o versión portable (incluyen FFmpeg listo para usar).
   - **macOS (Universal):** `.dmg` o `.app.zip`. Arrastra `StikSound.app` a Aplicaciones. Si aparece un aviso de desarrollador no verificado: clic derecho → **Abrir**. Para el editor de video en macOS se usa FFmpeg del sistema (p. ej. `brew install ffmpeg`).
2. Al abrir StikSound, el modo clásico funciona de inmediato; el extractor de enlaces públicos (`yt-dlp`) solo se descarga si tú decides instalarlo dentro del diálogo de importación.

### Extensión de Chrome, Edge o Brave

1. Descarga `StikSound-*-chrome-extension.zip` desde [**Releases**](https://github.com/SilverFeit/StikSound/releases/latest) y descomprímelo en una carpeta permanente.
2. Abre `chrome://extensions/` y activa **Modo de desarrollador**.
3. Pulsa **Cargar descomprimida** y elige esa carpeta.

### CLI y servidor MCP

Descarga `StikSound-*-cli.zip` (requiere **Node.js 22+** y **FFmpeg**) y ejecuta `bin/stiksound doctor` (o `bin\stiksound.cmd doctor` en Windows). Consulta la sección avanzada arriba o [**apps/cli/README.md**](apps/cli/README.md).

---

## Privacidad y seguridad

- No existe un servidor de StikSound: tus imágenes, GIFs, videos, audios y grabaciones de cámara/micrófono se procesan localmente en tu dispositivo.
- La biblioteca local solo se activa si tú das permiso y permanece únicamente en tu dispositivo.
- La importación de enlaces públicos de Instagram y TikTok en escritorio es **opcional**, no usa cookies ni cuentas privadas y borra los archivos temporales automáticamente al cerrar o reiniciar.
- La comprobación de actualizaciones solo consulta la última versión publicada en GitHub sin enviar ninguno de tus archivos.
- Los sonidos de MyInstants y los videos públicos procesados pertenecen a sus respectivos autores.

---

## Solución de problemas

| Problema | Causa probable | Qué hacer |
| --- | --- | --- |
| Enlace de Instagram o TikTok rechazado en Web o Extensión | Esa función solo está disponible en la app de escritorio | Descarga el video primero y ábrelo como archivo local, o usa StikSound Desktop. |
| Pide instalar el extractor al pegar un enlace social | No viene preinstalado por defecto | Pulsa **Instalar** en la ventana de importación, o importa un video ya descargado en tu PC. |
| Falta FFmpeg al editar video en macOS | macOS no trae FFmpeg preinstalado | Instala FFmpeg con `brew install ffmpeg` y vuelve a abrir StikSound. |
| El WebP animado falla o pesa más de 500 KB | El clip es demasiado largo o tiene mucho movimiento | Recorta el tramo a menos segundos (p. ej. 5 s) o expórtalo como video MP4/WebM. |
| El MP4 se envía como video normal en WhatsApp | Lo pegaste en el chat, o la cuenta aún no tiene el botón de sonido | En Android o iPhone, guárdalo en la galería y usa *Stickers → Crear → elegir el video → conservar el sonido original*. No funciona en WhatsApp Desktop ni en WhatsApp Web. |
| Enlace de MyInstants rechazado en la Web | Restricción de seguridad del navegador | Descarga el MP3 en MyInstants y súbelo como archivo, o usa la extensión/escritorio. |
| La biblioteca aparece vacía en el navegador | Rechazaste el permiso o borraste los datos del sitio | Acepta el aviso al abrir Biblioteca; si limpias el navegador seguido, usa la app de escritorio o guarda `.stiksound.zip`. |

---

## Más documentación y licencia

- English README: [**README.en.md**](README.en.md)
- README em Português: [**README.pt.md**](README.pt.md)
- Manual completo de la CLI y configuración MCP: [**apps/cli/README.md**](apps/cli/README.md)
- Avisos de terceros y licencias: [**docs/legal/THIRD_PARTY.md**](docs/legal/THIRD_PARTY.md)

Licencia dual a tu elección: **MIT OR Apache-2.0** ([LICENSE-MIT](LICENSE-MIT) | [LICENSE-APACHE](LICENSE-APACHE)).
