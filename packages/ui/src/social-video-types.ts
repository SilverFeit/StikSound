import type { AudioMode } from "@stiksound/core";

export interface ExtractorToolStatus {
  available: boolean;
  source: string;
  path?: string | null;
  version?: string | null;
  ffmpeg_available?: boolean;
  ffmpeg_source?: string | null;
  ffmpeg_auto_installable?: boolean;
}

export interface VideoImportProgress {
  job_id: string;
  state: string;
  downloaded_bytes: number;
  total_bytes?: number | null;
  percent?: number | null;
  eta_seconds?: number | null;
  message?: string | null;
}

export interface VideoAnalysisDto {
  container: string;
  duration_ms: number;
  coded_width: number;
  coded_height: number;
  rotation_deg: number;
  display_width: number;
  display_height: number;
  aspect_ratio: number;
  fps_num: number;
  fps_den: number;
  effective_fps: number;
  is_vfr: boolean;
  pix_fmt: string;
  video_codec: string;
  bitrate_bps?: number | null;
  has_audio: boolean;
  audio_streams_count: number;
  audio_codec?: string | null;
  audio_sample_rate?: number | null;
  audio_duration_ms?: number | null;
}

export interface SocialVideoMetadataDto {
  platform: "instagram" | "tiktok" | "local";
  original_url?: string | null;
  resolved_url?: string | null;
  video_id?: string | null;
  author?: string | null;
  title?: string | null;
  thumbnail_url?: string | null;
  duration_ms?: number | null;
  width?: number | null;
  height?: number | null;
  fps?: number | null;
  video_codec?: string | null;
  has_audio?: boolean | null;
  audio_codec?: string | null;
  available_heights: number[];
}

export interface ImportedVideoJob {
  job_id: string;
  preview_url: string;
  audio_url?: string | null;
  analysis: VideoAnalysisDto;
  metadata: SocialVideoMetadataDto;
  waveform_mins?: number[] | null;
  waveform_maxs?: number[] | null;
  source_size_bytes: number;
  media_kind?: "video" | "image";
  image_bytes?: number[] | Uint8Array | null;
  image_file_name?: string | null;
}

export interface CommitVideoStickerParams {
  job_id: string;
  start_ms: number;
  end_ms: number;
  crop_x: number;
  crop_y: number;
  crop_zoom: number;
  audio_mode: AudioMode;
  volume: number;
  audio_start_ms?: number;
  audio_end_ms?: number;
  audio_offset_ms?: number;
  replacement_audio_bytes?: Uint8Array;
  cleanup_after: boolean;
}

export interface CommittedVideoStickerResult {
  webp_bytes: Uint8Array;
  audio_wav_bytes?: Uint8Array | null;
  duration_ms: number;
  audio_mode: AudioMode;
  size_bytes: number;
  frame_count: number;
}

export interface ExportVideoJobParams {
  job_id: string;
  profile: "video-mp4" | "video-webm-alpha";
  start_ms: number;
  end_ms: number;
  crop_x: number;
  crop_y: number;
  crop_zoom: number;
  matte_color_hex: string;
  audio_mode: AudioMode;
  volume: number;
  audio_start_ms?: number;
  audio_end_ms?: number;
  audio_offset_ms?: number;
  replacement_audio_bytes?: Uint8Array;
  cleanup_after: boolean;
}

export interface SocialVideoBridge {
  getExtractorStatus(): Promise<ExtractorToolStatus>;
  installExtractor(): Promise<ExtractorToolStatus>;
  importSocialUrl(
    url: string,
    onProgress?: (event: VideoImportProgress) => void
  ): Promise<ImportedVideoJob>;
  importLocalVideo(file: File): Promise<ImportedVideoJob>;
  /**
   * Streams a local video directly from its filesystem path without serializing bytes through the WebView.
   */
  importLocalVideoPath?(
    path: string,
    onProgress?: (event: VideoImportProgress) => void
  ): Promise<ImportedVideoJob>;
  /**
   * Subscribes to native OS file-drop events carrying filesystem paths (Desktop/Tauri).
   * Returns an unsubscribe function.
   */
  onNativeVideoDrop?(handler: (path: string) => void): () => void;
  cancelJob(jobId: string): Promise<void>;
  cleanupAllJobs(): Promise<void>;
  commitSticker(params: CommitVideoStickerParams): Promise<CommittedVideoStickerResult>;
  exportVideo(params: ExportVideoJobParams): Promise<Uint8Array>;
}

const IG_HOSTS = new Set(["instagram.com", "www.instagram.com", "m.instagram.com", "instagr.am"]);
const TT_HOSTS = new Set([
  "tiktok.com",
  "www.tiktok.com",
  "m.tiktok.com",
  "vm.tiktok.com",
  "vt.tiktok.com"
]);

/**
 * Lightweight client-side hint for detecting Instagram or TikTok URLs.
 * Authoritative SSRF/host/path validation is always enforced in Rust (`stiksound-social-import`).
 */
export function detectSocialPlatformHint(raw: string): "instagram" | "tiktok" | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:") return null;
    const host = u.hostname.toLowerCase();
    if (IG_HOSTS.has(host)) return "instagram";
    if (TT_HOSTS.has(host)) return "tiktok";
    return null;
  } catch {
    return null;
  }
}
