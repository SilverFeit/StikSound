<div align="center">

<img src="docs/assets/app-icon.svg" alt="StikSound App Icon" width="120" height="120" />

# StikSound

**Crea stickers locales a partir de una imagen cuadrada, un GIF o (donde esté soportado) un video corto o toma de cámara con un sonido de hasta 5 o 10 segundos; además, en StikSound 2.0 (escritorio) puedes importar enlaces públicos de Instagram/TikTok y exportar WebP animado, y en la CLI generar stickers de texto, packs masivos y usar MCP.**

[![Usar en la Web](https://img.shields.io/badge/Usar%20en%20la%20Web-GitHub%20Pages-0ea5e9?style=for-the-badge&logo=githubpages&logoColor=white)](https://silverfeit.github.io/StikSound/)
[![Descargar](https://img.shields.io/github/v/release/SilverFeit/StikSound?style=for-the-badge&label=Descargar&color=25D366)](https://github.com/SilverFeit/StikSound/releases/latest)

[![Platforms](https://img.shields.io/badge/Platforms-Web%20%7C%20Windows%20%7C%20macOS%20%7C%20Chrome%20%7C%20CLI%20%26%20MCP-25D366?style=flat-square)](#web-vs-instalar)
[![Local Processing](https://img.shields.io/badge/Procesamiento-100%25%20local-10b981?style=flat-square)](#privacidad)
[![License](https://img.shields.io/badge/License-MIT%20OR%20Apache--2.0-6366f1?style=flat-square)](LICENSE-MIT)

[**Usar en la Web**](https://silverfeit.github.io/StikSound/) · [**Descargar**](https://github.com/SilverFeit/StikSound/releases/latest) · [**Biblioteca**](#biblioteca) · [**CLI y MCP**](#cli-y-mcp) · [**Guía paso a paso**](#paso-a-paso-sticker-clásico) · [**Cómo funciona**](#cómo-funciona) · [**Desarrollo**](#desarrollo)

**🌐 Idioma / Language / Idioma:** **🇪🇸 Español (Principal)** · [**🇺🇸 English**](README.en.md) · [**🇧🇷 Português**](README.pt.md)

</div>

---

## Web vs. instalar

Puedes usar **StikSound directamente en el navegador** sin instalar nada (PC, Android y iPhone como PWA), elegir la extensión de Chrome (vista emergente, panel lateral y pestaña completa `editor.html`), instalar **StikSound 2.0** en Windows/macOS o automatizar lotes con la CLI/MCP. Todas las superficies guardan tus archivos en una **biblioteca local opt-in** (IndexedDB en navegador/extensión; carpeta en disco en escritorio), mientras que el **editor de video 2.0** con zoom, paso cuadro a cuadro, enlaces públicos de Instagram/TikTok y exportación a WebP animado es exclusivo de la app de escritorio.

> [!IMPORTANT]
> **Versión Web ([silverfeit.github.io/StikSound](https://silverfeit.github.io/StikSound/)) y enlaces de MyInstants:** por las reglas CORS de los navegadores, MyInstants bloquea descargas directas desde páginas web estáticas. En la web debes subir un audio ya descargado (`MP3`, `WAV`, `M4A`, `OGG`, `AAC`), grabar con micrófono o usar el audio de un video corto local. Para pegar enlaces directos de MyInstants, instala la [app de escritorio o la extensión de Chrome](https://github.com/SilverFeit/StikSound/releases/latest).

| Capacidad | Web (GitHub Pages / PWA) | Extensión de Chrome | Desktop 2.0 | CLI / MCP |
| --- | --- | --- | --- | --- |
| Instalación | Ninguna ([silverfeit.github.io/StikSound](https://silverfeit.github.io/StikSound/)) | `StikSound-*-chrome-extension.zip` descomprimida | Instaladores de Windows y macOS en Releases | `StikSound-*-cli.zip`, Node.js 22+ y FFmpeg en `PATH` |
| Procesamiento | En el dispositivo | En el dispositivo | En el dispositivo | En el dispositivo |
| PNG, JPG, WebP estático, GIF | Sí | Sí | Sí | Sí |
| Video local como fuente (`mp4`, `mov`, `m4v`, `webm`) | Sí, motor web clásico. Sin editor FFmpeg | No. `videoStickers` no está habilitado | Sí, trabajo efímero con FFmpeg | Sí, como entrada de `create` y `pack` |
| Foto y video desde cámara | Sí | No. Sin puente de cámara | Sí | No |
| Micrófono | Sí. Corta a los 30 s; el editor recorta a 5 s o 10 s | Sí, mismo límite de 30 s | Sí, mismo límite de 30 s | No. Solo archivos de audio |
| Pegar URL de MyInstants | No. CORS del navegador. Descarga el archivo primero | Sí | Sí | Sí |
| URL pública de Instagram o TikTok | No | No | Sí. `yt-dlp` fijado opcional, instalación explícita, SHA-256, sin cookies | No |
| Ventana de exportación `5s \| 10s` (por defecto 10 s) | Sí | Sí | Sí | Sí (`-d`) |
| WebM transparente (VP9 + alfa) | No. Web fuerza `transparentVideo: false` y exporta MP4 | Sí, cuando el codificador del navegador lo soporta | Sí | Sí (`video-webm-alpha`) |
| MP4 con fondo sólido (matte) | Sí | Sí | Sí | Sí |
| WebP estático, sin audio, `<= 100 KiB`, 512 px | Sí | Sí | Sí | Sí (`standard-webp`) |
| WebP animado, sin audio, `512×512`, `<= 500 KiB` | No | No | Sí. Ruta GIF y editor de video | No. No está en `ENABLED_PROFILES` |
| Sticker de texto (`--text`) y packs (`pack`) | No | No | No | Sí |
| Paquete de sonido / proyecto `.stiksound.zip` | Sí | Sí | Sí | Sí |
| Biblioteca local | Sí. IndexedDB tras consentimiento | Sí. IndexedDB tras consentimiento | Sí. Carpeta `library/` en datos de app tras consentimiento | No |
| Servidor MCP stdio | No | No | No | Sí. 8 herramientas |
| Copiar video al portapapeles | Mejor esfuerzo. En móviles usa la hoja de compartir | Mejor esfuerzo | Sí, comando nativo de portapapeles | `--copy` |
| FFmpeg requerido | No | No | Sí para el editor de video y WebP animado. Instaladores Windows incluyen binarios LGPL compartidos fijados; macOS usa FFmpeg del sistema o `STIKSOUND_FFMPEG` | Sí |
| `yt-dlp` requerido | No | No | Solo si el usuario importa una URL social. Nunca viene empaquetado | No |

---

## Qué hace

StikSound reúne en un flujo 100 % local cuatro herramientas complementarias:

- **Stickers clásicos con sonido (`5s | 10s`):** combina una imagen (`PNG` con alfa, `JPG`, `WebP` o `GIF` animado) o un clip corto donde esté soportado con un audio local (`MP3`, `WAV`, `OGG`, `M4A`, `AAC`), grabación de micrófono (hasta 30 s antes del recorte) o un enlace de MyInstants (extensión, escritorio y CLI).
- **Editor de video 2.0 (Desktop):** importa clips locales (`MP4`, `MOV`, `M4V`, `WebM`), grabaciones de cámara o enlaces públicos de Instagram (Reels, videos y publicaciones de foto públicas) y TikTok; permite encuadre `1:1` con zoom `1.0×–4.0×`, recorte cuadro a cuadro, tres modos de audio (**Original**, **Reemplazar** con desfase o **Sin audio**) y exportación a **WebP animado**, **MP4** o **WebM transparente**.
- **Biblioteca local y proyectos `.stiksound.zip`:** guarda tus stickers y sonidos favoritos en el dispositivo tras aceptar el consentimiento, organízalos en colecciones y guarda proyectos portables editables.
- **CLI headless y servidor MCP:** genera stickers desde archivos o texto (`--text`), crea packs completos desde carpetas (`stiksound pack`) y conecta clientes de IA por `stdio` con 8 herramientas locales.
- **Interfaz en 9 idiomas:** `ES`, `EN`, `PT`, `FR`, `DE`, `IT`, `RU`, `ZH` y `AR`, seleccionables desde `⋯`.

> [!WARNING]
> **Compatibilidad real con WhatsApp (no confundas los formatos):**
> - **MP4 con sonido:** a día de hoy, subir el MP4 como sticker con sonido **solo funciona directamente desde Android con WhatsApp Beta** (*Stickers → Crear → elegir MP4 en galería*) y únicamente si Meta activó la función en esa cuenta. **No funciona en WhatsApp Desktop, WhatsApp Web ni iPhone (iOS).** Enviar o pegar el MP4 en un chat siempre lo manda como un video normal.
> - **WebP animado (Desktop):** archivo de sticker animado **sin audio** (`512×512`, `<= 500 KiB`) compatible con los límites de stickers de WhatsApp. No lleva sonido.
> - **WebP estático:** imagen fija sin audio (`<= 100 KiB`).
> - **Paquete `.stiksound.zip` / `sound-bundle`:** contiene `sticker.webp` + `sound.ogg` (Opus, 48 kHz, mono, 64 kbps) + `manifest.json`. WhatsApp no importa ese ZIP como un sticker con sonido unificado.
> - **`native-sound-sticker`:** permanece deshabilitado porque no existe una API pública de WhatsApp para stickers nativos con audio.

---

## Paso a paso: sticker clásico

1. **Carga el sticker:** pega con `Ctrl + V` / `Cmd + V`, arrastra un archivo a la zona central o haz clic para elegir `PNG`, `JPG`, `WebP` o `GIF`. StikSound inspecciona los bytes reales del archivo para verificar formato, dimensiones, canal alfa y si es un GIF animado.
2. **Encuadra en `1:1`:** si la imagen no es cuadrada, se centra un recorte `1:1` automáticamente. En escritorio/ratón mueve el puntero encima **sin hacer clic** para desplazar el encuadre; en dispositivos táctiles arrastra sobre el visor. La salida no se escala hacia arriba más allá del lado menor, con un tope de `512 × 512 px` y dimensiones pares.
3. **Agrega el audio:** arrastra un archivo (`MP3`, `WAV`, `OGG`, `M4A`, `AAC`), pulsa el botón de audio, graba con el micrófono (se detiene automáticamente a los 30 s para que luego recortes a `5s` o `10s`) o pega una URL válida de MyInstants (en extensión o escritorio).
4. **Recorta la ventana (`5s | 10s`):** la barra inferior dibuja la forma de onda (1024 segmentos). Si es un GIF animado, la duración mínima de recorte respeta al menos **un ciclo completo del GIF** (nunca por debajo de `100 ms` ni por encima del tope activo de `5 s` o `10 s`).
5. **Elige transparente o fondo sólido (matte):** donde exista soporte para WebM VP9 con canal alfa (extensión, escritorio y CLI; en la web se fuerza `transparentVideo: false` y se exporta MP4), puedes elegir **Transparente** o un color de fondo sólido para MP4.
6. **Previsualiza, copia o descarga:**
   - `➔` genera la exportación compatible e intenta copiarla al portapapeles (en dispositivos táctiles abre `navigator.share` cuando el navegador permite compartir archivos; en escritorio usa copia nativa).
   - `⬇` abre la descarga directa en el formato elegido (`MP4`, `WebM`, `ZIP` o `WebP`).
   - `✕` limpia el espacio de trabajo actual.

---

## Paso a paso: video, cámara y enlaces sociales (Desktop 2.0)

El editor de video avanzado solo está activo cuando existe el puente `shell.socialVideo` en la **app de escritorio 2.0**:

- **Fuentes admitidas:** archivo local (`MP4`, `MOV`, `M4V`, `WebM`), arrastrar y soltar desde el sistema operativo (importa por ruta manteniendo el archivo en disco), grabación directa con la cámara o enlace público HTTPS de **Instagram** (Reels, videos o publicaciones de foto públicas) y **TikTok**.
  - *Nota de plataforma:* la **versión web** (`videoStickers: true`) acepta videos locales cortos y cámara usando el motor web clásico (`WebMediaEngine`), pero **no** tiene este editor FFmpeg con zoom/paso de cuadro/Audio Mode, enlaces sociales ni WebP animado. La **extensión de Chrome** no tiene ni cámara ni importación de videos.
- **Encuadre `1:1` con zoom:** ajusta el zoom entre `1.0×` y `4.0×`, arrastra el encuadre, centra o restablece la vista.
- **Recorte temporal y paso cuadro a cuadro:** recorre la línea de tiempo dentro del clip fuente (hasta 3 minutos) y avanza o retrocede fotograma a fotograma para clavar el inicio exacto de tu ventana de `5 s` o `10 s`.
- **Tres modos de audio:**
  - **Original:** usa la pista de audio del propio video.
  - **Reemplazar:** sustituye el audio con un archivo local, micrófono o MyInstants y ajusta un **desfase (`offset`)** respecto al video.
  - **Sin audio (`Mute`):** exporta sin pista de audio (no inventa una pista de silencio artificial cuando no hay sonido).
- **Caché efímero por trabajo:** el video fuente vive en un directorio temporal aislado por trabajo y se borra automáticamente al cancelar, reiniciar o cerrar la aplicación. Nunca se guarda dentro de `.stiksound.zip`.
- **Exportación:** desde este editor puedes exportar **WebP animado** (`512×512`, `<= 500 KiB`, sin audio), **MP4** o **WebM transparente**.

---

## Biblioteca

StikSound incluye una biblioteca local opcional para reutilizar stickers, GIFs, videos y audios sin volver a buscarlos:

- **Consentimiento previo:** al abrir **Biblioteca** por primera vez, el almacenamiento solo se crea si aceptas. Si lo rechazas, no se crea ninguna carpeta ni base de datos y el flujo de **Crear** sigue funcionando igual.
- **Dónde viven los archivos:**
  - **Web y Extensión:** en el almacenamiento del origen (`IndexedDB`); si limpias los datos del sitio en el navegador, esas copias locales pueden desaparecer.
  - **Desktop:** en el directorio de datos de la app (`app.stiksound.desktop`) bajo la carpeta `library/`. La pantalla de Biblioteca muestra la ruta y ofrece el botón **Abrir carpeta**.
- **Autoguardado configurable:** el autoguardado al importar viene activado por defecto tras aceptar, y puedes pausarlo o reanudarlo sin borrar los archivos guardados.
- **Organización y resiliencia:** separa **Imágenes**, **GIFs**, **Videos** (cuando `videoStickers` está activo) y **Audios**; permite marcar favoritos (`★`), crear/renombrar/eliminar colecciones, renombrar assets y buscar por nombre, con deduplicación por `SHA-256`. Si falta un archivo en disco o una fila del catálogo está dañada, se muestra claramente como faltante o inválida sin simular éxito y permite limpiarla. **Nada de la biblioteca se sube a internet.**

---

## Proyectos

Los proyectos guardados usan la extensión **`.stiksound.zip`** (esquema `1.0` y `2.0`), con validación anti *path traversal* al abrirse:

```text
manifest.json
assets/<archivo-visual>
assets/<archivo-de-audio>
```

El `manifest.json` almacena metadatos de los assets, dimensiones, transparencia, `start_ms`, `end_ms`, volumen, `fade_in_ms`, `fade_out_ms`, encuadre (`crop_x`, `crop_y`) y perfil de exportación. En el esquema `2.0` añade los campos de edición de video (`crop_zoom`, `video_start_ms`, `video_end_ms`, `audio_mode`, `audio_offset_ms` y procedencia social). Los archivos de video fuente importados desde redes sociales **no** se guardan dentro del `.stiksound.zip`.

---

## Formatos y límites

### Límites de entrada y validación

| Regla | Límite (`limits.ts`) |
| --- | --- |
| Archivo de imagen | `20 MB` |
| Lado máximo de imagen | `8000 px` |
| Imagen decodificada | `40 megapíxeles` |
| Cuadros en GIF | `300` cuadros (topes de lienzo `64 MiB`, `16.777.216 px`/cuadro, `256 MiB` decodificados) |
| Archivo de audio | `25 MB` |
| Duración máxima de audio | `3 minutos` (`180.000 ms`) |
| Selección más corta | `100 ms`, excepto en GIF animado |
| Selección más corta en GIF animado | Un ciclo completo del GIF, nunca por debajo de `100 ms` ni por encima del tope activo de `5 s` o `10 s` |
| Ventana de sticker exportada | `5 s` o `10 s` (por defecto `10 s`) |
| Cuadrado de salida | Hasta `512 × 512 px`, dimensiones pares, sin escalado hacia arriba más allá del lado menor |
| Toma de micrófono | Se detiene a los `30 s`; luego recortas a `5 s` o `10 s` |
| Video fuente | `100 MB`, `3 minutos` (`180.000 ms`), `4096 px` en el lado mayor |
| Zoom de recorte (editor de video desktop) | `1.0` a `4.0` |
| WebP estático | `100 KiB` (`102.400 B`) |
| WebP animado | `500 KiB` (`512.000 B`), duración mínima de cuadro `8 ms` |
| ZIP de proyecto | `100 MB` sin comprimir, `32` archivos, rutas verificadas contra *path traversal* |
| MyInstants | Solo HTTPS (`myinstants.com` y `www.myinstants.com`), sin usuario embebido, puerto `443`, máx. `2` redirecciones, `25 MB`, `20 s` |
| Importación social | Solo hosts públicos de Instagram y TikTok (`social-url-policy.ts`), máx. `4` redirecciones, resolución DNS que rechaza IPs privadas/loopback, sin cookies |

Base de audio para exportación: **48 kHz mono** (Opus a 64 kbps en paquetes de sonido). Forma de onda: **1024 picos**. Tolerancia de validación de duración: **±50 ms**.

### Formatos de salida

| Formato / Perfil | Dónde está disponible | Qué contiene |
| --- | --- | --- |
| **MP4 (`video-mp4`)** | Web, Extensión, Desktop, CLI | Video cuadrado `1:1` sobre fondo sólido (matte) con audio AAC (o fallback Opus en WebCodecs cuando aplica). |
| **WebM transparente (`video-webm-alpha`)** | Extensión, Desktop, CLI | Video VP9 con canal alfa + audio Opus cuando el codificador del entorno lo soporta. |
| **WebP animado (`animated-webp`)** | Solo Desktop 2.0 | Sticker animado `512×512`, `<= 500 KiB`, **sin pista de audio**. |
| **WebP estático (`standard-webp`)** | Web, Extensión, Desktop, CLI | Sticker fijo `1:1` hasta `512 px`, `<= 100 KiB`, **sin audio**. |
| **Paquete de sonido (`sound-bundle` / `.stiksound.zip`)** | Web, Extensión, Desktop, CLI | `sticker.webp` + `sound.ogg` (48 kHz mono, 64 kbps) + `manifest.json`, o proyecto editable `.stiksound.zip`. |

---

## CLI y MCP

La CLI multiplataforma (`Node.js 22+` y `FFmpeg` en `PATH`) permite automatizar stickers individuales, renderizar texto (`--text`), convertir carpetas completas en packs (`stiksound pack`) y exponer un servidor MCP local por `stdio`.

```bash
# Verificar entorno (Node, FFmpeg, ffprobe, códecs, WebP WASM y texto)
stiksound doctor

# Buscar sonidos en MyInstants
stiksound search "vine boom" --limit 5

# Crear MP4 desde archivo local + audio
stiksound create cat.png -a boom.mp3 --trim loudest -d 5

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

Configuración rápida de ejemplo (`mcpServers`), o ejecuta `stiksound mcp --print-config` para imprimir la plantilla con tu ruta real:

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

## Cómo funciona

StikSound mantiene las reglas de dominio en `packages/core` y separa dos pipelines locales:

- **Pipeline clásico (Web, Extensión, Desktop clásico y CLI):** lee y valida los bytes de cabecera, calcula el recorte cuadrado `1:1`, decodifica los cuadros del GIF manteniendo sus retardos para cubrir la ventana seleccionada, decodifica/mezcla el audio a **48 kHz mono** y calcula los 1024 picos de la forma de onda. Luego multiplexa localmente mediante **WebCodecs** (`mp4-muxer` para H.264/AAC o `webm-muxer` para VP9/Opus) con respaldo `canvas + MediaRecorder`. En escritorio, el sondeo clásico puede ejecutarse directamente en Rust (`cmd_probe_image`, `cmd_probe_audio`).
- **Pipeline de video en Desktop 2.0:** usa **FFmpeg / ffprobe** desacoplados en `crates/video-engine`, el extractor opcional **`yt-dlp`** en `crates/social-import` (verificado por SHA-256 y ejecutado con `--no-cookies-from-browser`), un espacio de trabajo efímero por job servido por el protocolo local `stiksound-job://` para la vista previa, y `libwebp` (`webp-animation`) para codificar WebP animado dentro de los `500 KiB`.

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

Requisitos: **Node.js 22+**, **npm** y **Rust stable**. Para compilar Tauri en Linux pueden requerirse las dependencias de sistema indicadas en la [documentación oficial de Tauri](https://v2.tauri.app/start/prerequisites/). FFmpeg es necesario para las pruebas de la CLI y para las funciones de video en escritorio, **no** para la app web ni para la extensión.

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

---

## Instalación

Descarga los binarios oficiales desde [**GitHub Releases**](https://github.com/SilverFeit/StikSound/releases/latest) (todos incluyen verificación en `SHA256SUMS.txt`):

| Plataforma | Archivos en el Release | Notas |
| --- | --- | --- |
| **Windows 10/11 (x64)** | `StikSound-<version>-windows-x64.exe` *(portable)*, `StikSound-<version>-windows-x64-setup.exe` *(NSIS)*, `StikSound-<version>-windows-x64.msi` *(MSI)* | Los instaladores de Windows empaquetan binarios compartidos de FFmpeg LGPL fijados. |
| **macOS (Universal)** | `StikSound-<version>-macos-universal.dmg`, `StikSound-<version>-macos-universal.app.zip` | Arrastra `StikSound.app` a Aplicaciones. Si Gatekeeper avisa de desarrollador no verificado: clic derecho → **Abrir**. Usa FFmpeg del sistema o `STIKSOUND_FFMPEG` para el editor de video. |
| **Chrome / Edge / Brave** | `StikSound-<version>-chrome-extension.zip` | Descomprime en una carpeta permanente y cárgala desde `chrome://extensions/` → **Cargar descomprimida**. |
| **CLI / MCP** | `StikSound-<version>-cli.zip` | Requiere Node.js 22+ y FFmpeg en `PATH`. Ejecuta `bin/stiksound` o `bin\stiksound.cmd`. |

Tras instalar la app de escritorio, el modo clásico funciona de inmediato; el editor de video y WebP animado usan FFmpeg, y las URLs sociales usan el extractor opcional bajo demanda (opt-in).

---

## Privacidad

- No existe un servidor de medios de StikSound: tus imágenes, GIFs, videos y audios se procesan localmente en tu dispositivo.
- La biblioteca local permanece en tu dispositivo (`IndexedDB` en navegador/extensión o carpeta `library/` en escritorio).
- Las capturas de cámara y micrófono son flujos locales de `getUserMedia`.
- Las descargas sociales en escritorio son **opt-in**, solo aceptan URLs públicas permitidas de Instagram/TikTok, no usan cookies y se almacenan en archivos efímeros que se eliminan al terminar o cerrar.
- La comprobación opcional de actualizaciones consulta únicamente `https://api.github.com/repos/SilverFeit/StikSound/releases/latest` sin enviar medios y guarda el resultado localmente.
- Los sonidos descargados de MyInstants y los videos públicos procesados pertenecen a sus respectivos propietarios.

---

## Solución de problemas

| Problema | Causa probable | Qué hacer |
| --- | --- | --- |
| URL social rechazada en Web o Extensión | Instagram/TikTok solo está disponible en Desktop 2.0 | Descarga el video primero y úsalo como archivo local (Web/Desktop), o abre la app de escritorio. |
| Falta el extractor (`yt-dlp`) al importar URL social | Nunca viene preinstalado por defecto | Pulsa **Instalar** en el diálogo de importación social para descargar la versión fijada con SHA-256, o instala `yt-dlp` en tu `PATH` / `STIKSOUND_YTDLP`. |
| Falta FFmpeg en escritorio o en `stiksound doctor` | En macOS no está en `PATH`, o el CLI no lo encuentra | Instala FFmpeg (`brew install ffmpeg` / `winget install Gyan.FFmpeg`) o apunta `STIKSOUND_FFMPEG` y `STIKSOUND_FFPROBE` al binario. |
| La biblioteca está vacía o pide permiso otra vez | Rechazaste el consentimiento o limpiaste los datos del sitio | Acepta el diálogo al entrar en Biblioteca; en navegador usa escritorio o `.stiksound.zip` si limpias cookies/IndexedDB con frecuencia. |
| El WebP animado falla o supera `500 KiB` | El clip es demasiado largo, complejo o rápido | Recorta la duración a menos segundos, usa un fragmento más corto o exporta como MP4 / WebM. |
| Video fuente sin pista de audio | El clip elegido es mudo | Selecciona **Reemplazar** para ponerle un audio local/MyInstants/micrófono, o exporta en modo **Sin audio** en escritorio. |
| El MP4 se envía como video normal en WhatsApp | Lo pegaste en el chat o usas PC/Web/iPhone | Usa Android con WhatsApp Beta en *Stickers → Crear → galería*, o exporta un WebP animado silencioso en Desktop. |
| Enlace de MyInstants rechazado en la Web | Restricción CORS del navegador | Descarga el MP3 desde MyInstants y cárgalo como archivo local, o usa la extensión/escritorio. |

---

## Más documentación y licencia

- English README: [**README.en.md**](README.en.md)
- README em Português: [**README.pt.md**](README.pt.md)
- Manual completo de la CLI y configuración MCP: [**apps/cli/README.md**](apps/cli/README.md)
- Avisos de terceros y licencias: [**docs/legal/THIRD_PARTY.md**](docs/legal/THIRD_PARTY.md)

Licencia dual a tu elección: **MIT OR Apache-2.0** ([LICENSE-MIT](LICENSE-MIT) | [LICENSE-APACHE](LICENSE-APACHE)).
