import React from "react";
import { createRoot } from "react-dom/client";
import { Channel, invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  detectLocale,
  type AnimatedWebpRenderRequest,
  type AudioProbeInfo,
  type ExportArtifact,
  type ImageProbeInfo,
  type MediaEngine
} from "@stiksound/core";
import {
  captureCameraPhotoPng,
  openCameraStream,
  startCameraVideoRecording,
  startMicrophoneRecording,
  WebMediaEngine
} from "@stiksound/media-web";
import { MyInstantsProvider, type FetchLike } from "@stiksound/providers";
import {
  createIndexedDbLibraryStore,
  StikSoundMinimalApp,
  type CommitVideoStickerParams,
  type CommittedVideoStickerResult,
  type ExportVideoJobParams,
  type ExtractorToolStatus,
  type ImportedVideoJob,
  type ShellBridge,
  type SocialVideoBridge,
  type VideoImportProgress
} from "@stiksound/ui";
import { createTauriLibraryStore } from "./library-store";
import "../../../packages/ui/src/styles.css";
import pkg from "../package.json";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function fileNameHeader(fileName: string): Record<string, string> {
  return { "x-file-name": encodeURIComponent(fileName || "media.bin") };
}

const desktopFetch: FetchLike = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (!isTauriRuntime()) {
    return globalThis.fetch(input, init);
  }
  try {
    const buffer = await invoke<ArrayBuffer>("cmd_fetch_myinstants", { url });
    return new Response(new Uint8Array(buffer), { status: 200 });
  } catch (err) {
    const msg = String(err ?? "");
    if (msg.includes("file-too-large")) {
      return new Response(null, { status: 413 });
    }
    if (msg.includes("url-rejected")) {
      return new Response(null, { status: 403 });
    }
    throw new Error(msg || "remote-unavailable");
  }
};

function isVideoMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  // WebM EBML header
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return true;
  }
  // ISO-BMFF MP4/MOV ftyp/moov/mdat/wide/free (excluding audio-only M4A)
  const tag = String.fromCharCode(bytes[4]!, bytes[5]!, bytes[6]!, bytes[7]!);
  if (tag === "ftyp") {
    const brand = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!);
    return brand !== "M4A " && brand !== "M4B " && brand !== "M4P ";
  }
  return tag === "moov" || tag === "mdat" || tag === "wide" || tag === "free";
}

function isVideoFilePath(filePath: string): boolean {
  return /\.(mp4|mov|m4v|webm)$/i.test(filePath);
}

/**
 * Self-contained Desktop engine: uses Rust sniffing & libwebp animation encoding over raw binary
 * Tauri IPC, and WebCodecs/MediaRecorder inside the OS WebView for classic image/audio stickers.
 */
class DesktopMediaEngine extends WebMediaEngine implements MediaEngine {
  public override async probeImage(bytes: Uint8Array): Promise<ImageProbeInfo> {
    if (!isTauriRuntime() || isVideoMagicBytes(bytes)) return super.probeImage(bytes);
    return invoke<ImageProbeInfo>("cmd_probe_image", bytes);
  }

  public override async probeAudio(bytes: Uint8Array): Promise<AudioProbeInfo> {
    if (!isTauriRuntime()) return super.probeAudio(bytes);
    return invoke<AudioProbeInfo>("cmd_probe_audio", bytes);
  }

  public async encodeAnimatedWebp(request: AnimatedWebpRenderRequest): Promise<Uint8Array> {
    if (!isTauriRuntime()) {
      throw new Error("encode-failed: Animated WebP encoding requires the Desktop app");
    }
    if (request.stickerFormat === "webp") {
      return request.stickerBytes;
    }
    if (request.stickerFormat === "gif") {
      const encoded = await invoke<ArrayBuffer>("cmd_encode_animated_webp_gif", request.stickerBytes);
      return new Uint8Array(encoded);
    }
    throw new Error("encode-failed: Use the social video editor to encode video clips as Animated WebP");
  }
}

interface RawCommittedDto {
  webp_bytes: number[];
  webp_info: {
    byte_len: number;
    frame_count: number;
  };
  audio_wav_bytes?: number[] | null;
  duration_ms: number;
  audio_mode: "original" | "replaced" | "none";
}

async function stageReplacementAudioIfPresent(jobId: string, bytes?: Uint8Array): Promise<boolean> {
  if (!bytes || bytes.byteLength === 0) return false;
  await invoke("cmd_stage_job_replacement_audio", bytes, {
    headers: { "x-job-id": encodeURIComponent(jobId) }
  });
  return true;
}

const desktopSocialVideo: SocialVideoBridge | undefined = isTauriRuntime()
  ? {
      async getExtractorStatus(): Promise<ExtractorToolStatus> {
        return invoke<ExtractorToolStatus>("cmd_extractor_status");
      },

      async installExtractor(): Promise<ExtractorToolStatus> {
        return invoke<ExtractorToolStatus>("cmd_install_extractor");
      },

      async importSocialUrl(
        url: string,
        onProgress?: (event: VideoImportProgress) => void
      ): Promise<ImportedVideoJob> {
        const channel = new Channel<VideoImportProgress>();
        channel.onmessage = (ev) => {
          onProgress?.(ev);
        };
        return invoke<ImportedVideoJob>("cmd_import_social_video", {
          url,
          onProgress: channel
        });
      },

      async importLocalVideoPath(
        path: string,
        onProgress?: (event: VideoImportProgress) => void
      ): Promise<ImportedVideoJob> {
        const channel = new Channel<VideoImportProgress>();
        channel.onmessage = (ev) => {
          onProgress?.(ev);
        };
        return invoke<ImportedVideoJob>("cmd_import_local_video_path", {
          path,
          onProgress: channel
        });
      },

      async importLocalVideo(file: File): Promise<ImportedVideoJob> {
        const nativePath = (file as File & { path?: unknown }).path;
        if (typeof nativePath === "string" && nativePath.length > 0) {
          const channel = new Channel<VideoImportProgress>();
          return invoke<ImportedVideoJob>("cmd_import_local_video_path", {
            path: nativePath,
            onProgress: channel
          });
        }
        const buf = new Uint8Array(await file.arrayBuffer());
        return invoke<ImportedVideoJob>("cmd_import_local_video_bytes", buf, {
          headers: fileNameHeader(file.name)
        });
      },

      onNativeVideoDrop(handler: (path: string) => void): () => void {
        let active = true;
        let unlisten: (() => void) | null = null;
        void getCurrentWebview()
          .onDragDropEvent((event) => {
            if (!active || event.payload.type !== "drop") return;
            const match = event.payload.paths.find((p) => isVideoFilePath(p));
            if (match) {
              handler(match);
            }
          })
          .then((fn) => {
            if (active) {
              unlisten = fn;
            } else {
              fn();
            }
          })
          .catch(() => undefined);
        return () => {
          active = false;
          unlisten?.();
        };
      },

      async cancelJob(jobId: string): Promise<void> {
        await invoke("cmd_cancel_video_job", { jobId });
      },

      async cleanupAllJobs(): Promise<void> {
        await invoke("cmd_cleanup_all_video_jobs");
      },

      async commitSticker(params: CommitVideoStickerParams): Promise<CommittedVideoStickerResult> {
        const useStagedAudio = await stageReplacementAudioIfPresent(
          params.job_id,
          params.replacement_audio_bytes
        );
        const dto = await invoke<RawCommittedDto>("cmd_commit_video_sticker", {
          req: {
            job_id: params.job_id,
            start_ms: params.start_ms,
            end_ms: params.end_ms,
            crop_x: params.crop_x,
            crop_y: params.crop_y,
            crop_zoom: params.crop_zoom,
            audio_mode: params.audio_mode,
            volume: params.volume,
            audio_start_ms: params.audio_start_ms ?? null,
            audio_end_ms: params.audio_end_ms ?? null,
            audio_offset_ms: params.audio_offset_ms ?? null,
            replacement_audio_bytes: null,
            use_staged_replacement_audio: useStagedAudio,
            cleanup_after: params.cleanup_after
          }
        });
        return {
          webp_bytes: new Uint8Array(dto.webp_bytes),
          audio_wav_bytes: dto.audio_wav_bytes ? new Uint8Array(dto.audio_wav_bytes) : null,
          duration_ms: dto.duration_ms,
          audio_mode: dto.audio_mode,
          size_bytes: dto.webp_info.byte_len,
          frame_count: dto.webp_info.frame_count
        };
      },

      async exportVideo(params: ExportVideoJobParams): Promise<Uint8Array> {
        const useStagedAudio = await stageReplacementAudioIfPresent(
          params.job_id,
          params.replacement_audio_bytes
        );
        const buffer = await invoke<ArrayBuffer>("cmd_export_video_job", {
          req: {
            job_id: params.job_id,
            profile: params.profile,
            start_ms: params.start_ms,
            end_ms: params.end_ms,
            crop_x: params.crop_x,
            crop_y: params.crop_y,
            crop_zoom: params.crop_zoom,
            matte_color_hex: params.matte_color_hex,
            audio_mode: params.audio_mode,
            volume: params.volume,
            audio_start_ms: params.audio_start_ms ?? null,
            audio_end_ms: params.audio_end_ms ?? null,
            audio_offset_ms: params.audio_offset_ms ?? null,
            replacement_audio_bytes: null,
            use_staged_replacement_audio: useStagedAudio,
            cleanup_after: params.cleanup_after
          }
        });
        return new Uint8Array(buffer);
      }
    }
  : undefined;

const shell: ShellBridge = {
  socialVideo: desktopSocialVideo,
  library: isTauriRuntime() ? createTauriLibraryStore() : createIndexedDbLibraryStore(),

  camera: {
    openStream: openCameraStream,
    startRecording: startCameraVideoRecording,
    capturePhoto: captureCameraPhotoPng
  },

  async startAudioRecording() {
    return startMicrophoneRecording();
  },

  async saveArtifact(artifact: ExportArtifact) {
    if (isTauriRuntime()) {
      await invoke("cmd_save_export_to_downloads", artifact.bytes, {
        headers: fileNameHeader(artifact.fileName)
      });
      return;
    }
    const blob = new Blob([artifact.bytes.slice().buffer], { type: artifact.mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = artifact.fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  },

  async copyArtifactToClipboard(artifact: ExportArtifact) {
    if (isTauriRuntime()) {
      await invoke("cmd_copy_artifact_to_clipboard", artifact.bytes, {
        headers: fileNameHeader(artifact.fileName)
      });
      return;
    }
    if (navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
      try {
        const blob = new Blob([artifact.bytes.slice().buffer], { type: artifact.mimeType });
        await navigator.clipboard.write([new ClipboardItem({ [artifact.mimeType]: blob })]);
      } catch {
        // Browser may restrict video MIME clipboard writes outside Tauri
      }
    }
  }
};

const locale = detectLocale(navigator.language);

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <StikSoundMinimalApp
      engine={new DesktopMediaEngine()}
      providers={[new MyInstantsProvider(desktopFetch)]}
      shell={shell}
      platform={{ videoStickers: true }}
      initialLocale={locale}
      appVersion={pkg.version}
    />
  </React.StrictMode>
);
