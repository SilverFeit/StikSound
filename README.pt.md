<div align="center">

<img src="docs/assets/app-icon.svg" alt="StikSound App Icon" width="120" height="120" />

# StikSound

**Crie figurinhas locais a partir de uma imagem quadrada, GIF ou (onde suportado) vídeo curto ou captura de câmera com até 5 ou 10 segundos de áudio — além de links públicos do Instagram/TikTok e WebP animado exclusivos no StikSound 2.0 (desktop), e stickers de texto, pacotes em lote e MCP na CLI.**

[![Usar na Web](https://img.shields.io/badge/Usar%20na%20Web-GitHub%20Pages-0ea5e9?style=for-the-badge&logo=githubpages&logoColor=white)](https://silverfeit.github.io/StikSound/)
[![Baixar](https://img.shields.io/github/v/release/SilverFeit/StikSound?style=for-the-badge&label=Baixar&color=25D366)](https://github.com/SilverFeit/StikSound/releases/latest)

[![Platforms](https://img.shields.io/badge/Platforms-Web%20%7C%20Windows%20%7C%20macOS%20%7C%20Chrome%20%7C%20CLI%20%26%20MCP-25D366?style=flat-square)](#web-vs-instalar)
[![Local Processing](https://img.shields.io/badge/Processamento-100%25%20local-10b981?style=flat-square)](#privacidade)
[![License](https://img.shields.io/badge/License-MIT%20OR%20Apache--2.0-6366f1?style=flat-square)](LICENSE-MIT)

[**Usar na Web**](https://silverfeit.github.io/StikSound/) · [**Baixar**](https://github.com/SilverFeit/StikSound/releases/latest) · [**Biblioteca**](#biblioteca) · [**CLI e MCP**](#cli-e-mcp) · [**Guia passo a passo**](#passo-a-passo-sticker-clássico) · [**Como funciona**](#como-funciona) · [**Desenvolvimento**](#desenvolvimento)

**🌐 Idioma / Language / Idioma:** [**🇪🇸 Español (Principal)**](README.md) · [**🇺🇸 English**](README.en.md) · **🇧🇷 Português**

</div>

---

## Web vs. instalar

Você pode usar o **StikSound diretamente no navegador** sem instalar nada (PC, Android e iPhone como PWA), usar a extensão do Chrome (popup da barra, painel lateral e aba completa `editor.html`), instalar o **StikSound 2.0** no Windows/macOS ou automatizar em lote com a CLI/MCP. Todas as interfaces gráficas oferecem uma **biblioteca local opt-in** (IndexedDB no navegador/extensão; pasta `library/` no desktop), enquanto o **editor de vídeo 2.0** com zoom, avanço quadro a quadro, links públicos do Instagram/TikTok e exportação para WebP animado é exclusivo do app de desktop.

> [!IMPORTANT]
> **Versão Web ([silverfeit.github.io/StikSound](https://silverfeit.github.io/StikSound/)) e links do MyInstants:** por regras de segurança CORS dos navegadores, o MyInstants bloqueia downloads diretos em páginas web estáticas. Na versão web, envie um áudio já baixado (`MP3`, `WAV`, `M4A`, `OGG`, `AAC`), grave pelo microfone ou extraia o áudio de um vídeo curto local. Para colar links diretos do MyInstants, instale o [App de Desktop ou a Extensão do Chrome](https://github.com/SilverFeit/StikSound/releases/latest).

| Recurso | Web (GitHub Pages / PWA) | Extensão do Chrome | Desktop 2.0 | CLI / MCP |
| --- | --- | --- | --- | --- |
| Instalação | Nenhuma ([silverfeit.github.io/StikSound](https://silverfeit.github.io/StikSound/)) | `StikSound-*-chrome-extension.zip` descompactada | Instaladores de Windows e macOS em Releases | `StikSound-*-cli.zip`, Node.js 22+ e FFmpeg no `PATH` |
| Processamento | No dispositivo | No dispositivo | No dispositivo | No dispositivo |
| PNG, JPG, WebP estático, GIF | Sim | Sim | Sim | Sim |
| Vídeo local como fonte (`mp4`, `mov`, `m4v`, `webm`) | Sim, motor web clássico. Não é o editor FFmpeg | Não. `videoStickers` não está habilitado | Sim, trabalho efêmero com FFmpeg | Sim, como entrada de `create` e `pack` |
| Foto e vídeo pela câmera | Sim | Não. Sem ponte de câmera | Sim | Não |
| Microfone | Sim. Para em 30 s; o editor recorta para 5 s ou 10 s | Sim, mesmo limite de 30 s | Sim, mesmo limite de 30 s | Não. Apenas arquivos de áudio |
| Colar URL do MyInstants | Não. CORS do navegador. Baixe o arquivo antes | Sim | Sim | Sim |
| URL pública do Instagram ou TikTok | Não | Não | Sim. `yt-dlp` fixado opcional, instalação explícita, SHA-256, sem cookies | Não |
| Janela de exportação `5s \| 10s` (padrão 10 s) | Sim | Sim | Sim | Sim (`-d`) |
| WebM transparente (VP9 + alfa) | Não. Web força `transparentVideo: false` e exporta MP4 | Sim, quando o codificador do navegador suporta | Sim | Sim (`video-webm-alpha`) |
| MP4 com fundo sólido (matte) | Sim | Sim | Sim | Sim |
| WebP estático, sem áudio, `<= 100 KiB`, 512 px | Sim | Sim | Sim | Sim (`standard-webp`) |
| WebP animado, sem áudio, `512×512`, `<= 500 KiB` | Não | Não | Sim. Caminho de GIF e editor de vídeo | Não. Não está em `ENABLED_PROFILES` |
| Sticker de texto (`--text`) e pacotes (`pack`) | Não | Não | Não | Sim |
| Pacote de som / projeto `.stiksound.zip` | Sim | Sim | Sim | Sim |
| Biblioteca local | Sim. IndexedDB após consentimento | Sim. IndexedDB após consentimento | Sim. Pasta `library/` nos dados do app após consentimento | Não |
| Servidor MCP stdio | Não | Não | Não | Sim. Oito ferramentas |
| Copiar vídeo para a área de transferência | Melhor esforço. Celulares usam a folha de compartilhamento | Melhor esforço | Sim, comando nativo da área de transferência | `--copy` |
| FFmpeg exigido | Não | Não | Sim para o editor de vídeo e WebP animado. Instaladores Windows trazem binários LGPL compartilhados fixados; macOS usa FFmpeg do sistema ou `STIKSOUND_FFMPEG` | Sim |
| `yt-dlp` exigido | Não | Não | Apenas se o usuário importar uma URL social. Nunca vem empacotado | Não |

---

## O que faz

O StikSound reúne quatro fluxos 100% locais em um mesmo modelo de projeto:

- **Figurinhas clássicas com som (`5s | 10s`):** combine uma imagem (`PNG` com alfa, `JPG`, `WebP` ou `GIF` animado) ou um clipe curto onde suportado com um áudio local (`MP3`, `WAV`, `OGG`, `M4A`, `AAC`), gravação de microfone (até 30 s antes do recorte) ou link do MyInstants (extensão, desktop e CLI).
- **Editor de vídeo 2.0 (Desktop):** importe clipes locais (`MP4`, `MOV`, `M4V`, `WebM`), gravações de câmera ou links públicos do **Instagram** (Reels, vídeos e publicações de foto públicas) e **TikTok**; ajuste o enquadramento `1:1` com zoom `1.0×–4.0×`, recorte quadro a quadro, escolha entre áudio **Original**, **Substituir** (com desfase/offset) ou **Sem áudio** e exporte **WebP animado**, **MP4** ou **WebM transparente**.
- **Biblioteca local e projetos `.stiksound.zip`:** guarde figurinhas e sons reutilizáveis no dispositivo após consentimento, organize em coleções e salve projetos portáteis editáveis.
- **CLI headless e servidor MCP:** crie stickers a partir de texto (`--text`), gere pacotes a partir de pastas (`stiksound pack`) e conecte clientes de IA via `stdio` com oito ferramentas locais.
- **9 idiomas na interface:** `ES`, `EN`, `PT`, `FR`, `DE`, `IT`, `RU`, `ZH` e `AR`, escolhidos em `⋯`.

> [!WARNING]
> **Compatibilidade real com o WhatsApp (não confunda os formatos):**
> - **MP4 com som:** hoje, enviar o MP4 como figurinha com som **só funciona diretamente no Android com WhatsApp Beta** (*Figurinhas → Criar → escolher MP4 na galeria*) e apenas se a Meta tiver liberado o recurso nessa conta. **Não funciona no WhatsApp Desktop, WhatsApp Web nem iPhone (iOS).** Colar ou enviar o MP4 em uma conversa sempre envia um vídeo comum.
> - **WebP animado (Desktop):** arquivo de figurinha animada **sem áudio** (`512×512`, `<= 500 KiB`) dentro dos limites do WhatsApp. Não leva som.
> - **WebP estático:** imagem parada sem áudio (`<= 100 KiB`).
> - **`.stiksound.zip` / `sound-bundle`:** contém `sticker.webp` + `sound.ogg` (Opus, 48 kHz, mono, 64 kbps) + `manifest.json`. O WhatsApp não trata esse ZIP como uma única figurinha com som.
> - **`native-sound-sticker`:** permanece desativado porque não existe API pública do WhatsApp para figurinhas nativas com áudio.

---

## Passo a passo: sticker clássico

1. **Carregue o sticker:** cole com `Ctrl + V` / `Cmd + V`, arraste o arquivo para a área central ou clique para selecionar `PNG`, `JPG`, `WebP` ou `GIF`. O StikSound lê os bytes reais do arquivo para conferir formato, dimensões, canal alfa e se o GIF é animado.
2. **Enquadre em `1:1`:** imagens não quadradas recebem um recorte `1:1` centralizado automaticamente. No desktop, passe o mouse por cima **sem clicar** para deslocar o enquadramento; em telas sensíveis ao toque, arraste no visor. A saída nunca aumenta além do menor lado, com limite de `512 × 512 px` e dimensões pares.
3. **Adicione o áudio:** arraste um arquivo (`MP3`, `WAV`, `OGG`, `M4A`, `AAC`), escolha pelo botão de áudio, grave com o microfone (para sozinho em 30 s para você recortar em `5s` ou `10s`) ou cole uma URL válida do MyInstants (extensão ou desktop).
4. **Recorte a janela (`5s | 10s`):** a barra inferior exibe a forma de onda (1024 picos). Em GIF animado, a seleção mínima respeita pelo menos **um ciclo completo do GIF** (nunca abaixo de `100 ms` e nunca acima do limite ativo de `5 s` ou `10 s`).
5. **Escolha transparência ou fundo sólido (matte):** onde há WebM VP9 com alfa (extensão, desktop e CLI; a versão web força `transparentVideo: false` e exporta MP4), selecione **Transparente** ou uma cor de fundo para o MP4.
6. **Pré-visualize, copie ou baixe:**
   - `➔` gera a exportação compatível e tenta copiar para a área de transferência (em aparelhos móveis usa `navigator.share` quando o compartilhamento de arquivo é aceito; no desktop usa cópia nativa).
   - `⬇` baixa o arquivo no formato escolhido (`MP4`, `WebM`, `ZIP` ou `WebP`).
   - `✕` limpa o projeto atual.

---

## Passo a passo: vídeo, câmera e links sociais (Desktop 2.0)

O editor de vídeo avançado só é ativado quando `shell.socialVideo` está disponível no **Desktop 2.0**:

- **Fontes aceitas:** vídeo local (`MP4`, `MOV`, `M4V`, `WebM`), arrastar e soltar do sistema operacional (importa por caminho mantendo o arquivo no disco), gravação direta pela câmera ou link público HTTPS do **Instagram** (Reels, vídeos ou publicações de foto públicas) e **TikTok**.
  - *Nota de plataforma:* a **versão web** (`videoStickers: true`) aceita vídeos curtos locais e câmera pelo motor web clássico (`WebMediaEngine`), mas **não** possui este editor FFmpeg (Original/Substituir/Sem áudio, zoom, avanço quadro a quadro), links sociais nem WebP animado. A **extensão do Chrome** não tem câmera nem importação de vídeo.
- **Enquadramento `1:1` com zoom:** ajuste o zoom de `1.0×` até `4.0×`, arraste, centralize ou redefina.
- **Linha do tempo e passo quadro a quadro:** navegue dentro do clipe de origem (até 3 minutos) e avance ou volte quadro a quadro para acertar o início da janela de `5 s` ou `10 s`.
- **Três modos de áudio:**
  - **Original:** usa a trilha de áudio do próprio vídeo.
  - **Substituir:** troca o som por um arquivo local, microfone ou MyInstants com ajuste de **desfase (`offset`)**.
  - **Sem áudio (`Mute`):** exporta sem trilha de áudio (não inventa uma faixa de silêncio artificial quando não há som).
- **Cache efêmero por trabalho:** o vídeo de origem fica em um diretório temporário isolado por trabalho e é removido ao cancelar, reiniciar ou fechar o app. Nunca é gravado dentro de `.stiksound.zip`.
- **Exportação:** exporta **WebP animado** (`512×512`, `<= 500 KiB`, sem áudio), **MP4** ou **WebM transparente**.

---

## Biblioteca

O StikSound oferece uma biblioteca local opcional para reaproveitar figurinhas, GIFs, vídeos e áudios sem reimportar tudo:

- **Consentimento prévio:** ao abrir **Biblioteca** pela primeira vez, o armazenamento só é criado se você aceitar. Se recusar, nada é criado e o fluxo **Criar** continua normal.
- **Onde os arquivos ficam:**
  - **Web e Extensão:** no armazenamento da origem (`IndexedDB`); limpar os dados do site no navegador pode apagar essas cópias.
  - **Desktop:** dentro do diretório de dados do app (`app.stiksound.desktop`) na pasta `library/`. A tela da Biblioteca exibe o caminho e traz o botão **Abrir pasta**.
- **Salvamento automático configurável:** vem ativado por padrão após aceitar e pode ser pausado ou retomado sem apagar os itens existentes.
- **Organização e resiliência:** separa **Imagens**, **GIFs**, **Vídeos** (quando `videoStickers` está ativo) e **Áudios**; permite favoritos (`★`), criar/renomear/excluir coleções, renomear itens e buscar por nome, com deduplicação por `SHA-256`. Arquivos ausentes no disco ou linhas corrompidas do catálogo são sinalizados claramente sem simular sucesso e podem ser removidos com confirmação. **Nada da biblioteca é enviado para a internet.**

---

## Projetos

Os projetos salvos usam **`.stiksound.zip`** (esquema `1.0` e `2.0`), com proteção contra *path traversal* ao abrir:

```text
manifest.json
assets/<arquivo-visual>
assets/<arquivo-de-áudio>
```

O `manifest.json` guarda identificadores, dimensões, transparência, `start_ms`, `end_ms`, volume, `fade_in_ms`, `fade_out_ms`, enquadramento (`crop_x`, `crop_y`) e perfil de exportação. No esquema `2.0`, inclui os campos de edição de vídeo (`crop_zoom`, `video_start_ms`, `video_end_ms`, `audio_mode`, `audio_offset_ms` e procedência social). Vídeos de redes sociais **não** são armazenados dentro de `.stiksound.zip`.

---

## Formatos e limites

### Limites de entrada e validação

| Regra | Limite (`limits.ts`) |
| --- | --- |
| Arquivo de imagem | `20 MB` |
| Lado máximo da imagem | `8000 px` |
| Imagem decodificada | `40 megapixels` |
| Quadros de GIF | `300` quadros (limites de `64 MiB` no canvas, `16.777.216 px`/quadro, `256 MiB` decodificados) |
| Arquivo de áudio | `25 MB` |
| Duração máxima do áudio | `3 minutos` (`180.000 ms`) |
| Seleção mínima | `100 ms`, exceto em GIF animado |
| Seleção mínima em GIF animado | Um ciclo completo do GIF, nunca abaixo de `100 ms` e nunca acima do teto ativo de `5 s` ou `10 s` |
| Janela exportada | `5 s` ou `10 s` (padrão `10 s`) |
| Quadrado de saída | Até `512 × 512 px`, dimensões pares, sem ampliar além do menor lado |
| Gravação do microfone | Para aos `30 s`, depois é recortada para `5 s` ou `10 s` |
| Vídeo de origem | `100 MB`, `3 minutos` (`180.000 ms`), `4096 px` no lado maior |
| Zoom de recorte (editor de vídeo desktop) | `1.0` a `4.0` |
| WebP estático | `100 KiB` (`102.400 B`) |
| WebP animado | `500 KiB` (`512.000 B`), duração mínima de quadro `8 ms` |
| ZIP de projeto | `100 MB` sem compressão, `32` arquivos, caminhos verificados contra *path traversal* |
| MyInstants | Apenas HTTPS (`myinstants.com` e `www.myinstants.com`), sem credenciais na URL, porta `443`, máx. `2` redirecionamentos, `25 MB`, `20 s` |
| Importação social | Apenas hosts públicos do Instagram e TikTok (`social-url-policy.ts`), máx. `4` redirecionamentos, verificação DNS rejeitando IPs privados e loopback, sem cookies |

Base de áudio na exportação: **48 kHz mono** (Opus a 64 kbps em pacotes de som). Forma de onda: **1024 picos**. Tolerância de duração: **±50 ms**.

### Formatos de saída

| Formato / Perfil | Disponível em | Conteúdo |
| --- | --- | --- |
| **MP4 (`video-mp4`)** | Web, Extensão, Desktop, CLI | Vídeo quadrado `1:1` sobre fundo sólido (matte) com áudio AAC (ou fallback Opus no WebCodecs quando aplicável). |
| **WebM transparente (`video-webm-alpha`)** | Extensão, Desktop, CLI | Vídeo VP9 com canal alfa + áudio Opus quando suportado pelo codificador. |
| **WebP animado (`animated-webp`)** | Apenas Desktop 2.0 | Figurinha animada `512×512`, `<= 500 KiB`, **sem trilha de áudio**. |
| **WebP estático (`standard-webp`)** | Web, Extensão, Desktop, CLI | Figurinha parada `1:1` até `512 px`, `<= 100 KiB`, **sem áudio**. |
| **Pacote de som (`sound-bundle` / `.stiksound.zip`)** | Web, Extensão, Desktop, CLI | `sticker.webp` + `sound.ogg` (48 kHz mono, 64 kbps) + `manifest.json`, ou projeto editável `.stiksound.zip`. |

---

## CLI e MCP

A CLI multiplataforma (`Node.js 22+` e `FFmpeg` no `PATH`) automatiza stickers individuais, stickers de texto (`--text`), pacotes a partir de pastas (`stiksound pack`) e um servidor MCP local via `stdio`.

```bash
# Verificar ambiente (Node, FFmpeg, ffprobe, codecs, WebP WASM e texto)
stiksound doctor

# Buscar sons no MyInstants
stiksound search "vine boom" --limit 5

# Criar MP4 a partir de imagem local + áudio
stiksound create cat.png -a boom.mp3 --trim loudest -d 5

# Renderizar sticker de texto + som do MyInstants
stiksound create --text "LITERALMENTE YO" -u "https://www.myinstants.com/en/instant/vine-boom-sound-70972/" --trim loudest

# Converter uma pasta em um pacote local (.stikpack.zip opcional)
stiksound pack ./memes --profile video-mp4 --audio-mode auto --zip
```

**Ferramentas MCP expostas por `stiksound mcp` (8 ferramentas):**

- `search_sounds`: busca efeitos sonoros em `myinstants.com` sob a allowlist HTTPS.
- `search_meme_gifs`: busca GIFs de memes no Tenor v2 (requer `STIKSOUND_TENOR_KEY`).
- `probe_media`: inspeciona imagem, GIF, clipe, áudio ou `.stiksound.zip` sem alterar arquivos.
- `create_sound_sticker`: cria uma figurinha com som a partir de arquivo local ou `--text`.
- `export_project`: reexporta um `.stiksound.zip` mudando perfil, recorte ou enquadramento.
- `plan_sticker_pack`: prévia somente leitura do pareamento de uma pasta antes da exportação.
- `create_sticker_pack`: gera o pacote em lote após confirmação explícita (`confirm: true`).
- `check_environment`: executa o diagnóstico equivalente ao `stiksound doctor`.

Exemplo rápido de configuração (`mcpServers`), ou execute `stiksound mcp --print-config` para gerar com o seu caminho real:

```json
{
  "mcpServers": {
    "stiksound": {
      "command": "node",
      "args": ["/CAMINHO/ABSOLUTO/stiksound-cli/cli.mjs", "mcp"]
    }
  }
}
```

> [!NOTE]
> Um prompt que apenas descreve um personagem **não** faz o StikSound baixar imagens aleatórias da web: o assistente busca um GIF com `search_meme_gifs` (quando configurado), gera ou recebe o arquivo local e passa o **caminho absoluto** para `create_sound_sticker`. O StikSound em si consulta apenas `myinstants.com` (e o Tenor se `STIKSOUND_TENOR_KEY` estiver definido). Veja [**apps/cli/README.md**](apps/cli/README.md) para todas as flags, perfis, variáveis de ambiente e caminhos de **Claude Desktop, Claude Code, Gemini CLI, Cursor, Windsurf, Codex e VS Code**.

---

## Como funciona

O StikSound mantém as regras de domínio em `packages/core` e opera dois pipelines locais:

- **Pipeline clássico (Web, Extensão, Desktop clássico e CLI):** lê os bytes do cabeçalho, calcula o recorte `1:1`, decodifica os quadros do GIF preservando atrasos na janela selecionada, decodifica/mixa o áudio para **48 kHz mono** com 1024 picos de onda e faz o mux local via **WebCodecs** (`mp4-muxer` para H.264/AAC ou `webm-muxer` para VP9/Opus) com fallback `canvas + MediaRecorder`. No desktop, inspeções clássicas podem rodar diretamente em Rust (`cmd_probe_image`, `cmd_probe_audio`).
- **Pipeline de vídeo no Desktop 2.0:** usa **FFmpeg / ffprobe** desacoplados em `crates/video-engine`, o extrator opcional **`yt-dlp`** em `crates/social-import` (verificado por SHA-256 e executado com `--no-cookies-from-browser`), uma pasta efêmera por trabalho servida à prévia via protocolo `stiksound-job://` e `libwebp` (`webp-animation`) para gerar WebP animado dentro de `500 KiB`.

---

## Mapa do repositório

```text
apps/web          PWA. WebMediaEngine. Sem URLs do MyInstants. Sem WebM transparente.
apps/extension    MV3 popup, painel lateral e aba editor. MyInstants. Sem câmera nem video stickers.
apps/desktop      Tauri. Editor de vídeo FFmpeg, WebP animado, biblioteca em disco.
apps/cli          CLI Node 22 e servidor MCP stdio.
packages/core     Modelo de projeto, limites, perfis de exportação e casos de uso.
packages/ui       Editor React compartilhado, UI da biblioteca, 9 idiomas.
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

## Desenvolvimento

Requisitos: **Node.js 22+**, **npm** e **Rust stable**. Para compilar o Tauri no Linux podem ser necessárias as dependências de sistema descritas na documentação do Tauri. O FFmpeg é necessário para os testes da CLI e recursos de vídeo no desktop, **não** para o app web nem para a extensão.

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

Para testar a extensão descompactada em desenvolvimento: execute `npm run build --workspace=@stiksound/extension` (ou `dev` em modo watch) e carregue `apps/extension/dist` em `chrome://extensions/` com o **Modo do desenvolvedor** ativado.

---

## Instalação

Baixe os binários oficiais em [**GitHub Releases**](https://github.com/SilverFeit/StikSound/releases/latest) (todos incluem verificação em `SHA256SUMS.txt`):

| Plataforma | Arquivos no Release | Notas |
| --- | --- | --- |
| **Windows 10/11 (x64)** | `StikSound-<version>-windows-x64.exe` *(portátil)*, `StikSound-<version>-windows-x64-setup.exe` *(NSIS)*, `StikSound-<version>-windows-x64.msi` *(MSI)* | Os instaladores do Windows incluem binários compartilhados LGPL do FFmpeg fixados. |
| **macOS (Universal)** | `StikSound-<version>-macos-universal.dmg`, `StikSound-<version>-macos-universal.app.zip` | Arraste `StikSound.app` para Aplicativos. Se o Gatekeeper avisar sobre desenvolvedor não verificado: clique com o botão direito → **Abrir**. O editor de vídeo usa FFmpeg do sistema ou `STIKSOUND_FFMPEG`. |
| **Chrome / Edge / Brave** | `StikSound-<version>-chrome-extension.zip` | Extraia para uma pasta permanente e carregue em `chrome://extensions/` → **Carregar sem compactação**. |
| **CLI / MCP** | `StikSound-<version>-cli.zip` | Exige Node.js 22+ e FFmpeg no `PATH`. Execute `bin/stiksound` ou `bin\stiksound.cmd`. |

Após instalar o app de desktop, o modo clássico funciona imediatamente; o editor de vídeo e WebP animado usam FFmpeg, e as URLs sociais usam o extrator opt-in separado.

---

## Privacidade

- Não existe servidor de mídia do StikSound: imagens, GIFs, vídeos e áudios permanecem no seu dispositivo.
- A biblioteca local fica no dispositivo (`IndexedDB` no navegador/extensão ou pasta `library/` no desktop).
- Capturas de câmera e microfone são fluxos locais de `getUserMedia`.
- Downloads sociais no desktop são **opt-in**, restritos a URLs públicas permitidas do Instagram/TikTok, sem cookies e gravados em arquivos efêmeros apagados ao reiniciar ou fechar.
- A verificação opcional de atualizações consulta apenas `https://api.github.com/repos/SilverFeit/StikSound/releases/latest` sem enviar mídia e salva o resultado localmente.
- Sons do MyInstants e vídeos públicos processados pertencem aos respectivos proprietários.

---

## Solução de problemas

| Problema | Causa provável | O que fazer |
| --- | --- | --- |
| URL social rejeitada na Web ou Extensão | Importação de Instagram/TikTok é exclusiva do Desktop 2.0 | Baixe o vídeo e abra como arquivo local, ou use o app de desktop. |
| Falta o extrator (`yt-dlp`) ao importar URL social | Nunca vem pré-empacotado | Clique em **Instalar** no diálogo social para baixar a versão fixada por SHA-256, ou instale o `yt-dlp` no `PATH` / `STIKSOUND_YTDLP`. |
| Falta o FFmpeg no desktop ou em `stiksound doctor` | Ausente do `PATH` no macOS ou no host da CLI | Instale o FFmpeg (`brew install ffmpeg` / `winget install Gyan.FFmpeg`) ou configure `STIKSOUND_FFMPEG` e `STIKSOUND_FFPROBE`. |
| Biblioteca vazia ou pedindo consentimento novamente | Consentimento recusado ou dados do site apagados | Aceite o diálogo ao abrir a Biblioteca; no navegador use o desktop ou `.stiksound.zip` se costuma limpar o armazenamento do site. |
| WebP animado falha ou passa de `500 KiB` | Clipe longo, complexo ou com muito movimento | Reduza a janela de recorte ou exporte como MP4 / WebM. |
| Vídeo de origem sem áudio | O clipe escolhido é mudo | Use **Substituir** para escolher um áudio local/MyInstants/microfone, ou exporte em modo **Sem áudio** no desktop. |
| MP4 vai como vídeo normal no WhatsApp | Colado no chat ou usado no Desktop/Web/iOS | Use o Android com WhatsApp Beta (*Figurinhas → Criar → galeria*), ou exporte um WebP animado silencioso no Desktop. |
| Link do MyInstants rejeitado na Web | Restrição CORS do navegador | Baixe o MP3 no MyInstants antes e selecione como arquivo local, ou use a extensão/desktop. |

---

## Mais documentação e licença

- README em espanhol (principal): [**README.md**](README.md)
- README em inglês: [**README.en.md**](README.en.md)
- Referência completa da CLI e MCP: [**apps/cli/README.md**](apps/cli/README.md)
- Avisos de terceiros e licenças: [**docs/legal/THIRD_PARTY.md**](docs/legal/THIRD_PARTY.md)

Licença dupla à sua escolha: **MIT OR Apache-2.0** ([LICENSE-MIT](LICENSE-MIT) | [LICENSE-APACHE](LICENSE-APACHE)).
