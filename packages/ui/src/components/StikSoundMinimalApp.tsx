import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_STATUS_PLACEMENT,
  EXPORT_PROFILES,
  LIMITS,
  LOCALE_NATIVE_NAMES,
  ProjectController,
  SUPPORTED_LOCALES,
  computeSquareCrop,
  createProject,
  formatError,
  isVideoFormat,
  resetProject,
  stickerMimeType,
  type AudioMode,
  type ExportArtifact,
  type ExportProfileId,
  type LocaleCode,
  type MediaEngine,
  type ProjectWorkspaceState,
  type SoundProvider,
  type StatusOverlayPlacement
} from "@stiksound/core";
import arLocale from "../locales/ar.json";
import deLocale from "../locales/de.json";
import enLocale from "../locales/en.json";
import esLocale from "../locales/es.json";
import frLocale from "../locales/fr.json";
import itLocale from "../locales/it.json";
import ptLocale from "../locales/pt.json";
import ruLocale from "../locales/ru.json";
import zhLocale from "../locales/zh.json";
import {
  detectSocialPlatformHint,
  type ImportedVideoJob,
  type SocialVideoBridge
} from "../social-video-types";
import { checkLatestRelease, type ReleaseInfo } from "../update-checker";
import { libraryKindForFormat } from "../library/classify";
import { generateLibraryThumbnail } from "../library/thumbnail";
import type { LibraryEntryMeta, LibraryStore } from "../library/types";
import { AudioModeSelector } from "./AudioModeSelector";
import { CameraCaptureModal, type CameraCaptureBridge } from "./CameraCaptureModal";
import { LibraryConsentDialog, LibraryView } from "./LibraryView";
import { SocialVideoImportModal } from "./SocialVideoImportModal";
import { SquareCropStage } from "./SquareCropStage";
import { StatusComposerStage } from "./StatusComposerStage";
import { TimelineTrimBar } from "./TimelineTrimBar";
import { VideoTrimTimeline } from "./VideoTrimTimeline";

export type ShareOutcome = "shared" | "cancelled" | "needs-tap";

export interface AudioRecordingSession {
  stop(): Promise<{ bytes: Uint8Array; name: string }>;
  cancel(): void;
}

export interface ShellBridge {
  saveArtifact(artifact: ExportArtifact): Promise<string | void>;
  copyArtifactToClipboard?(artifact: ExportArtifact): Promise<void>;
  /**
   * Mobile web: hand the video to the OS share sheet (WhatsApp, Save Video, Files).
   * Return "needs-tap" when the browser refused because the user gesture expired.
   */
  shareArtifact?(artifact: ExportArtifact): Promise<ShareOutcome>;
  saveProjectZip?(zipBytes: Uint8Array, suggestedName: string): Promise<void>;
  openProjectZip?(): Promise<Uint8Array | null>;
  /** Chrome extension: leave popup/side panel and open the full editor in its own browser tab. */
  openInTab?(): Promise<void> | void;
  /** Chrome extension popup: open StikSound docked in the browser Side Panel. */
  openSidePanel?(): Promise<void> | void;
  /** Desktop 2.0: social & local video ephemeral pipeline bridge (Tauri IPC). */
  socialVideo?: SocialVideoBridge;
  /** Microphone audio recording session (up to LIMITS.MAX_RECORDING_MS). */
  startAudioRecording?(): Promise<AudioRecordingSession>;
  /** Camera sticker capture bridge (live video + photo snapshot). */
  camera?: CameraCaptureBridge;
  /** Local library of stickers and sounds. Absent in the headless CLI. */
  library?: LibraryStore;
}

export interface PlatformOptions {
  /** Offer transparent WebM output. Mobile Safari cannot encode it. Default true. */
  transparentVideo?: boolean;
  /** Show the MyInstants URL field. Plain web pages are blocked by CORS. Default true. */
  myInstantsUrl?: boolean;
  /** Offer short video clips (MP4/MOV/WebM) in the sticker picker. Needs the web media engine. Default false. */
  videoStickers?: boolean;
}

const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif";
const VIDEO_ACCEPT = "video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm";

export type UiLabels = typeof esLocale;

export interface StikSoundMinimalAppProps {
  engine: MediaEngine;
  providers?: SoundProvider[];
  shell: ShellBridge;
  initialLocale?: LocaleCode;
  initialState?: ProjectWorkspaceState;
  platform?: PlatformOptions;
  labelOverrides?: Partial<Record<LocaleCode, Partial<UiLabels>>>;
  appVersion?: string;
  /**
   * Override the GitHub release update check, or pass `false` to disable it.
   * Defaults to checking `SilverFeit/StikSound` latest release automatically.
   */
  checkForUpdate?: ((currentVersion: string, signal?: AbortSignal) => Promise<ReleaseInfo | null>) | false;
}

const REPO_URL = "https://github.com/SilverFeit/StikSound";

const LOCALES: Record<LocaleCode, UiLabels> = {
  es: esLocale,
  en: enLocale,
  pt: ptLocale,
  fr: frLocale,
  de: deLocale,
  it: itLocale,
  ru: ruLocale,
  zh: zhLocale,
  ar: arLocale
};

function videoMime(format: string): string {
  if (format === "webm") return "video/webm";
  if (format === "mov") return "video/quicktime";
  return "video/mp4";
}

function arrayBufferPart(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

function audioMimeType(format: string): string {
  switch (format) {
    case "mp3":
      return "audio/mpeg";
    case "wav":
      return "audio/wav";
    case "ogg":
      return "audio/ogg";
    case "m4a":
      return "audio/mp4";
    case "aac":
      return "audio/aac";
    default:
      return "audio/mpeg";
  }
}

export const StikSoundMinimalApp: React.FC<StikSoundMinimalAppProps> = ({
  engine,
  providers = [],
  shell,
  initialLocale = "es",
  initialState,
  platform,
  labelOverrides,
  appVersion = "2.0.1",
  checkForUpdate
}) => {
  const allowTransparent = platform?.transparentVideo !== false;
  const allowMyInstantsUrl = platform?.myInstantsUrl !== false;
  const allowVideoStickers = platform?.videoStickers === true;
  const controller = useMemo(() => new ProjectController(engine, providers), [engine, providers]);
  const [locale, setLocale] = useState<LocaleCode>(initialLocale);
  const [project, setProject] = useState<ProjectWorkspaceState>(() => initialState ?? createProject());
  const [urlInput, setUrlInput] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [readyArtifact, setReadyArtifact] = useState<ExportArtifact | null>(null);
  const [workspaceMode, setWorkspaceMode] = useState<"sticker" | "status">(() =>
    initialState?.manifest.status ? "status" : "sticker"
  );
  const [maxDurationMs, setMaxDurationMs] = useState<5000 | 10000>(() =>
    initialState?.manifest.status ? 5_000 : 10_000
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<ReleaseInfo | null>(null);
  // StikSound 2.0: Social & local ephemeral video editor state
  const [socialModalOpen, setSocialModalOpen] = useState(false);
  const [socialInitialUrl, setSocialInitialUrl] = useState("");
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryConsentOpen, setLibraryConsentOpen] = useState(false);
  const [libraryConsentBusy, setLibraryConsentBusy] = useState(false);
  const [libraryLocation, setLibraryLocation] = useState<string | null>(null);
  const [recordingStarting, setRecordingStarting] = useState(false);
  const [recordingMs, setRecordingMs] = useState<number | null>(null);
  const recordingSessionRef = useRef<AudioRecordingSession | null>(null);
  const recordingStartedAtRef = useRef<number>(0);
  const [activeVideoJob, setActiveVideoJob] = useState<ImportedVideoJob | null>(null);
  const [videoStartMs, setVideoStartMs] = useState(0);
  const [videoEndMs, setVideoEndMs] = useState(5000);
  const [videoCropX, setVideoCropX] = useState(0.5);
  const [videoCropY, setVideoCropY] = useState(0.5);
  const [videoCropZoom, setVideoCropZoom] = useState(1);
  const [videoAudioMode, setVideoAudioMode] = useState<AudioMode>("none");
  const [videoAudioOffsetMs, setVideoAudioOffsetMs] = useState(0);
  const [videoIsPlaying, setVideoIsPlaying] = useState(true);
  const socialVideoRef = useRef<HTMLVideoElement | null>(null);
  const activeVideoJobIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeVideoJobIdRef.current = activeVideoJob?.job_id ?? null;
  }, [activeVideoJob]);

  useEffect(() => {
    return () => {
      if (activeVideoJobIdRef.current && shell.socialVideo) {
        void shell.socialVideo.cancelJob(activeVideoJobIdRef.current).catch(() => undefined);
      }
    };
  }, [shell.socialVideo]);

  useEffect(() => {
    if (checkForUpdate === false) {
      setAvailableUpdate(null);
      return;
    }
    const isVitest =
      typeof process !== "undefined" &&
      Boolean((process as { env?: Record<string, string | undefined> }).env?.VITEST);
    if (!checkForUpdate && isVitest) return;

    let cancelled = false;
    const abortController = typeof AbortController !== "undefined" ? new AbortController() : undefined;
    const runCheck = checkForUpdate
      ? () => checkForUpdate(appVersion, abortController?.signal)
      : () => checkLatestRelease(appVersion, { signal: abortController?.signal });

    Promise.resolve()
      .then(runCheck)
      .then((release) => {
        if (!cancelled) {
          setAvailableUpdate(release);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      abortController?.abort();
    };
  }, [appVersion, checkForUpdate]);

  const stickerFileInputRef = useRef<HTMLInputElement>(null);
  const statusBgInputRef = useRef<HTMLInputElement>(null);
  const projectZipInputRef = useRef<HTMLInputElement>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const playbackTimerRef = useRef<number | null>(null);

  const copy: UiLabels = useMemo(
    () => ({ ...LOCALES[locale], ...labelOverrides?.[locale] }),
    [locale, labelOverrides]
  );
  const sticker = project.manifest.stickers[0];
  const audio = project.manifest.audios[0];
  const assoc = project.manifest.associations[0];
  const statusComp = project.manifest.status;
  const statusBgAsset = statusComp?.background.kind === "photo" ? statusComp.background.asset : undefined;
  const activeProfile = project.manifest.export.profile;
  const profileDef = EXPORT_PROFILES[activeProfile];
  const effectiveMaxAudioMs = profileDef.requiresAudio
    ? Math.min(maxDurationMs, profileDef.maxAudioMs)
    : maxDurationMs;
  const stickerIsVideo = Boolean(sticker) && isVideoFormat(sticker!.format);
  // Sound taken from the clip itself: the trim window also picks which part of the clip is used.
  const audioFromVideo = audio?.source.type === "video-track";
  const videoOffsetMs = stickerIsVideo && audioFromVideo ? assoc?.start_ms ?? 0 : 0;

  const stickerFile = sticker?.file;
  const stickerFormat = sticker?.format;
  const stickerPreviewUrl = useMemo(() => {
    if (!stickerFile || !stickerFormat) return null;
    const bytes = project.assets.get(stickerFile);
    if (!bytes || typeof URL.createObjectURL !== "function") return null;
    const blob = new Blob([bytes.slice().buffer], { type: stickerMimeType(stickerFormat) });
    return URL.createObjectURL(blob);
  }, [stickerFile, stickerFormat, project.assets]);

  const statusBgFile = statusBgAsset?.file;
  const statusBgFormat = statusBgAsset?.format;
  const statusBgPreviewUrl = useMemo(() => {
    if (!statusBgFile || !statusBgFormat) return null;
    const bytes = project.assets.get(statusBgFile);
    if (!bytes || typeof URL.createObjectURL !== "function") return null;
    const blob = new Blob([bytes.slice().buffer], { type: stickerMimeType(statusBgFormat) });
    return URL.createObjectURL(blob);
  }, [statusBgFile, statusBgFormat, project.assets]);

  // Keep the looping preview clip on the chosen 5 s window.
  useEffect(() => {
    const el = previewVideoRef.current;
    if (!el || !stickerIsVideo) return;
    const startSec = videoOffsetMs / 1000;
    const endSec = startSec + Math.max(0.1, ((assoc?.end_ms ?? 0) - (assoc?.start_ms ?? 0)) / 1000 || 5);
    const onTime = () => {
      if (el.currentTime < startSec - 0.05 || el.currentTime >= endSec) el.currentTime = startSec;
    };
    el.currentTime = startSec;
    el.addEventListener("timeupdate", onTime);
    return () => el.removeEventListener("timeupdate", onTime);
  }, [stickerIsVideo, videoOffsetMs, assoc?.start_ms, assoc?.end_ms, stickerPreviewUrl]);

  const readyVideoUrl = useMemo(() => {
    if (!readyArtifact || typeof URL.createObjectURL !== "function") return null;
    const blob = new Blob([readyArtifact.bytes.slice().buffer], { type: readyArtifact.mimeType });
    return URL.createObjectURL(blob);
  }, [readyArtifact]);

  useEffect(() => {
    return () => {
      if (stickerPreviewUrl && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(stickerPreviewUrl);
      }
    };
  }, [stickerPreviewUrl]);

  useEffect(() => {
    return () => {
      if (statusBgPreviewUrl && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(statusBgPreviewUrl);
      }
    };
  }, [statusBgPreviewUrl]);

  useEffect(() => {
    return () => {
      if (readyVideoUrl && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(readyVideoUrl);
      }
    };
  }, [readyVideoUrl]);

  const stopPlayback = useCallback(() => {
    if (playbackTimerRef.current !== null) {
      window.clearTimeout(playbackTimerRef.current);
      playbackTimerRef.current = null;
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.src = "";
      audioElRef.current = null;
    }
    setIsPlaying(false);
  }, []);

  useEffect(() => stopPlayback, [stopPlayback]);

  const handleError = useCallback(
    (err: unknown) => {
      const localized = formatError(err, locale);
      setErrorMessage(`${localized.title} ${localized.action}`);
      setStatusMessage(null);
    },
    [locale]
  );

  const reportLibrarySaveError = useCallback(() => {
    setErrorMessage(copy.librarySaveError);
    setStatusMessage(null);
  }, [copy.librarySaveError]);

  const rememberAsset = useCallback(
    async (state: ProjectWorkspaceState, which: "sticker" | "audio") => {
      const store = shell.library;
      if (!store) return;
      try {
        const current = await store.status();
        if (current.consent !== "accepted" || current.autoSave === false) return;
        if (which === "sticker") {
          const stickerAsset = state.manifest.stickers[0];
          const assetBytes = stickerAsset ? state.assets.get(stickerAsset.file) : undefined;
          if (!stickerAsset || !assetBytes) return;
          const kind = libraryKindForFormat(stickerAsset.format);
          const thumb = await generateLibraryThumbnail(
            assetBytes,
            kind,
            stickerAsset.format,
            stickerAsset.animated
          ).catch(() => null);
          await store.put({
            bytes: assetBytes,
            sourceName: stickerAsset.source_name,
            kind,
            format: stickerAsset.format,
            width: stickerAsset.width,
            height: stickerAsset.height,
            durationMs: stickerAsset.duration_ms,
            animated: stickerAsset.animated,
            thumbBytes: thumb?.bytes,
            thumbMime: thumb?.mime
          });
          return;
        }
        const audioAsset = state.manifest.audios[0];
        if (!audioAsset || audioAsset.source.type === "video-track") return;
        const assetBytes = state.assets.get(audioAsset.file);
        if (!assetBytes) return;
        await store.put({
          bytes: assetBytes,
          sourceName: audioAsset.source_name,
          kind: "audio",
          format: audioAsset.format,
          durationMs: audioAsset.duration_ms
        });
      } catch {
        reportLibrarySaveError();
      }
    },
    [shell.library, reportLibrarySaveError]
  );

  const rememberVideoJob = useCallback(
    async (job: ImportedVideoJob) => {
      const store = shell.library;
      if (!store?.putVideoJob) return;
      try {
        const current = await store.status();
        if (current.consent !== "accepted" || current.autoSave === false) return;
        const fallbackExt = job.analysis.container || "mp4";
        const sourceName = job.metadata.title?.trim() || `video.${fallbackExt}`;
        await store.putVideoJob(job.job_id, sourceName);
      } catch {
        reportLibrarySaveError();
      }
    },
    [shell.library, reportLibrarySaveError]
  );

  const clearActiveVideoJob = useCallback(() => {
    const prevId = activeVideoJobIdRef.current;
    if (prevId && shell.socialVideo) {
      void shell.socialVideo.cancelJob(prevId).catch(() => undefined);
    }
    setActiveVideoJob(null);
    setVideoIsPlaying(false);
  }, [shell.socialVideo]);

  const handleVideoJobImported = useCallback(
    (job: ImportedVideoJob, options?: { skipRemember?: boolean }) => {
      stopPlayback();
      const prevId = activeVideoJobIdRef.current;
      if (prevId && prevId !== job.job_id && shell.socialVideo) {
        void shell.socialVideo.cancelJob(prevId).catch(() => undefined);
      }
      setSocialModalOpen(false);
      setReadyArtifact(null);
      setDownloadMenuOpen(false);
      setMenuOpen(false);
      setErrorMessage(null);
      setActiveVideoJob(job);
      setVideoStartMs(0);
      const initialEnd = Math.max(
        LIMITS.MIN_TRIM_DURATION_MS,
        Math.min(job.analysis.duration_ms, maxDurationMs)
      );
      setVideoEndMs(initialEnd);
      setVideoCropX(0.5);
      setVideoCropY(0.5);
      setVideoCropZoom(1);
      setVideoAudioOffsetMs(0);
      if (job.analysis.has_audio) {
        setVideoAudioMode("original");
        setStatusMessage(null);
      } else {
        setVideoAudioMode("none");
        setStatusMessage(copy.socialNoAudioBadge);
      }
      setVideoIsPlaying(true);
      if (!options?.skipRemember) {
        void rememberVideoJob(job);
      }
    },
    [stopPlayback, shell.socialVideo, maxDurationMs, copy.socialNoAudioBadge, rememberVideoJob]
  );

  // Keep the ephemeral social video preview looped strictly inside [videoStartMs, videoEndMs].
  useEffect(() => {
    const el = socialVideoRef.current;
    if (!el || !activeVideoJob) return;
    const startSec = videoStartMs / 1000;
    const endSec = Math.max(startSec + 0.1, videoEndMs / 1000);
    const onTime = () => {
      if (el.currentTime < startSec - 0.05 || el.currentTime >= endSec) {
        el.currentTime = startSec;
      }
    };
    el.currentTime = startSec;
    el.addEventListener("timeupdate", onTime);
    return () => el.removeEventListener("timeupdate", onTime);
  }, [activeVideoJob, videoStartMs, videoEndMs]);

  const toggleVideoJobPlay = useCallback(() => {
    const el = socialVideoRef.current;
    if (!el || !activeVideoJob) return;
    if (!el.paused) {
      el.pause();
      stopPlayback();
      setVideoIsPlaying(false);
      return;
    }
    el.currentTime = videoStartMs / 1000;
    el.play().catch(() => undefined);
    setVideoIsPlaying(true);

    // If user chose Replace Audio and has loaded a replacement track, sync it from offset
    if (videoAudioMode === "replaced" && audio && assoc) {
      const bytes = project.assets.get(audio.file);
      if (bytes && typeof Audio !== "undefined" && typeof URL.createObjectURL === "function") {
        stopPlayback();
        const blob = new Blob([bytes.slice().buffer], { type: audioMimeType(audio.format) });
        const url = URL.createObjectURL(blob);
        const audioEl = new Audio(url);
        audioEl.currentTime = assoc.start_ms / 1000;
        audioElRef.current = audioEl;
        setIsPlaying(true);
        const clipDur = Math.max(100, videoEndMs - videoStartMs);
        const delayMs = Math.min(videoAudioOffsetMs, clipDur);
        const startAudio = () => {
          audioEl.play().catch(() => undefined);
          playbackTimerRef.current = window.setTimeout(() => {
            URL.revokeObjectURL(url);
            stopPlayback();
          }, Math.max(100, Math.min(assoc.end_ms - assoc.start_ms, clipDur - delayMs)));
        };
        if (delayMs > 0) {
          playbackTimerRef.current = window.setTimeout(startAudio, delayMs);
        } else {
          startAudio();
        }
      }
    }
  }, [
    activeVideoJob,
    videoStartMs,
    videoEndMs,
    videoAudioMode,
    videoAudioOffsetMs,
    audio,
    assoc,
    project.assets,
    stopPlayback
  ]);

  const handleVideoStepFrame = useCallback(
    (deltaMs: number) => {
      const el = socialVideoRef.current;
      if (!el || !activeVideoJob) return;
      el.pause();
      setVideoIsPlaying(false);
      const minSec = videoStartMs / 1000;
      const maxSec = videoEndMs / 1000;
      const next = Math.max(minSec, Math.min(maxSec, el.currentTime + deltaMs / 1000));
      el.currentTime = next;
    },
    [activeVideoJob, videoStartMs, videoEndMs]
  );

function isVideoContainerBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  // WebM EBML header
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return true;
  }
  // ISO-BMFF MP4/MOV ftyp/moov/mdat/wide/free (excluding audio-only M4A/M4B/M4P)
  const tag = String.fromCharCode(bytes[4]!, bytes[5]!, bytes[6]!, bytes[7]!);
  if (tag === "ftyp") {
    const brand = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!);
    return brand !== "M4A " && brand !== "M4B " && brand !== "M4P ";
  }
  return tag === "moov" || tag === "mdat" || tag === "wide" || tag === "free";
}

function inferVideoMimeType(bytes: Uint8Array, name: string): string {
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return "video/webm";
  }
  if (/\.webm$/i.test(name)) return "video/webm";
  if (/\.mov$/i.test(name)) return "video/quicktime";
  return "video/mp4";
}

  const importStickerBytes = useCallback(
    async (
      bytes: Uint8Array,
      name: string,
      rawFile?: File,
      options?: { skipRemember?: boolean }
    ): Promise<boolean> => {
      // On Desktop with socialVideo bridge, route all video clips (local files, camera recordings,
      // pasted videos) through the FFmpeg ephemeral pipeline instead of the classic image flow.
      const isVideoInput =
        isVideoContainerBytes(bytes) ||
        Boolean(rawFile?.type.startsWith("video/")) ||
        /\.(mp4|mov|m4v|webm)$/i.test(name);
      if (shell.socialVideo && isVideoInput) {
        setIsBusy(true);
        setErrorMessage(null);
        setStatusMessage(null);
        try {
          const videoFile =
            rawFile ??
            new File([bytes.slice().buffer], name || "camera-recording.webm", {
              type: inferVideoMimeType(bytes, name)
            });
          const job = await shell.socialVideo.importLocalVideo(videoFile);
          handleVideoJobImported(job, options);
          return true;
        } catch (err) {
          handleError(err);
          return false;
        } finally {
          setIsBusy(false);
        }
      }
      clearActiveVideoJob();
      setIsBusy(true);
      setErrorMessage(null);
      setStatusMessage(null);
      setReadyArtifact(null);
      setDownloadMenuOpen(false);
      try {
        const next = await controller.importSticker(project, bytes, name, effectiveMaxAudioMs);
        setProject(next);
        const nextSticker = next.manifest.stickers[0];
        if (nextSticker && isVideoFormat(nextSticker.format) && nextSticker.audio_mode === "none") {
          setStatusMessage(copy.videoSilentToast);
        }
        if (!options?.skipRemember) {
          await rememberAsset(next, "sticker");
        }
        return true;
      } catch (err) {
        handleError(err);
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [
      shell.socialVideo,
      handleVideoJobImported,
      clearActiveVideoJob,
      controller,
      project,
      effectiveMaxAudioMs,
      handleError,
      copy,
      rememberAsset
    ]
  );

  // Desktop native OS file-drop fast path: streams local videos directly from disk via
  // cmd_import_local_video_path instead of reading up to 100 MiB into WebView memory.
  useEffect(() => {
    const bridge = shell.socialVideo;
    if (!bridge?.onNativeVideoDrop || !bridge.importLocalVideoPath) return;
    return bridge.onNativeVideoDrop((filePath) => {
      setIsBusy(true);
      setErrorMessage(null);
      setStatusMessage(null);
      void bridge
        .importLocalVideoPath!(filePath)
        .then((job) => {
          handleVideoJobImported(job);
        })
        .catch((err) => {
          handleError(err);
        })
        .finally(() => {
          setIsBusy(false);
        });
    });
  }, [shell.socialVideo, handleVideoJobImported, handleError]);

  const importStatusBackgroundPhotoBytes = useCallback(
    async (bytes: Uint8Array, name: string): Promise<boolean> => {
      stopPlayback();
      setIsBusy(true);
      setErrorMessage(null);
      setStatusMessage(null);
      setReadyArtifact(null);
      setDownloadMenuOpen(false);
      try {
        const next = await controller.importStatusBackgroundPhoto(project, bytes, name);
        setProject(next);
        return true;
      } catch (err) {
        handleError(err);
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [controller, project, handleError, stopPlayback]
  );

  const updateStatusPlacement = useCallback(
    (patch: Partial<StatusOverlayPlacement>) => {
      setReadyArtifact(null);
      setProject((prev) => controller.updateStatusPlacement(prev, patch));
    },
    [controller]
  );

  const importAudioBytes = useCallback(
    async (bytes: Uint8Array, name: string, options?: { skipRemember?: boolean }): Promise<boolean> => {
      stopPlayback();
      setIsBusy(true);
      setErrorMessage(null);
      setStatusMessage(null);
      setReadyArtifact(null);
      setDownloadMenuOpen(false);
      try {
        const next = await controller.importAudioFile(
          project,
          bytes,
          name,
          { type: "local" },
          effectiveMaxAudioMs
        );
        setProject(next);
        if (!options?.skipRemember) {
          await rememberAsset(next, "audio");
        }
        return true;
      } catch (err) {
        handleError(err);
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [controller, project, effectiveMaxAudioMs, handleError, stopPlayback, rememberAsset]
  );

  const importMyInstantsUrl = useCallback(
    async (rawUrl: string) => {
      if (detectSocialPlatformHint(rawUrl)) {
        stopPlayback();
        setErrorMessage(null);
        setStatusMessage(null);
        if (shell.socialVideo) {
          setSocialInitialUrl(rawUrl.trim());
          setSocialModalOpen(true);
        } else {
          setErrorMessage(copy.socialUrlDesktopOnly);
        }
        return;
      }
      stopPlayback();
      setIsBusy(true);
      setErrorMessage(null);
      setStatusMessage(null);
      setReadyArtifact(null);
      setDownloadMenuOpen(false);
      try {
        const next = await controller.importAudioUrl(project, rawUrl, effectiveMaxAudioMs);
        setProject(next);
        setUrlInput("");
        await rememberAsset(next, "audio");
      } catch (err) {
        handleError(err);
      } finally {
        setIsBusy(false);
      }
    },
    [controller, project, effectiveMaxAudioMs, handleError, stopPlayback, shell.socialVideo, copy.socialUrlDesktopOnly, rememberAsset]
  );

  const useLibraryEntry = useCallback(
    async (entry: LibraryEntryMeta) => {
      const store = shell.library;
      if (!store) return;
      if (entry.invalid) {
        setErrorMessage(copy.libraryInvalidEntry);
        setStatusMessage(null);
        return;
      }
      if (entry.missing) {
        setErrorMessage(copy.libraryMissingFile);
        setStatusMessage(null);
        return;
      }
      // Desktop zero-copy fast path: open video directly from library folder on disk
      if (entry.kind === "video" && shell.socialVideo && store.openVideoJob) {
        setIsBusy(true);
        setErrorMessage(null);
        setStatusMessage(null);
        try {
          const job = await store.openVideoJob(entry.id);
          handleVideoJobImported(job, { skipRemember: true });
          await store.touch(entry.id).catch(() => undefined);
          setLibraryOpen(false);
        } catch (err) {
          const msg = String(err ?? "");
          if (msg.includes("missing-library-file")) {
            setErrorMessage(copy.libraryMissingFile);
            setStatusMessage(null);
          } else {
            handleError(err);
          }
        } finally {
          setIsBusy(false);
        }
        return;
      }

      let bytes: Uint8Array | null;
      try {
        bytes = await store.getBytes(entry.id);
      } catch {
        setErrorMessage(copy.libraryLoadError);
        setStatusMessage(null);
        return;
      }
      if (!bytes) {
        setErrorMessage(copy.libraryMissingFile);
        setStatusMessage(null);
        return;
      }
      const ext = entry.format === "jpeg" ? "jpg" : entry.format;
      const base = entry.sourceName.trim() || `library.${ext}`;
      const lower = base.toLowerCase();
      const hasExt =
        lower.endsWith(`.${ext}`) || (entry.format === "jpeg" && lower.endsWith(".jpeg"));
      const name = hasExt ? base : `${base}.${ext}`;
      const loaded =
        entry.kind === "audio"
          ? await importAudioBytes(bytes, name, { skipRemember: true })
          : entry.kind === "video" && shell.socialVideo
            ? await importStickerBytes(
                bytes,
                name,
                new File([arrayBufferPart(bytes)], name, { type: videoMime(entry.format) }),
                { skipRemember: true }
              )
            : await importStickerBytes(bytes, name, undefined, { skipRemember: true });
      if (!loaded) return;
      await store.touch(entry.id).catch(() => undefined);
      setLibraryOpen(false);
    },
    [
      shell.library,
      shell.socialVideo,
      copy.libraryInvalidEntry,
      copy.libraryMissingFile,
      copy.libraryLoadError,
      handleVideoJobImported,
      handleError,
      importAudioBytes,
      importStickerBytes
    ]
  );

  const openLibrary = useCallback(async () => {
    const store = shell.library;
    if (!store) return;
    setMenuOpen(false);
    setDownloadMenuOpen(false);
    if (libraryOpen) {
      setLibraryOpen(false);
      return;
    }
    try {
      const current = await store.status();
      if (current.consent === "accepted") {
        setLibraryConsentOpen(false);
        setLibraryOpen(true);
        return;
      }
      setLibraryLocation(current.locationLabel);
      setLibraryConsentOpen(true);
    } catch {
      setErrorMessage(copy.libraryLoadError);
      setStatusMessage(null);
    }
  }, [shell.library, libraryOpen, copy.libraryLoadError]);

  const acceptLibrary = useCallback(async () => {
    const store = shell.library;
    if (!store || libraryConsentBusy) return;
    setLibraryConsentBusy(true);
    try {
      const current = await store.setConsent("accepted");
      setLibraryLocation(current.locationLabel);
      setLibraryConsentOpen(false);
      setLibraryOpen(true);
    } catch {
      setErrorMessage(copy.libraryLoadError);
      setStatusMessage(null);
    } finally {
      setLibraryConsentBusy(false);
    }
  }, [shell.library, libraryConsentBusy, copy.libraryLoadError]);

  const declineLibrary = useCallback(async () => {
    const store = shell.library;
    if (libraryConsentBusy) return;
    setLibraryConsentBusy(true);
    if (store) {
      try {
        await store.setConsent("declined");
      } catch {
        // A failed refusal still leaves the media folder uncreated.
      }
    }
    setLibraryConsentBusy(false);
    setLibraryConsentOpen(false);
    setLibraryOpen(false);
  }, [shell.library, libraryConsentBusy]);

  const cancelRecording = useCallback(() => {
    const session = recordingSessionRef.current;
    recordingSessionRef.current = null;
    if (session) {
      session.cancel();
    }
    setRecordingStarting(false);
    setRecordingMs(null);
  }, []);

  useEffect(() => cancelRecording, [cancelRecording]);

  const stopRecording = useCallback(async () => {
    const session = recordingSessionRef.current;
    if (!session) return;
    recordingSessionRef.current = null;
    setRecordingMs(null);
    setIsBusy(true);
    try {
      const take = await session.stop();
      await importAudioBytes(take.bytes, take.name);
    } catch (err) {
      handleError(err);
      setIsBusy(false);
    }
  }, [importAudioBytes, handleError]);

  const startRecording = useCallback(async () => {
    if (!shell.startAudioRecording || recordingSessionRef.current || recordingStarting || isBusy) {
      return;
    }
    stopPlayback();
    setErrorMessage(null);
    setStatusMessage(null);
    setReadyArtifact(null);
    setDownloadMenuOpen(false);
    setRecordingStarting(true);
    try {
      const session = await shell.startAudioRecording();
      recordingSessionRef.current = session;
      recordingStartedAtRef.current = Date.now();
      setRecordingMs(0);
    } catch (err) {
      handleError(err);
    } finally {
      setRecordingStarting(false);
    }
  }, [shell, recordingStarting, isBusy, stopPlayback, handleError]);

  useEffect(() => {
    if (recordingMs === null) return;
    const interval = window.setInterval(() => {
      const elapsed = Date.now() - recordingStartedAtRef.current;
      if (elapsed >= LIMITS.MAX_RECORDING_MS) {
        window.clearInterval(interval);
        void stopRecording();
      } else {
        setRecordingMs(elapsed);
      }
    }, 200);
    return () => window.clearInterval(interval);
  }, [recordingMs !== null, stopRecording]);

  const handleGlobalPaste = useCallback(
    async (e: ClipboardEvent) => {
      if (libraryOpen || libraryConsentOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      const candidates: Array<{ file: File; rank: number }> = [];
      const rankImage = (mime: string, name: string): number => {
        const m = mime.toLowerCase();
        const n = name.toLowerCase();
        if (m === "image/gif" || n.endsWith(".gif")) return 3;
        if (m === "image/webp" || n.endsWith(".webp")) return 2;
        return 1;
      };

      const files = e.clipboardData?.files;
      if (files) {
        for (let i = 0; i < files.length; i++) {
          const f = files[i]!;
          if (f.type.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(f.name)) {
            candidates.push({ file: f, rank: rankImage(f.type, f.name) });
          }
        }
      }

      const items = e.clipboardData?.items;
      if (items) {
        for (let i = 0; i < items.length; i++) {
          const item = items[i]!;
          if (item.type.startsWith("image/")) {
            const file = item.getAsFile();
            if (file) {
              candidates.push({ file, rank: rankImage(item.type || file.type, file.name) });
            }
          }
        }
      }

      if (candidates.length > 0) {
        candidates.sort((a, b) => b.rank - a.rank);
        const best = candidates[0]!.file;
        e.preventDefault();
        await importStickerBytes(new Uint8Array(await best.arrayBuffer()), best.name || "pasted.png");
        return;
      }
      const text = e.clipboardData?.getData("text/plain")?.trim();
      if (text && /^https?:\/\//i.test(text)) {
        if (detectSocialPlatformHint(text)) {
          e.preventDefault();
          if (shell.socialVideo) {
            setSocialInitialUrl(text);
            setSocialModalOpen(true);
          } else {
            setErrorMessage(copy.socialUrlDesktopOnly);
            setStatusMessage(null);
          }
          return;
        }
        if (allowMyInstantsUrl) {
          e.preventDefault();
          setUrlInput(text);
          await importMyInstantsUrl(text);
        }
      }
    },
    [
      libraryOpen,
      libraryConsentOpen,
      importStickerBytes,
      importMyInstantsUrl,
      allowMyInstantsUrl,
      shell.socialVideo,
      copy.socialUrlDesktopOnly
    ]
  );

  useEffect(() => {
    window.addEventListener("paste", handleGlobalPaste);
    return () => window.removeEventListener("paste", handleGlobalPaste);
  }, [handleGlobalPaste]);

  const togglePlay = useCallback(() => {
    if (isPlaying) {
      stopPlayback();
      return;
    }
    if (!audio || !assoc) return;
    const bytes = project.assets.get(audio.file);
    if (!bytes || typeof Audio === "undefined" || typeof URL.createObjectURL !== "function") return;

    const blob = new Blob([bytes.slice().buffer], { type: audioMimeType(audio.format) });
    const url = URL.createObjectURL(blob);
    const el = new Audio(url);
    el.currentTime = assoc.start_ms / 1000;
    audioElRef.current = el;
    setIsPlaying(true);
    // Restart the (muted) preview clip so picture and sound line up.
    if (previewVideoRef.current) {
      previewVideoRef.current.currentTime = videoOffsetMs / 1000;
      previewVideoRef.current.play().catch(() => undefined);
    }

    const playDur = Math.max(100, assoc.end_ms - assoc.start_ms);
    playbackTimerRef.current = window.setTimeout(() => {
      URL.revokeObjectURL(url);
      stopPlayback();
    }, playDur);

    el.play().catch(() => {
      URL.revokeObjectURL(url);
      stopPlayback();
    });
  }, [isPlaying, stopPlayback, audio, assoc, project.assets, videoOffsetMs]);

  const handleResetAll = () => {
    stopPlayback();
    cancelRecording();
    clearActiveVideoJob();
    setProject((prev) => resetProject(prev));
    setReadyArtifact(null);
    setDownloadMenuOpen(false);
    setMenuOpen(false);
    setUrlInput("");
    setErrorMessage(null);
    setStatusMessage(null);
  };

  const isStatusMode = workspaceMode === "status" && !activeVideoJob;
  const hasActiveMedia = Boolean(activeVideoJob || sticker || (isStatusMode && statusBgAsset));
  const videoJobTrimValid =
    !activeVideoJob ||
    (videoEndMs - videoStartMs >= LIMITS.MIN_TRIM_DURATION_MS &&
      videoEndMs - videoStartMs <= maxDurationMs);
  const videoJobHasEffectiveAudio = Boolean(
    activeVideoJob &&
      ((videoAudioMode === "original" && activeVideoJob.analysis.has_audio) ||
        (videoAudioMode === "replaced" && Boolean(audio)))
  );

  const minRequiredTrimMs =
    sticker && sticker.format === "gif" && sticker.animated && (sticker.duration_ms ?? 0) > 0 && audio
      ? Math.max(LIMITS.MIN_TRIM_DURATION_MS, Math.min(audio.duration_ms, sticker.duration_ms!, effectiveMaxAudioMs))
      : LIMITS.MIN_TRIM_DURATION_MS;
  const silentVideoAllowsExport = Boolean(sticker && isVideoFormat(sticker.format) && sticker.audio_mode === "none");
  const trimValid = activeVideoJob
    ? videoJobTrimValid
    : !isStatusMode && !profileDef.requiresAudio
      ? true
      : silentVideoAllowsExport ||
        (assoc !== undefined &&
          assoc.end_ms - assoc.start_ms >= minRequiredTrimMs &&
          assoc.end_ms - assoc.start_ms <= effectiveMaxAudioMs);
  const canExport = activeVideoJob
    ? videoJobTrimValid && (videoAudioMode !== "replaced" || Boolean(audio)) && !isBusy
    : isStatusMode
      ? Boolean(statusBgAsset) &&
        Boolean(sticker) &&
        (Boolean(audio) || silentVideoAllowsExport) &&
        trimValid &&
        !isBusy
      : Boolean(sticker) &&
        (!profileDef.requiresAudio || Boolean(audio) || silentVideoAllowsExport) &&
        trimValid &&
        !isBusy;

  let exportDisabledReason = copy.exportTooltip;
  if (isStatusMode && !statusBgAsset) exportDisabledReason = copy.exportDisabledMissingStatusPhoto;
  else if (!activeVideoJob && !sticker) exportDisabledReason = copy.exportDisabledMissingSticker;
  else if (!hasActiveMedia) exportDisabledReason = copy.exportDisabledMissingSticker;
  else if (activeVideoJob && videoAudioMode === "replaced" && !audio) {
    exportDisabledReason = copy.exportDisabledMissingAudio;
  } else if (!activeVideoJob && (isStatusMode || profileDef.requiresAudio) && !audio && !silentVideoAllowsExport) {
    exportDisabledReason = copy.exportDisabledMissingAudio;
  } else if (!trimValid) {
    exportDisabledReason = copy.exportDisabledTrim.replace("10.0", (effectiveMaxAudioMs / 1000).toFixed(1));
  }

  const copyArtifactNow = async (artifact: ExportArtifact) => {
    if (shell.shareArtifact) {
      const outcome = await shell.shareArtifact(artifact);
      setStatusMessage(outcome === "needs-tap" ? copy.shareReadyToast : null);
      return;
    }
    if (shell.copyArtifactToClipboard) {
      await shell.copyArtifactToClipboard(artifact);
      setStatusMessage(copy.copiedReadyToast);
      return;
    }
    if (typeof navigator !== "undefined" && navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
      try {
        const blob = new Blob([artifact.bytes.slice().buffer], { type: artifact.mimeType });
        await navigator.clipboard.write([new ClipboardItem({ [artifact.mimeType]: blob })]);
      } catch {
        // Fallback if browser restricts video MIME in ClipboardItem
      }
    }
    setStatusMessage(copy.copiedReadyToast);
  };

  const buildVideoJobAudioArgs = () => {
    const replacementBytes =
      videoAudioMode === "replaced" && audio ? project.assets.get(audio.file) : undefined;
    return {
      audio_mode: videoAudioMode,
      volume: 1.0,
      audio_start_ms: videoAudioMode === "replaced" && assoc ? assoc.start_ms : undefined,
      audio_end_ms: videoAudioMode === "replaced" && assoc ? assoc.end_ms : undefined,
      audio_offset_ms: videoAudioMode === "replaced" ? videoAudioOffsetMs : undefined,
      replacement_audio_bytes: replacementBytes
    };
  };

  const exportActiveVideoJob = async (formatProfile: ExportProfileId): Promise<ExportArtifact> => {
    if (!activeVideoJob || !shell.socialVideo) {
      throw new Error("package-invalid: No active video job");
    }
    const baseName = (activeVideoJob.metadata.title || "stiksound-video")
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || "stiksound-video";
    const audioArgs = buildVideoJobAudioArgs();

    if (formatProfile === "animated-webp") {
      const committed = await shell.socialVideo.commitSticker({
        job_id: activeVideoJob.job_id,
        start_ms: videoStartMs,
        end_ms: videoEndMs,
        crop_x: videoCropX,
        crop_y: videoCropY,
        crop_zoom: videoCropZoom,
        ...audioArgs,
        cleanup_after: false
      });
      return {
        profile: "animated-webp",
        fileName: `${baseName}.webp`,
        mimeType: "image/webp",
        bytes: committed.webp_bytes
      };
    }

    if (formatProfile === "sound-bundle") {
      const committed = await shell.socialVideo.commitSticker({
        job_id: activeVideoJob.job_id,
        start_ms: videoStartMs,
        end_ms: videoEndMs,
        crop_x: videoCropX,
        crop_y: videoCropY,
        crop_zoom: videoCropZoom,
        ...audioArgs,
        cleanup_after: false
      });
      if (!committed.audio_wav_bytes) {
        throw new Error("audio-missing: Add or restore audio to export a Sound Bundle");
      }
      const tempProj = await controller.importCommittedAnimatedSticker(
        createProject(),
        committed.webp_bytes,
        {
          sourceName: `${baseName}.webp`,
          durationMs: committed.duration_ms,
          audioMode: committed.audio_mode,
          hasOriginalAudio: activeVideoJob.analysis.has_audio,
          audioBytes: committed.audio_wav_bytes,
          audioName: `${baseName}.wav`,
          audioSource:
            committed.audio_mode === "original"
              ? { type: "video-track" }
              : audio?.source ?? { type: "local" },
          audioOffsetMs: videoAudioOffsetMs,
          maxAudioMsOverride: maxDurationMs,
          socialSource: {
            platform: activeVideoJob.metadata.platform,
            canonical_url: activeVideoJob.metadata.resolved_url ?? undefined,
            video_id: activeVideoJob.metadata.video_id ?? undefined,
            author: activeVideoJob.metadata.author ?? undefined,
            title: activeVideoJob.metadata.title ?? undefined
          }
        }
      );
      return controller.exportProject(tempProj, "sound-bundle", maxDurationMs);
    }

    const videoProfile: "video-mp4" | "video-webm-alpha" =
      formatProfile === "video-webm-alpha" ? "video-webm-alpha" : "video-mp4";
    const bytes = await shell.socialVideo.exportVideo({
      job_id: activeVideoJob.job_id,
      profile: videoProfile,
      start_ms: videoStartMs,
      end_ms: videoEndMs,
      crop_x: videoCropX,
      crop_y: videoCropY,
      crop_zoom: videoCropZoom,
      matte_color_hex: currentMatte,
      ...audioArgs,
      cleanup_after: false
    });
    return {
      profile: videoProfile,
      fileName: videoProfile === "video-webm-alpha" ? `${baseName}.webm` : `${baseName}.mp4`,
      mimeType: videoProfile === "video-webm-alpha" ? "video/webm" : "video/mp4",
      bytes
    };
  };

  // Arrow (➔): encodes the current video and copies it. Pasting it in a chat sends a video, not a sticker.
  const handlePreviewAndCopyArrow = async () => {
    if (!canExport) return;
    stopPlayback();
    setDownloadMenuOpen(false);
    setMenuOpen(false);
    setIsBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const compatibleProfile: ExportProfileId = isStatusMode
        ? "whatsapp-status-mp4"
        : activeProfile === "video-webm-alpha" && allowTransparent
          ? "video-webm-alpha"
          : "video-mp4";
      const artifact =
        readyArtifact ??
        (activeVideoJob
          ? await exportActiveVideoJob(compatibleProfile)
          : await controller.exportProject(project, compatibleProfile, maxDurationMs));
      setReadyArtifact(artifact);
      await copyArtifactNow(artifact);
    } catch (err) {
      handleError(err);
    } finally {
      setIsBusy(false);
    }
  };

  // Download format selection (⬇): exports the chosen format & saves to disk
  const handleDownloadWithFormat = async (formatProfile: ExportProfileId) => {
    if (!hasActiveMedia || isBusy) return;
    if (!activeVideoJob) {
      if (!sticker) return;
      if (formatProfile === "whatsapp-status-mp4" && !statusBgAsset) return;
      const def = EXPORT_PROFILES[formatProfile];
      const allowSilent =
        silentVideoAllowsExport &&
        (formatProfile === "video-mp4" ||
          formatProfile === "video-webm-alpha" ||
          formatProfile === "whatsapp-status-mp4");
      if (def.requiresAudio && !allowSilent && (!audio || !trimValid)) return;
    }

    stopPlayback();
    setDownloadMenuOpen(false);
    setMenuOpen(false);
    setIsBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const artifact = activeVideoJob
        ? await exportActiveVideoJob(formatProfile)
        : await controller.exportProject(project, formatProfile, maxDurationMs);
      await shell.saveArtifact(artifact);
      setStatusMessage(
        artifact.profile === "animated-webp"
          ? copy.exportSuccessAnimatedWebp
          : artifact.profile === "sound-bundle"
            ? copy.exportSuccessBundle
            : artifact.profile === "standard-webp"
              ? copy.exportSuccessWebp
              : artifact.profile === "whatsapp-status-mp4"
                ? copy.exportSuccessStatus
                : copy.exportSuccessVideo
      );
    } catch (err) {
      handleError(err);
    } finally {
      setIsBusy(false);
    }
  };

  const handleRangeChange = (startMs: number, endMs: number) => {
    setReadyArtifact(null);
    try {
      setProject((prev) =>
        controller.updateAudioEdit(prev, { start_ms: startMs, end_ms: endMs }, effectiveMaxAudioMs)
      );
      setErrorMessage(null);
    } catch (err) {
      handleError(err);
    }
  };

  const handleMaxDurationChange = (nextMax: 5000 | 10000) => {
    if (nextMax === maxDurationMs) return;
    stopPlayback();
    setReadyArtifact(null);
    setMaxDurationMs(nextMax);
    setErrorMessage(null);
    if (audio && assoc) {
      const selected = assoc.end_ms - assoc.start_ms;
      if (nextMax < selected) {
        const nextEnd = Math.min(audio.duration_ms, assoc.start_ms + nextMax);
        setProject((prev) =>
          controller.updateAudioEdit(prev, { start_ms: assoc.start_ms, end_ms: nextEnd }, nextMax)
        );
      } else if (nextMax === 10_000 && selected === 5_000 && audio.duration_ms > 5_000) {
        const targetWindow = Math.min(nextMax, audio.duration_ms);
        const nextStart = Math.max(0, Math.min(assoc.start_ms, audio.duration_ms - targetWindow));
        setProject((prev) =>
          controller.updateAudioEdit(
            prev,
            { start_ms: nextStart, end_ms: nextStart + targetWindow },
            nextMax
          )
        );
      }
    }
  };

  const switchWorkspaceMode = useCallback(
    (nextMode: "sticker" | "status") => {
      if (nextMode === workspaceMode) return;
      stopPlayback();
      setReadyArtifact(null);
      setDownloadMenuOpen(false);
      setMenuOpen(false);
      setErrorMessage(null);
      setStatusMessage(null);
      setWorkspaceMode(nextMode);
      if (nextMode === "status") {
        handleMaxDurationChange(5_000);
      }
    },
    [workspaceMode, stopPlayback, handleMaxDurationChange]
  );

  const applyOpenedProject = useCallback(
    (opened: ProjectWorkspaceState) => {
      setReadyArtifact(null);
      const openedAssoc = opened.manifest.associations[0];
      if (opened.manifest.status) {
        setWorkspaceMode("status");
        setMaxDurationMs(
          openedAssoc && openedAssoc.end_ms - openedAssoc.start_ms > 5_000 ? 10_000 : 5_000
        );
      } else {
        setWorkspaceMode("sticker");
        if (openedAssoc && openedAssoc.end_ms - openedAssoc.start_ms > 5_000) {
          setMaxDurationMs(10_000);
        }
      }
      setProject(opened);
      void rememberAsset(opened, "sticker");
      void rememberAsset(opened, "audio");
    },
    [rememberAsset]
  );

  const selectTransparentMode = () => {
    setReadyArtifact(null);
    setProject((prev) => controller.setExportProfile(prev, "video-webm-alpha"));
  };

  const selectSolidMatte = (hex: string) => {
    setReadyArtifact(null);
    setProject((prev) => {
      const withProfile = controller.setExportProfile(prev, "video-mp4");
      return controller.updateStickerEdit(withProfile, { matte_color: hex });
    });
  };

  // Zero-click hover cropping when image is not already 1:1.
  // Pointer events cover the mouse (hover) and touch (finger drag, see .crop-enabled CSS).
  const canCrop = Boolean(sticker) && sticker!.width !== sticker!.height;
  const handleStagePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!sticker || sticker.width === sticker.height) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setReadyArtifact(null);
    setProject((prev) =>
      controller.updateStickerEdit(prev, {
        crop_x: Number(nx.toFixed(3)),
        crop_y: Number(ny.toFixed(3))
      })
    );
  };

  const isTransparentSelected = allowTransparent && activeProfile === "video-webm-alpha";
  const currentMatte = sticker?.edit.matte_color ?? LIMITS.DEFAULT_MATTE_COLOR;
  const cropX = sticker?.edit.crop_x ?? 0.5;
  const cropY = sticker?.edit.crop_y ?? 0.5;
  const squareMeta = sticker ? computeSquareCrop(sticker.width, sticker.height, cropX, cropY) : null;
  const stageBgStyle =
    sticker && !isTransparentSelected && (activeProfile === "video-mp4" || !sticker.has_alpha)
      ? { backgroundImage: "none", backgroundColor: currentMatte }
      : undefined;

  const displayVersion = appVersion.startsWith("v") ? appVersion : `v${appVersion}`;

  return (
    <div
      className="stik-shell"
      data-testid="stiksound-minimal-app"
      dir={locale === "ar" ? "rtl" : "ltr"}
    >
      {availableUpdate && (
        <div
          className="stik-update-banner"
          data-testid="update-banner"
          role="status"
          aria-live="polite"
        >
          <span className="stik-update-banner-text">
            {copy.updateAvailableBanner.replace(
              "{version}",
              availableUpdate.version.startsWith("v")
                ? availableUpdate.version
                : `v${availableUpdate.version}`
            )}
          </span>
          <a
            className="stik-update-banner-link"
            data-testid="update-banner-link"
            href={availableUpdate.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {copy.updateDownloadLink} ↗
          </a>
        </div>
      )}

      <div className="stik-header-wrap">
        <header className="stik-top-corners">
          <div className="stik-left-actions">
            <button
              type="button"
              data-testid="reset-all-btn"
              className="stik-corner-btn stik-reset-btn"
              title={copy.resetTooltip}
              aria-label={copy.resetTooltip}
              onClick={handleResetAll}
            >
              ✕
            </button>

            {shell.socialVideo && (
              <button
                type="button"
                data-testid="open-social-video-btn"
                className="stik-sidepanel-btn stik-social-url-trigger"
                title={copy.socialModalTitle}
                aria-label={copy.socialModalTitle}
                disabled={isBusy}
                onClick={() => {
                  setMenuOpen(false);
                  setDownloadMenuOpen(false);
                  setSocialInitialUrl("");
                  setSocialModalOpen(true);
                }}
              >
                <svg
                  viewBox="0 0 20 20"
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M10 3v9" />
                  <path d="M6.5 8.5L10 12l3.5-3.5" />
                  <path d="M4 14v2a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2" />
                </svg>
                <span>URL</span>
              </button>
            )}

            {shell.camera && (
              <button
                type="button"
                data-testid="open-camera-btn"
                className="stik-corner-btn stik-camera-trigger"
                title={copy.cameraModalTitle}
                aria-label={copy.cameraModalTitle}
                disabled={isBusy}
                onClick={() => {
                  setMenuOpen(false);
                  setDownloadMenuOpen(false);
                  stopPlayback();
                  cancelRecording();
                  setCameraModalOpen(true);
                }}
              >
                <span aria-hidden="true">📷</span>
              </button>
            )}

            {shell.openInTab && (
              <button
                type="button"
                data-testid="open-in-tab-btn"
                className="stik-corner-btn stik-view-btn"
                title={copy.openInTabTooltip}
                aria-label={copy.openInTabTooltip}
                onClick={() => void shell.openInTab?.()}
              >
                <svg
                  viewBox="0 0 20 20"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M11 3h6v6" />
                  <path d="M17 3l-7 7" />
                  <path d="M15 11v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4" />
                </svg>
              </button>
            )}

            {shell.openSidePanel && (
              <button
                type="button"
                data-testid="open-sidepanel-btn"
                className="stik-sidepanel-btn"
                title={copy.openSidePanelTooltip}
                aria-label={copy.openSidePanelTooltip}
                onClick={() => void shell.openSidePanel?.()}
              >
                <svg
                  viewBox="0 0 20 20"
                  width="15"
                  height="15"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
                  <line x1="12.5" y1="3.5" x2="12.5" y2="16.5" />
                </svg>
                <span>{copy.openSidePanelBtn}</span>
              </button>
            )}
          </div>

          <div className="stik-right-actions">
            {!libraryOpen && !activeVideoJob && (
              <div className="stik-mode-switch" data-testid="workspace-mode-switch" role="group">
                <button
                  type="button"
                  data-testid="mode-sticker-btn"
                  aria-pressed={workspaceMode === "sticker"}
                  className={`stik-mode-btn${workspaceMode === "sticker" ? " active" : ""}`}
                  onClick={() => switchWorkspaceMode("sticker")}
                >
                  {copy.modeStickerBtn}
                </button>
                <button
                  type="button"
                  data-testid="mode-status-btn"
                  aria-pressed={workspaceMode === "status"}
                  className={`stik-mode-btn${workspaceMode === "status" ? " active" : ""}`}
                  onClick={() => switchWorkspaceMode("status")}
                >
                  {copy.modeStatusBtn}
                </button>
              </div>
            )}
            {shell.library && (
              <button
                type="button"
                data-testid="open-library-btn"
                className={`stik-corner-btn stik-library-btn${libraryOpen ? " active" : ""}`}
                title={copy.libraryBtn}
                aria-label={copy.libraryBtn}
                aria-pressed={libraryOpen}
                onClick={() => void openLibrary()}
              >
                <span aria-hidden="true">💾</span>
              </button>
            )}
            <button
              type="button"
              data-testid="overflow-menu-btn"
              className="stik-corner-btn stik-menu-btn"
              aria-label="Menu"
              onClick={() => {
                setDownloadMenuOpen(false);
                setMenuOpen((o) => !o);
              }}
            >
              ⋯
            </button>

            <button
              type="button"
              data-testid="download-btn"
              className={`stik-corner-btn stik-download-btn ${hasActiveMedia && !isBusy ? "ready" : "disabled"}`}
              disabled={!hasActiveMedia || isBusy}
              title={hasActiveMedia ? copy.downloadTooltip : exportDisabledReason}
              aria-label={copy.downloadTooltip}
              onClick={() => {
                setMenuOpen(false);
                setDownloadMenuOpen((o) => !o);
              }}
            >
              ⬇
            </button>

            <button
              type="button"
              data-testid="export-ok-btn"
              className={`stik-corner-btn stik-ok-btn ${canExport ? "ready" : "disabled"}`}
              disabled={!canExport}
              title={exportDisabledReason}
              aria-label={exportDisabledReason}
              onClick={handlePreviewAndCopyArrow}
            >
              {isBusy ? "…" : "➔"}
            </button>
          </div>
        </header>

        {downloadMenuOpen && hasActiveMedia && (
          <div className="stik-popover" data-testid="download-format-picker">
            <div className="stik-popover-label">{copy.downloadChooseFormat}</div>
            <div className="stik-popover-actions">
              {!activeVideoJob && (
                <button
                  type="button"
                  data-testid="download-fmt-whatsapp-status-mp4"
                  disabled={!statusBgAsset || !sticker || (!audio && !silentVideoAllowsExport) || !trimValid}
                  onClick={() => handleDownloadWithFormat("whatsapp-status-mp4")}
                >
                  {copy.downloadFmtStatusMp4}
                </button>
              )}
              {(activeVideoJob || (sticker?.animated && Boolean(engine.encodeAnimatedWebp))) && (
                <button
                  type="button"
                  data-testid="download-fmt-animated-webp"
                  disabled={activeVideoJob ? !videoJobTrimValid : false}
                  onClick={() => handleDownloadWithFormat("animated-webp")}
                >
                  {copy.downloadFmtAnimatedWebp}
                </button>
              )}
              <button
                type="button"
                data-testid="download-fmt-video-mp4"
                disabled={
                  activeVideoJob
                    ? !videoJobTrimValid || (videoAudioMode === "replaced" && !audio)
                    : !sticker || (!audio && !silentVideoAllowsExport) || !trimValid
                }
                onClick={() => handleDownloadWithFormat("video-mp4")}
              >
                {copy.downloadFmtMp4}
              </button>
              {allowTransparent && (
                <button
                  type="button"
                  data-testid="download-fmt-video-webm-alpha"
                  disabled={
                    activeVideoJob
                      ? !videoJobTrimValid || (videoAudioMode === "replaced" && !audio)
                      : !sticker || (!audio && !silentVideoAllowsExport) || !trimValid
                  }
                  onClick={() => handleDownloadWithFormat("video-webm-alpha")}
                >
                  {copy.downloadFmtWebm}
                </button>
              )}
              <button
                type="button"
                data-testid="download-fmt-sound-bundle"
                disabled={
                  activeVideoJob
                    ? !videoJobHasEffectiveAudio || !videoJobTrimValid
                    : !sticker || !audio || !trimValid
                }
                title={
                  (activeVideoJob && !videoJobHasEffectiveAudio) || (!activeVideoJob && !audio)
                    ? copy.bundleDisabledNoAudio
                    : undefined
                }
                onClick={() => handleDownloadWithFormat("sound-bundle")}
              >
                {copy.downloadFmtBundle}
              </button>
              {!activeVideoJob && (
                <button
                  type="button"
                  data-testid="download-fmt-standard-webp"
                  disabled={!sticker}
                  onClick={() => handleDownloadWithFormat("standard-webp")}
                >
                  {copy.downloadFmtWebp}
                </button>
              )}
            </div>
            <p className="stik-popover-note" data-testid="download-whatsapp-note">
              {copy.downloadWhatsappNote}
            </p>
          </div>
        )}

        {menuOpen && (
          <div className="stik-popover" data-testid="overflow-menu">
            <div className="stik-popover-actions">
              <button
                type="button"
                onClick={async () => {
                  setMenuOpen(false);
                  if (shell.openProjectZip) {
                    const zipBytes = await shell.openProjectZip();
                    if (zipBytes) {
                      const opened = await controller.openProject(zipBytes);
                      applyOpenedProject(opened);
                    }
                  } else {
                    projectZipInputRef.current?.click();
                  }
                }}
              >
                {copy.menuOpenProject}
              </button>
              <button
                type="button"
                onClick={async () => {
                  setMenuOpen(false);
                  try {
                    const zipBytes = await controller.saveProject(project);
                    if (shell.saveProjectZip) {
                      await shell.saveProjectZip(zipBytes, `${project.manifest.project.name}.stiksound.zip`);
                    }
                  } catch (err) {
                    handleError(err);
                  }
                }}
              >
                {copy.menuSaveProject}
              </button>
              <label className="stik-popover-row">
                <span>{copy.menuLanguage}</span>
                <select
                  data-testid="language-select"
                  aria-label={copy.menuLanguage}
                  value={locale}
                  onChange={(e) => setLocale(e.target.value as LocaleCode)}
                >
                  {SUPPORTED_LOCALES.map((code) => (
                    <option key={code} value={code}>
                      {LOCALE_NATIVE_NAMES[code]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setAboutOpen(true);
                }}
              >
                {copy.menuAbout}
              </button>
            </div>
          </div>
        )}
      </div>

      <input
        ref={stickerFileInputRef}
        type="file"
        accept={allowVideoStickers ? `${IMAGE_ACCEPT},${VIDEO_ACCEPT}` : IMAGE_ACCEPT}
        style={{ display: "none" }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) await importStickerBytes(new Uint8Array(await f.arrayBuffer()), f.name, f);
          e.target.value = "";
        }}
      />
      <input
        ref={statusBgInputRef}
        type="file"
        data-testid="status-bg-file-input"
        accept={IMAGE_ACCEPT}
        style={{ display: "none" }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) await importStatusBackgroundPhotoBytes(new Uint8Array(await f.arrayBuffer()), f.name);
          e.target.value = "";
        }}
      />
      <input
        ref={projectZipInputRef}
        type="file"
        accept=".zip,.stiksound.zip"
        style={{ display: "none" }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) {
            try {
              const opened = await controller.openProject(new Uint8Array(await f.arrayBuffer()));
              applyOpenedProject(opened);
            } catch (err) {
              handleError(err);
            }
          }
          e.target.value = "";
        }}
      />

      {libraryOpen && shell.library ? (
        <LibraryView
          store={shell.library}
          allowVideo={allowVideoStickers}
          busy={isBusy}
          onBack={() => setLibraryOpen(false)}
          onUse={(entry) => void useLibraryEntry(entry)}
          labels={{
            back: copy.libraryBack,
            tabMedia: copy.libraryTabMedia,
            tabAudio: copy.libraryTabAudio,
            filterGif: copy.libraryFilterGif,
            filterVideo: copy.libraryFilterVideo,
            filterImage: copy.libraryFilterImage,
            empty: copy.libraryEmpty,
            loading: copy.libraryLoading,
            loadError: copy.libraryLoadError,
            retry: copy.libraryRetry,
            delete: copy.libraryDelete,
            deleteConfirm: copy.libraryDeleteConfirm,
            deleteCancel: copy.libraryDeleteCancel,
            missingFile: copy.libraryMissingFile,
            loadMore: copy.libraryLoadMore,
            playPreview: copy.playPreview,
            stopPreview: copy.stopPreview,
            favorites: copy.libraryFavorites,
            recent: copy.libraryRecent,
            searchPlaceholder: copy.librarySearchPlaceholder,
            collectionsAll: copy.libraryCollectionsAll,
            collectionNew: copy.libraryCollectionNew,
            collectionNamePlaceholder: copy.libraryCollectionNamePlaceholder,
            collectionRename: copy.libraryCollectionRename,
            collectionDeleteConfirm: copy.libraryCollectionDeleteConfirm,
            collectionEmpty: copy.libraryCollectionEmpty,
            collectionsBtn: copy.libraryCollectionsBtn,
            rename: copy.libraryRename,
            save: copy.librarySave,
            invalidEntry: copy.libraryInvalidEntry,
            autoSave: copy.libraryAutoSave,
            openFolder: copy.libraryOpenFolder,
            animatedBadge: copy.libraryAnimatedBadge
          }}
        />
      ) : (
      <>
      {readyArtifact ? (
        <main className="stik-preview-ready-card" data-testid="video-preview-ready">
          {readyVideoUrl ? (
            <video
              src={readyVideoUrl}
              controls
              autoPlay
              loop
              playsInline
              className={`stik-ready-video${
                readyArtifact.profile === "whatsapp-status-mp4" ? " stik-ready-video-status" : ""
              }`}
            />
          ) : (
            <div className="stik-sticker-fallback">{readyArtifact.fileName}</div>
          )}
          <div className="stik-ready-actions">
            <button
              type="button"
              data-testid="copy-again-btn"
              className="stik-pill-btn stik-pill-accent"
              onClick={() => copyArtifactNow(readyArtifact)}
            >
              {copy.copyAgainBtn}
            </button>
            <button
              type="button"
              data-testid="preview-download-btn"
              className="stik-pill-btn"
              onClick={() => setDownloadMenuOpen((o) => !o)}
            >
              ⬇ {copy.downloadBtnLabel}
            </button>
            <button
              type="button"
              data-testid="back-to-edit-btn"
              className="stik-pill-btn"
              onClick={() => setReadyArtifact(null)}
            >
              {copy.backToEditBtn}
            </button>
          </div>
        </main>
      ) : activeVideoJob ? (
        <main className="stik-video-editor-main" data-testid="social-video-editor">
          <SquareCropStage
            previewUrl={activeVideoJob.preview_url}
            videoRef={socialVideoRef}
            displayWidth={activeVideoJob.analysis.display_width}
            displayHeight={activeVideoJob.analysis.display_height}
            cropX={videoCropX}
            cropY={videoCropY}
            cropZoom={videoCropZoom}
            hasAudio={videoJobHasEffectiveAudio}
            isMuted={videoAudioMode !== "original" || !activeVideoJob.analysis.has_audio}
            labels={{
              zoomLabel: copy.cropZoomLabel,
              centerBtn: copy.cropCenterBtn,
              resetBtn: copy.cropResetBtn
            }}
            onChangeCrop={({ cropX: nx, cropY: ny, cropZoom: nz }) => {
              setReadyArtifact(null);
              setVideoCropX(nx);
              setVideoCropY(ny);
              setVideoCropZoom(nz);
            }}
            onTogglePlay={toggleVideoJobPlay}
          />
          <VideoTrimTimeline
            durationMs={activeVideoJob.analysis.duration_ms}
            startMs={videoStartMs}
            endMs={videoEndMs}
            maxWindowMs={maxDurationMs}
            effectiveFps={activeVideoJob.analysis.effective_fps}
            isPlaying={videoIsPlaying}
            isBusy={isBusy}
            waveformMaxs={activeVideoJob.waveform_maxs}
            labels={{
              play: copy.playPreview,
              stop: copy.stopPreview,
              startLabel: copy.videoStartLabel,
              endLabel: copy.videoEndLabel,
              stepBack: copy.videoStepBack,
              stepForward: copy.videoStepForward,
              maxDurationAria: copy.maxDurationAria
            }}
            onChangeRange={(s, e) => {
              setReadyArtifact(null);
              setVideoStartMs(s);
              setVideoEndMs(e);
            }}
            onChangeMaxWindowMs={(nextMax) => {
              setReadyArtifact(null);
              setMaxDurationMs(nextMax);
              if (videoEndMs - videoStartMs > nextMax) {
                setVideoEndMs(Math.min(activeVideoJob.analysis.duration_ms, videoStartMs + nextMax));
              }
            }}
            onTogglePlay={toggleVideoJobPlay}
            onStepFrame={handleVideoStepFrame}
          />
          <AudioModeSelector
            mode={videoAudioMode}
            hasOriginalAudio={activeVideoJob.analysis.has_audio}
            audioOffsetMs={videoAudioOffsetMs}
            maxOffsetMs={Math.max(0, videoEndMs - videoStartMs - LIMITS.MIN_TRIM_DURATION_MS)}
            disabled={isBusy}
            labels={{
              original: copy.audioModeOriginal,
              replace: copy.audioModeReplace,
              none: copy.audioModeNone,
              noOriginalAudioBadge: copy.socialNoAudioBadge,
              offsetLabel: copy.audioOffsetLabel
            }}
            onChangeMode={(nextMode) => {
              stopPlayback();
              setReadyArtifact(null);
              setVideoAudioMode(nextMode);
            }}
            onChangeOffsetMs={(offset) => {
              setReadyArtifact(null);
              setVideoAudioOffsetMs(offset);
            }}
          />
          <p className="stik-ephemeral-note" data-testid="video-ephemeral-note">
            {copy.socialEphemeralNotice}
          </p>
        </main>
      ) : workspaceMode === "status" ? (
        <StatusComposerStage
          bgPreviewUrl={statusBgPreviewUrl}
          bgSourceName={statusBgAsset?.source_name ?? null}
          stickerPreviewUrl={stickerPreviewUrl}
          stickerSourceName={sticker?.source_name ?? null}
          stickerFormat={sticker?.format ?? null}
          cropX={cropX}
          cropY={cropY}
          hasAudio={Boolean(audio)}
          placement={statusComp?.placement ?? DEFAULT_STATUS_PLACEMENT}
          canvasWidth={statusComp?.width ?? LIMITS.STATUS_WIDTH_PX}
          canvasHeight={statusComp?.height ?? LIMITS.STATUS_HEIGHT_PX}
          durationSec={Math.round((statusComp?.duration_ms ?? maxDurationMs) / 1000)}
          isBusy={isBusy}
          labels={{
            dropPhotoTitle: copy.statusDropPhotoTitle,
            dropPhotoHint: copy.statusDropPhotoHint,
            pickPhotoBtn: copy.statusPickPhotoBtn,
            pickStickerBtn: copy.statusPickStickerBtn,
            addStickerPrompt: copy.statusAddStickerPrompt,
            scaleLabel: copy.statusScaleLabel,
            resetBtn: copy.cropResetBtn,
            dragHint: copy.statusDragHint,
            safeZoneTop: copy.statusSafeZoneTop,
            safeZoneBottom: copy.statusSafeZoneBottom
          }}
          onPickPhoto={() => statusBgInputRef.current?.click()}
          onDropPhoto={async (file) => {
            if (file.type.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|aac)$/i.test(file.name)) {
              await importAudioBytes(new Uint8Array(await file.arrayBuffer()), file.name);
            } else {
              await importStatusBackgroundPhotoBytes(new Uint8Array(await file.arrayBuffer()), file.name);
            }
          }}
          onPickSticker={() => stickerFileInputRef.current?.click()}
          onChangePlacement={updateStatusPlacement}
          onResetPlacement={() => updateStatusPlacement({ ...DEFAULT_STATUS_PLACEMENT })}
          onTogglePlay={togglePlay}
        />
      ) : (
        <main
          data-testid="sticker-zone"
          className={`stik-sticker-stage ${sticker ? "has-sticker" : "empty"}${canCrop ? " crop-enabled" : ""}`}
          style={stageBgStyle}
          onPointerMove={handleStagePointerMove}
          onDragOver={(e) => e.preventDefault()}
          onDrop={async (e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (!f) return;
            if (f.type.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|aac)$/i.test(f.name)) {
              await importAudioBytes(new Uint8Array(await f.arrayBuffer()), f.name);
            } else {
              await importStickerBytes(new Uint8Array(await f.arrayBuffer()), f.name, f);
            }
          }}
          onClick={() => {
            if (!sticker) stickerFileInputRef.current?.click();
            else if (audio) togglePlay();
          }}
        >
          {!sticker ? (
            <div className="stik-empty-sticker">
              <div className="stik-plus-icon">+</div>
              <p className="stik-empty-title">{copy.stickerDropTitle}</p>
              <p className="stik-empty-hint">{copy.stickerDropHint}</p>
            </div>
          ) : (
            <div className="stik-preview-box">
              {stickerPreviewUrl && stickerIsVideo ? (
                <video
                  ref={(el) => {
                    previewVideoRef.current = el;
                    // React does not write the muted attribute; iOS needs it to autoplay inline.
                    if (el) {
                      el.muted = true;
                      el.defaultMuted = true;
                      el.setAttribute("muted", "");
                    }
                  }}
                  data-testid="sticker-preview-video"
                  src={stickerPreviewUrl}
                  className="stik-sticker-img"
                  muted
                  autoPlay
                  loop
                  playsInline
                  aria-label={sticker.source_name}
                  style={{
                    objectFit: "cover",
                    objectPosition: `${Math.round(cropX * 100)}% ${Math.round(cropY * 100)}%`
                  }}
                />
              ) : stickerPreviewUrl ? (
                <img
                  src={stickerPreviewUrl}
                  alt={sticker.source_name}
                  className="stik-sticker-img"
                  style={{
                    objectFit: "cover",
                    objectPosition: `${Math.round(cropX * 100)}% ${Math.round(cropY * 100)}%`
                  }}
                />
              ) : (
                <div data-testid="sticker-loaded-badge" className="stik-sticker-fallback">
                  {sticker.source_name}
                </div>
              )}
              {squareMeta && (
                <span data-testid="resolution-pill" className="stik-res-badge">
                  1:1 · {squareMeta.outputSize}×{squareMeta.outputSize}
                  {sticker.width !== sticker.height ? ` · ${copy.hoverCropHint}` : ""}
                </span>
              )}
              {audio && (
                <span className="stik-speaker-badge" aria-label="Audio attached">
                  🔊
                </span>
              )}
            </div>
          )}
        </main>
      )}

      {!readyArtifact && !isStatusMode && sticker && sticker.has_alpha && (
        <div className="stik-transparency-bar" data-testid="transparency-picker">
          <span className="stik-trans-label">{copy.transparencyLabel}</span>
          {allowTransparent && (
            <button
              type="button"
              data-testid="matte-transparent-btn"
              className={`stik-trans-chip ${isTransparentSelected ? "active" : ""}`}
              onClick={selectTransparentMode}
            >
              {copy.modeTransparent}
            </button>
          )}
          <button
            type="button"
            data-testid="matte-white-btn"
            className={`stik-trans-chip ${!isTransparentSelected && currentMatte === "#FFFFFF" ? "active" : ""}`}
            onClick={() => selectSolidMatte("#FFFFFF")}
          >
            {copy.modeWhite}
          </button>
          <button
            type="button"
            data-testid="matte-black-btn"
            className={`stik-trans-chip ${!isTransparentSelected && currentMatte === "#000000" ? "active" : ""}`}
            onClick={() => selectSolidMatte("#000000")}
          >
            {copy.modeBlack}
          </button>
          <label className="stik-color-chip" title={copy.modeCustom}>
            <input
              type="color"
              data-testid="matte-custom-input"
              value={currentMatte}
              onChange={(e) => selectSolidMatte(e.target.value.toUpperCase())}
            />
          </label>
        </div>
      )}
      </>
      )}

      {(errorMessage || statusMessage) && (
        <div
          data-testid={errorMessage ? "error-banner" : "status-banner"}
          className={`stik-toast ${errorMessage ? "error" : "success"}`}
        >
          {errorMessage ?? statusMessage}
        </div>
      )}

      {!libraryOpen && (!activeVideoJob || videoAudioMode === "replaced") && (
        <TimelineTrimBar
          hasAudio={Boolean(audio)}
          durationMs={audio?.duration_ms ?? 0}
          startMs={assoc?.start_ms ?? 0}
          endMs={assoc?.end_ms ?? 0}
          maxWindowMs={effectiveMaxAudioMs}
          peaks={project.waveformPeaks}
          isPlaying={isPlaying}
          isBusy={isBusy}
          showUrlInput={allowMyInstantsUrl}
          urlInput={urlInput}
          onUrlInputChange={setUrlInput}
          onSubmitUrl={importMyInstantsUrl}
          onSelectAudioFile={async (f) => importAudioBytes(new Uint8Array(await f.arrayBuffer()), f.name)}
          onChangeRange={handleRangeChange}
          onChangeMaxWindowMs={handleMaxDurationChange}
          onTogglePlay={togglePlay}
          recording={
            shell.startAudioRecording
              ? {
                  active: recordingMs !== null,
                  starting: recordingStarting,
                  elapsedMs: recordingMs ?? 0,
                  maxMs: LIMITS.MAX_RECORDING_MS
                }
              : undefined
          }
          onStartRecording={shell.startAudioRecording ? () => void startRecording() : undefined}
          onStopRecording={shell.startAudioRecording ? () => void stopRecording() : undefined}
          labels={{
            placeholder: copy.audioInputPlaceholder,
            pickBtn: copy.audioPickBtn,
            play: copy.playPreview,
            stop: copy.stopPreview,
            maxDurationAria: copy.maxDurationAria,
            recordBtn: copy.recordBtn,
            stopRecordBtn: copy.stopRecordBtn
          }}
        />
      )}

      {libraryConsentOpen && shell.library && (
        <LibraryConsentDialog
          locationLabel={libraryLocation}
          busy={libraryConsentBusy}
          labels={{
            title: copy.libraryConsentTitle,
            bodyBrowser: copy.libraryConsentBodyBrowser,
            bodyDesktop: copy.libraryConsentBodyDesktop,
            accept: copy.libraryConsentAccept,
            decline: copy.libraryConsentDecline
          }}
          onAccept={() => void acceptLibrary()}
          onDecline={() => void declineLibrary()}
          onDismiss={() => setLibraryConsentOpen(false)}
        />
      )}

      {shell.camera && (
        <CameraCaptureModal
          open={cameraModalOpen}
          locale={locale}
          maxDurationMs={maxDurationMs}
          bridge={shell.camera}
          labels={{
            title: copy.cameraModalTitle,
            recordBtn: copy.cameraRecordBtn,
            stopBtn: copy.cameraStopBtn,
            photoBtn: copy.cameraPhotoBtn,
            flipBtn: copy.cameraFlipBtn,
            micOn: copy.cameraMicOn,
            micOff: copy.cameraMicOff,
            nativeFallbackBtn: copy.cameraNativeFallbackBtn,
            closeBtn: copy.close
          }}
          onCaptured={(bytes, name) => {
            setCameraModalOpen(false);
            void importStickerBytes(bytes, name);
          }}
          onClose={() => setCameraModalOpen(false)}
        />
      )}

      {shell.socialVideo && (
        <SocialVideoImportModal
          open={socialModalOpen}
          initialUrl={socialInitialUrl}
          locale={locale}
          bridge={shell.socialVideo}
          labels={{
            title: copy.socialModalTitle,
            urlPlaceholder: copy.socialUrlPlaceholder,
            importBtn: copy.socialImportBtn,
            cancelBtn: copy.socialCancelBtn,
            closeBtn: copy.close,
            localFallbackBtn: copy.socialLocalFallbackBtn,
            localFallbackHint: copy.socialLocalFallbackHint,
            extractorMissing: copy.socialExtractorMissing,
            installExtractorBtn: copy.socialInstallExtractorBtn,
            installingExtractor: copy.socialInstallingExtractor,
            ffmpegSystemMissing: copy.socialFfmpegSystemMissing,
            recheckFfmpegBtn: copy.socialRecheckFfmpegBtn,
            analyzingVideo: copy.socialAnalyzingVideo,
            platformDetected: copy.socialPlatformDetected,
            ephemeralNotice: copy.socialEphemeralNotice
          }}
          onImported={(job) => {
            if (job.media_kind === "image" && job.image_bytes && job.image_bytes.length > 0) {
              setSocialModalOpen(false);
              const bytes =
                job.image_bytes instanceof Uint8Array
                  ? job.image_bytes
                  : new Uint8Array(job.image_bytes);
              const fileName = job.image_file_name?.trim() || "instagram-photo.jpg";
              void importStickerBytes(bytes, fileName).then((ok) => {
                if (ok) {
                  setStatusMessage(copy.socialPhotoImportedToast);
                }
              });
              return;
            }
            handleVideoJobImported(job);
          }}
          onClose={() => setSocialModalOpen(false)}
        />
      )}

      <footer className="stik-copyright-footer" data-testid="copyright-footer">
        <span className="stik-footer-version" data-testid="footer-version">
          {displayVersion}
        </span>
        {" · "}Copyright © 2026{" "}
        <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
          SilverFeit
        </a>
        .
      </footer>

      {aboutOpen && (
        <div className="stik-modal-backdrop" onClick={() => setAboutOpen(false)}>
          <div
            className="stik-modal stik-about-modal"
            data-testid="about-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <svg
              className="stik-about-icon"
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 256 256"
              width="64"
              height="64"
              aria-hidden="true"
            >
              <rect x="12" y="12" width="232" height="232" rx="54" fill="#141820" stroke="#25D366" strokeWidth="6" />
              <rect x="50" y="54" width="128" height="128" rx="30" fill="#1F2633" stroke="#344054" strokeWidth="4" />
              <path d="M178 148 L144 182 L144 148 Z" fill="#25D366" opacity="0.9" />
              <circle cx="96" cy="108" r="10" fill="#F8FAFC" />
              <circle cx="132" cy="108" r="10" fill="#F8FAFC" />
              <path d="M92 136 Q114 156 136 136" fill="none" stroke="#F8FAFC" strokeWidth="8" strokeLinecap="round" />
              <circle cx="184" cy="176" r="44" fill="#25D366" />
              <path
                d="M168 178 L168 156 L198 148 L198 172"
                fill="none"
                stroke="#08180E"
                strokeWidth="7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="163" cy="182" r="8" fill="#08180E" />
              <circle cx="193" cy="174" r="8" fill="#08180E" />
            </svg>

            <h3 className="stik-about-title">StikSound</h3>
            <p className="stik-about-version">Version {appVersion}</p>
            <p className="stik-about-subtitle">{copy.aboutSubtitle}</p>
            <p className="stik-about-rights">{copy.aboutRights}</p>

            <div className="stik-about-meta">
              <p>
                {copy.aboutLicenseLine}{" "}
                <a href={`${REPO_URL}/blob/main/LICENSE-MIT`} target="_blank" rel="noopener noreferrer">
                  MIT
                </a>
                {" · "}
                <a href={`${REPO_URL}/blob/main/LICENSE-APACHE`} target="_blank" rel="noopener noreferrer">
                  Apache-2.0
                </a>
              </p>
              <p>
                Copyright © 2026{" "}
                <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
                  SilverFeit
                </a>
                .
              </p>
              <p className="stik-about-github">
                <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
                  GitHub ↗
                </a>
              </p>
            </div>

            <details className="stik-about-licenses">
              <summary>{copy.aboutThirdPartyTitle}</summary>
              <p>{copy.aboutThirdPartySummary}</p>
            </details>

            <p className="stik-about-footer">
              {copy.aboutLicenseLine} Copyright © 2026 SilverFeit.
            </p>

            <button type="button" className="stik-pill-btn stik-about-close" onClick={() => setAboutOpen(false)}>
              {copy.close}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
