<div align="center">

<img src="docs/assets/app-icon.svg" alt="StikSound App Icon" width="120" height="120" />

# StikSound

**Crie figurinhas com som (5 ou 10 segundos) e figurinhas animadas 100% no seu dispositivo: cole uma imagem, GIF ou vídeo, adicione um áudio local, grave sua voz ou cole um link do MyInstants, Instagram ou TikTok e exporte na hora.**

[![Usar na Web](https://img.shields.io/badge/Usar%20na%20Web-GitHub%20Pages-0ea5e9?style=for-the-badge&logo=githubpages&logoColor=white)](https://silverfeit.github.io/StikSound/)
[![Baixar](https://img.shields.io/github/v/release/SilverFeit/StikSound?style=for-the-badge&label=Baixar&color=25D366)](https://github.com/SilverFeit/StikSound/releases/latest)

[![Platforms](https://img.shields.io/badge/Platforms-Web%20%7C%20Windows%20%7C%20macOS%20%7C%20Chrome%20%7C%20CLI%20%26%20MCP-25D366?style=flat-square)](#versão-web-vs-instalar)
[![Local Processing](https://img.shields.io/badge/Processamento-100%25%20local-10b981?style=flat-square)](#privacidade-e-segurança)
[![License](https://img.shields.io/badge/License-MIT%20OR%20Apache--2.0-6366f1?style=flat-square)](LICENSE-MIT)

[**Usar na Web**](https://silverfeit.github.io/StikSound/) · [**Baixar**](https://github.com/SilverFeit/StikSound/releases/latest) · [**Guia passo a passo**](#guia-passo-a-passo) · [**Instalação**](#instalação) · [**Privacidade**](#privacidade-e-segurança) · [**Solução de problemas**](#solução-de-problemas)

**🌐 Idioma / Language / Idioma:** [**🇪🇸 Español (Principal)**](README.md) · [**🇺🇸 English**](README.en.md) · **🇧🇷 Português**

</div>

---

## 🌐 Versão Web vs. Instalar

Você pode usar o **StikSound direto no navegador** sem instalar nada (PC, Android e iPhone), adicionar a **extensão do Chrome** ou instalar o **StikSound 2.0 no Windows ou macOS** para ter o editor completo de vídeo, links do Instagram/TikTok e figurinhas animadas WebP. Tudo roda no seu dispositivo.

> [!IMPORTANT]
> **Versão Web ([silverfeit.github.io/StikSound](https://silverfeit.github.io/StikSound/)) e links do MyInstants:** por regras de segurança dos navegadores, o MyInstants bloqueia downloads diretos em páginas web. Na web, envie um áudio já baixado (`MP3`, `WAV`, `M4A`, `OGG`, `AAC`), grave pelo microfone ou use o som de um vídeo curto. Para colar links diretos do MyInstants, instale o [App de Desktop ou a Extensão do Chrome](https://github.com/SilverFeit/StikSound/releases/latest).

| O que você pode fazer | 🌐 Web (sem instalar) | 🧩 Extensão Chrome | 💻 App Desktop 2.0 |
| --- | :---: | :---: | :---: |
| **Instalação** | Nenhuma ([abrir agora](https://silverfeit.github.io/StikSound/)) | Zip no Chrome/Edge/Brave | Instalador Windows / macOS |
| **100% local e privado** | ✅ | ✅ | ✅ |
| **Imagens e GIFs (`PNG`, `JPG`, `WebP`, `GIF`)** | ✅ | ✅ | ✅ |
| **Gravar áudio com microfone** | ✅ | ✅ | ✅ |
| **Câmera (foto e vídeo)** | ✅ | ❌ | ✅ |
| **Vídeos curtos locais (`MP4`, `MOV`, `WebM`)** | ✅ *(básico)* | ❌ | ✅ *(editor completo)* |
| **Colar links diretos do MyInstants** | ❌ *(baixe o MP3 antes)* | ✅ | ✅ |
| **Colar links públicos do Instagram / TikTok** | ❌ | ❌ | ✅ *(opcional)* |
| **Seletor de duração `5s \| 10s`** | ✅ | ✅ | ✅ |
| **Exportar Vídeo MP4 com som** | ✅ | ✅ | ✅ |
| **Exportar Status do WhatsApp 9:16 (foto + figurinha + som)** | ✅ | ✅ | ✅ |
| **Exportar Vídeo WebM transparente** | ❌ | ✅ | ✅ |
| **Exportar Figurinha WebP animada (WhatsApp)** | ❌ | ❌ | ✅ |
| **Exportar Figurinha WebP estática** | ✅ | ✅ | ✅ |
| **Biblioteca local (favoritos e coleções)** | ✅ *(no navegador)* | ✅ *(no navegador)* | ✅ *(pasta no PC)* |

> *Usa terminal ou assistentes de IA?* O StikSound também inclui uma **CLI multiplataforma** (stickers de texto, pacotes a partir de pastas) e um **servidor MCP local** na seção avançada expansível abaixo.

---

## O que o StikSound faz

- **Figurinhas com som (`5s | 10s`):** combine uma imagem (`PNG`, `JPG`, `WebP` ou `GIF` animado) com um áudio do seu aparelho, gravação de microfone ou link do MyInstants (desktop ou extensão).
- **Editor de vídeo e links sociais (Desktop 2.0):** importe vídeos do seu computador, grave com a câmera ou cole links públicos do **Instagram** (Reels, vídeos e publicações de foto públicas) e **TikTok**. Enquadre em `1:1` com zoom, recorte quadro a quadro, escolha áudio **Original**, **Substituir** (com ajuste de sincronia) ou **Sem áudio**, e exporte como **WebP animado**, **MP4** ou **WebM transparente**.
- **Biblioteca local opcional:** guarde suas figurinhas, GIFs, vídeos e sons favoritos no dispositivo organizados em coleções para reutilizar quando quiser.
- **9 idiomas na interface:** Espanhol, Inglês, Português, Francês, Alemão, Italiano, Russo, Chinês e Árabe (no menu `⋯`).

> [!WARNING]
> **Compatibilidade real com o WhatsApp (não confunda os formatos):**
> - **MP4 com som (1:1):** o arquivo é um vídeo. Colar ou enviar o MP4 em uma conversa manda um vídeo comum e não adiciona uma figurinha. Em um Android ou iPhone cuja conta já tenha o recurso, salve-o na galeria e, no WhatsApp, use *Figurinhas → Criar → escolher o vídeo → manter o som original*. Não funciona no WhatsApp Desktop nem no WhatsApp Web. Se o botão de som não aparecer, essa conta ainda não tem o recurso.
> - **Status do WhatsApp MP4 (`9:16` · 5 s):** combina uma foto de fundo com a sua figurinha com som em um vídeo vertical padrão (`720×1280`, 5 s por padrão como um status de foto). Funciona diretamente no **Android, iPhone e WhatsApp Web/Desktop** ao publicar como Status.
> - **WebP animado (Desktop):** figurinha animada **sem som** (`512×512`, até `500 KB`) pronta para o WhatsApp.
> - **WebP estático:** imagem parada sem som (até `100 KB`).
> - **Arquivo `.stiksound.zip`:** guarda o projeto editável ou a imagem e o áudio separados; o WhatsApp não importa ZIP como figurinha com som.

---

## Guia passo a passo

### 1. Figurinha clássica com som

1. **Carregue sua imagem ou GIF:** cole com `Ctrl + V` / `Cmd + V`, arraste o arquivo para o centro ou clique para escolher `PNG`, `JPG`, `WebP` ou `GIF`.
2. **Ajuste o enquadramento quadrado (`1:1`):** imagens não quadradas são centralizadas automaticamente. Passe o mouse por cima (sem clicar) ou arraste com o dedo no celular para escolher a área visível.
3. **Adicione o som:** solte um áudio (`MP3`, `WAV`, `OGG`, `M4A`, `AAC`), grave com o **microfone** (até 30 s para depois recortar) ou cole um link do **MyInstants** (desktop ou extensão).
4. **Recorte o trecho (`5s | 10s`):** deslize a seleção na onda de áudio para pegar o momento exato.
5. **Fundo transparente ou colorido:** em imagens transparentes no desktop ou extensão, escolha **Transparente** (WebM) ou uma cor de fundo para o MP4.
6. **Copie ou baixe:**
   - `➔` gera o vídeo e copia para a área de transferência (ou abre Compartilhar no celular).
   - `⬇` baixa direto no formato escolhido (`MP4`, `WebM`, `WebP` ou `.stiksound.zip`).
   - `✕` limpa tudo para começar do zero.

### 2. Vídeo, câmera e links do Instagram / TikTok (Desktop 2.0)

1. **Importe o vídeo:** arraste um vídeo (`MP4`, `MOV`, `WebM`), use a **câmera** ou clique em **URL de vídeo** para colar um link público do Instagram ou TikTok.
   - *Nota:* o vídeo baixado de um link é temporário e apagado ao fechar ou reiniciar; ao salvar o projeto, guarda-se o sticker gerado, não o vídeo original.
2. **Enquadre com zoom:** ajuste o zoom de `1.0×` a `4.0×` e arraste para centralizar no quadrado `1:1`.
3. **Recorte com precisão:** escolha uma janela de até `5 s` ou `10 s` e use os botões de quadro anterior/próximo para acertar o instante exato.
4. **Escolha o áudio:** mantenha o áudio **Original**, selecione **Substituir** (arquivo local, microfone ou MyInstants com ajuste de sincronia) ou **Sem áudio**.
5. **Baixe como figurinha ou vídeo:** clique em `⬇` para exportar uma **Figurinha WebP Animada** (sem som, pronta para WhatsApp) ou **Vídeo MP4 / WebM**.

### 3. Biblioteca local

Ao abrir **Biblioteca** pela primeira vez, o StikSound pede sua permissão antes de salvar qualquer arquivo. Se aceitar:

- Suas figurinhas, GIFs, vídeos e áudios são salvos automaticamente no aparelho (em uma pasta `library/` no desktop com botão **Abrir pasta**, ou no navegador na web/extensão).
- Marque favoritos (`★`), crie coleções, renomeie e pesquise sem precisar baixar tudo novamente.
- Você pode pausar o salvamento automático quando quiser e **nada é enviado para a internet**.

---

<details>
<summary><strong>Para usuários avançados: CLI, servidor MCP, projetos, formatos e limites técnicos, arquitetura e desenvolvimento</strong> (clique para expandir)</summary>

<br />

## 🤖 CLI e MCP

A CLI multiplataforma (`Node.js 22+` e `FFmpeg` no `PATH`) automatiza stickers individuais, stickers de texto (`--text`), pacotes a partir de pastas (`stiksound pack`) e um servidor MCP local via `stdio`.

```bash
# Verificar ambiente (Node, FFmpeg, ffprobe, codecs, WebP WASM e texto)
stiksound doctor

# Buscar sons no MyInstants
stiksound search "vine boom" --limit 5

# Criar MP4 a partir de imagem local + áudio
stiksound create cat.png -a boom.mp3 --trim loudest -d 5

# Criar Status do WhatsApp 9:16 (foto de fundo + figurinha com som, 5 s padrão)
stiksound create cat.png -a boom.mp3 --profile whatsapp-status-mp4 --status-bg photo.jpg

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

Exemplo rápido (`mcpServers`), ou execute `stiksound mcp --print-config` para gerar com o seu caminho real:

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

## Projetos (`.stiksound.zip`)

Os projetos salvos usam **`.stiksound.zip`** (esquema `1.0` e `2.0`), com proteção contra *path traversal* ao abrir:

```text
manifest.json
assets/<arquivo-visual>
assets/<arquivo-de-áudio>
```

O `manifest.json` guarda identificadores, dimensões, transparência, `start_ms`, `end_ms`, volume, `fade_in_ms`, `fade_out_ms`, enquadramento (`crop_x`, `crop_y`) e perfil de exportação. No esquema `2.0`, inclui os campos de edição de vídeo (`crop_zoom`, `video_start_ms`, `video_end_ms`, `audio_mode`, `audio_offset_ms` e procedência social). Vídeos de redes sociais **não** são armazenados dentro de `.stiksound.zip`.

---

## Formatos e limites técnicos

### Limites de entrada e validação

| Regra | Limite (`limits.ts`) |
| --- | --- |
| Arquivo de imagem | `20 MB` |
| Lado máximo da imagem | `8000 px` |
| Imagem decodificada | `40 megapixels` |
| Quadros de GIF | `300` quadros (`64 MiB` canvas, `16.777.216 px`/quadro, `256 MiB` decodificados) |
| Arquivo de áudio | `25 MB` |
| Duração máxima do áudio | `3 minutos` (`180.000 ms`) |
| Seleção mínima | `100 ms`, exceto em GIF animado (um ciclo completo, entre `100 ms` e o limite de `5 s`/`10 s`) |
| Janela exportada | `5 s` ou `10 s` (padrão `10 s`) |
| Quadrado de saída | Até `512 × 512 px`, dimensões pares, sem ampliar além do menor lado |
| Gravação do microfone | Para aos `30 s`, depois é recortada para `5 s` ou `10 s` |
| Vídeo de origem | `100 MB`, `3 minutos` (`180.000 ms`), `4096 px` no lado maior |
| Zoom de recorte (vídeo desktop) | `1.0` a `4.0` |
| WebP estático / animado | `100 KiB` (`102.400 B`) / `500 KiB` (`512.000 B`, quadro mín. `8 ms`) |
| ZIP de projeto | `100 MB` sem compressão, `32` arquivos, caminhos verificados contra *path traversal* |
| MyInstants | Apenas HTTPS (`myinstants.com` e `www.myinstants.com`), sem credenciais na URL, porta `443`, máx. `2` redirecionamentos, `25 MB`, `20 s` |
| Importação social | Apenas hosts públicos do Instagram e TikTok (`social-url-policy.ts`), máx. `4` redirecionamentos, verificação DNS rejeitando IPs privados/loopback, sem cookies |

Base de áudio na exportação: **48 kHz mono** (Opus a 64 kbps em pacotes de som). Forma de onda: **1024 picos**. Tolerância de duração: **±50 ms**.

### Formatos de saída e matriz técnica

| Formato / Perfil | Disponível em | Conteúdo |
| --- | --- | --- |
| **MP4 (`video-mp4`)** | Web, Extensão, Desktop, CLI | Vídeo quadrado `1:1` sobre fundo sólido (matte) com áudio AAC (ou fallback Opus no WebCodecs quando aplicável). |
| **Status WhatsApp (`whatsapp-status-mp4`)** | Web, Extensão, Desktop, CLI | Vídeo vertical `9:16` (`720×1280`, `5 s` padrão) compondo uma foto de fundo extensível com a figurinha com som. |
| **WebM transparente (`video-webm-alpha`)** | Extensão, Desktop, CLI | Vídeo VP9 com canal alfa + áudio Opus quando suportado (Web força `transparentVideo: false`). |
| **WebP animado (`animated-webp`)** | Apenas Desktop 2.0 | Figurinha animada `512×512`, `<= 500 KiB`, **sem trilha de áudio** (fora de `ENABLED_PROFILES` na CLI). |
| **WebP estático (`standard-webp`)** | Web, Extensão, Desktop, CLI | Figurinha parada `1:1` até `512 px`, `<= 100 KiB`, **sem áudio**. |
| **Pacote de som (`sound-bundle` / `.stiksound.zip`)** | Web, Extensão, Desktop, CLI | `sticker.webp` + `sound.ogg` (48 kHz mono, 64 kbps) + `manifest.json`, ou projeto editável `.stiksound.zip`. |

- **Notas por plataforma:** Web (`videoStickers: true`, IndexedDB) usa `WebMediaEngine` clássico; Extensão (`videoStickers: false`, IndexedDB) oferece popup, painel lateral e aba `editor.html`; Desktop 2.0 usa FFmpeg (binários compartilhados LGPL fixados nos instaladores Windows; FFmpeg do sistema ou `STIKSOUND_FFMPEG` no macOS) e `yt-dlp` opcional fixado nunca empacotado. `native-sound-sticker` permanece desativado: a API de pacotes com som já existe para apps nativos, e esta exportação não a implementa.

---

## Como funciona internamente

O StikSound mantém as regras de domínio em `packages/core` e opera dois pipelines locais:

- **Pipeline clássico (Web, Extensão, Desktop clássico e CLI):** lê os bytes do cabeçalho, calcula o recorte `1:1`, decodifica os quadros do GIF preservando atrasos, mixa o áudio para **48 kHz mono** com 1024 picos e faz o mux local via **WebCodecs** (`mp4-muxer` para H.264/AAC ou `webm-muxer` para VP9/Opus) com fallback `canvas + MediaRecorder`. No desktop, inspeções clássicas podem rodar em Rust (`cmd_probe_image`, `cmd_probe_audio`).
- **Pipeline de vídeo no Desktop 2.0:** usa **FFmpeg / ffprobe** desacoplados em `crates/video-engine`, o extrator opcional **`yt-dlp`** em `crates/social-import` (verificado por SHA-256 e executado com `--no-cookies-from-browser`), uma pasta efêmera por trabalho servida à prévia via `stiksound-job://` e `libwebp` (`webp-animation`) para gerar WebP animado dentro de `500 KiB`.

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

Requisitos: **Node.js 22+**, **npm** e **Rust stable**. Para compilar o Tauri no Linux podem ser necessárias as dependências descritas na documentação do Tauri. O FFmpeg é necessário para os testes da CLI e recursos de vídeo no desktop, **não** para o app web nem para a extensão.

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

</details>

---

## Instalação

Baixe as versões oficiais em [**GitHub Releases**](https://github.com/SilverFeit/StikSound/releases/latest) (com verificação `SHA256SUMS.txt`):

### Windows e macOS (App Desktop 2.0)

1. Abra [**Releases**](https://github.com/SilverFeit/StikSound/releases/latest) e baixe o instalador para o seu sistema:
   - **Windows 10/11 (x64):** instalador `.exe` (NSIS), `.msi` ou portátil (já incluem FFmpeg pronto para uso).
   - **macOS (Universal):** `.dmg` ou `.app.zip`. Arraste `StikSound.app` para Aplicativos. Se aparecer aviso de desenvolvedor não verificado: clique com o botão direito → **Abrir**. O editor de vídeo usa o FFmpeg do sistema (ex.: `brew install ffmpeg`).
2. O modo clássico funciona logo ao abrir; o extrator de links públicos (`yt-dlp`) só é baixado se você aceitar dentro da janela de importação.

### Extensão do Chrome, Edge ou Brave

1. Baixe `StikSound-*-chrome-extension.zip` em [**Releases**](https://github.com/SilverFeit/StikSound/releases/latest) e extraia em uma pasta permanente.
2. Abra `chrome://extensions/` e ative o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e selecione a pasta.

### CLI e servidor MCP

Baixe `StikSound-*-cli.zip` (exige **Node.js 22+** e **FFmpeg**) e execute `bin/stiksound doctor` (ou `bin\stiksound.cmd doctor` no Windows). Veja a seção avançada acima ou [**apps/cli/README.md**](apps/cli/README.md).

---

## Privacidade e segurança

- Não existe servidor de mídia do StikSound: imagens, GIFs, vídeos, áudios e capturas de câmera/microfone ficam no seu dispositivo.
- A biblioteca local só é ativada se você autorizar e permanece apenas no seu aparelho.
- Downloads públicos do Instagram e TikTok no desktop são **opcionais**, não usam cookies nem contas privadas e apagam os arquivos temporários ao fechar ou reiniciar.
- A verificação opcional de atualizações consulta apenas a última versão no GitHub sem enviar nenhum arquivo seu.
- Sons do MyInstants e vídeos públicos processados pertencem aos respectivos autores.

---

## Solução de problemas

| Problema | Causa provável | O que fazer |
| --- | --- | --- |
| Link do Instagram ou TikTok rejeitado na Web ou Extensão | Esse recurso é exclusivo do Desktop 2.0 | Baixe o vídeo primeiro e abra como arquivo local, ou use o StikSound Desktop. |
| Pede para instalar o extrator ao colar link social | Não vem pré-instalado por padrão | Clique em **Instalar** na janela de importação, ou importe um vídeo já salvo no computador. |
| Falta o FFmpeg ao editar vídeo no macOS | O macOS não vem com FFmpeg pré-instalado | Instale com `brew install ffmpeg` e abra o StikSound novamente. |
| WebP animado falha ou passa de 500 KB | Clipe muito longo ou com muito movimento | Encurte o trecho (ex.: 5 s) ou exporte como vídeo MP4 / WebM. |
| MP4 vai como vídeo comum no WhatsApp | Colado no chat, ou a conta ainda não tem o botão de som | No Android ou iPhone, salve na galeria e use *Figurinhas → Criar → escolher o vídeo → manter o som original*. Não funciona no WhatsApp Desktop nem no WhatsApp Web. |
| Link do MyInstants rejeitado na Web | Restrição de segurança do navegador | Baixe o MP3 no MyInstants e envie como arquivo, ou use a extensão/desktop. |
| Biblioteca vazia no navegador | Permissão recusada ou dados do site apagados | Aceite o aviso ao abrir Biblioteca; se você limpa o navegador com frequência, use o app desktop ou salve `.stiksound.zip`. |

---

## Mais documentação e licença

- README em espanhol (principal): [**README.md**](README.md)
- README em inglês: [**README.en.md**](README.en.md)
- Referência completa da CLI e MCP: [**apps/cli/README.md**](apps/cli/README.md)
- Avisos de terceiros e licenças: [**docs/legal/THIRD_PARTY.md**](docs/legal/THIRD_PARTY.md)

Licença dupla à sua escolha: **MIT OR Apache-2.0** ([LICENSE-MIT](LICENSE-MIT) | [LICENSE-APACHE](LICENSE-APACHE)).
