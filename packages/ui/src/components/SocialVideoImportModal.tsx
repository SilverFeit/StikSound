import React, { useEffect, useRef, useState } from "react";
import { formatError, type LocaleCode } from "@stiksound/core";
import {
  detectSocialPlatformHint,
  type ExtractorToolStatus,
  type ImportedVideoJob,
  type SocialVideoBridge,
  type VideoImportProgress
} from "../social-video-types";

export interface SocialVideoImportModalLabels {
  title: string;
  urlPlaceholder: string;
  importBtn: string;
  cancelBtn: string;
  closeBtn: string;
  localFallbackBtn: string;
  localFallbackHint: string;
  extractorMissing: string;
  installExtractorBtn: string;
  installingExtractor: string;
  ffmpegSystemMissing?: string;
  recheckFfmpegBtn?: string;
  analyzingVideo: string;
  platformDetected: string;
  ephemeralNotice?: string;
}

export interface SocialVideoImportModalProps {
  open: boolean;
  initialUrl?: string;
  locale: LocaleCode;
  bridge: SocialVideoBridge;
  labels: SocialVideoImportModalLabels;
  onImported: (job: ImportedVideoJob) => void;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const SocialVideoImportModal: React.FC<SocialVideoImportModalProps> = ({
  open,
  initialUrl = "",
  locale,
  bridge,
  labels,
  onImported,
  onClose
}) => {
  const [url, setUrl] = useState(initialUrl);
  const [extractorStatus, setExtractorStatus] = useState<ExtractorToolStatus | null>(null);
  const [installingExtractor, setInstallingExtractor] = useState(false);
  const [recheckingTools, setRecheckingTools] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<VideoImportProgress | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [highlightFallback, setHighlightFallback] = useState(false);
  const activeJobIdRef = useRef<string | null>(null);
  const localFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setUrl(initialUrl);
    setErrorText(null);
    setProgress(null);
    setHighlightFallback(false);
    let cancelled = false;
    bridge
      .getExtractorStatus()
      .then((status) => {
        if (!cancelled) setExtractorStatus(status);
      })
      .catch(() => {
        if (!cancelled) setExtractorStatus({ available: false, source: "missing" });
      });
    return () => {
      cancelled = true;
    };
  }, [open, initialUrl, bridge]);

  if (!open) return null;

  const platformHint = detectSocialPlatformHint(url);

  const handleInstallExtractor = async () => {
    setInstallingExtractor(true);
    setErrorText(null);
    try {
      const next = await bridge.installExtractor();
      setExtractorStatus(next);
    } catch (err) {
      const localized = formatError(err, locale);
      setErrorText(`${localized.title} ${localized.action}`);
      setHighlightFallback(true);
      try {
        const refreshed = await bridge.getExtractorStatus();
        setExtractorStatus(refreshed);
      } catch {
        // Keep previous status if refresh fails
      }
    } finally {
      setInstallingExtractor(false);
    }
  };

  const handleRecheckTools = async () => {
    setRecheckingTools(true);
    setErrorText(null);
    try {
      const refreshed = await bridge.getExtractorStatus();
      setExtractorStatus(refreshed);
    } catch (err) {
      const localized = formatError(err, locale);
      setErrorText(`${localized.title} ${localized.action}`);
    } finally {
      setRecheckingTools(false);
    }
  };

  const handleImportUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed || importing) return;
    setImporting(true);
    setErrorText(null);
    setHighlightFallback(false);
    setProgress({
      job_id: "active",
      state: "PENDING",
      downloaded_bytes: 0,
      percent: 0
    });
    activeJobIdRef.current = "active";
    try {
      const job = await bridge.importSocialUrl(trimmed, (ev) => {
        activeJobIdRef.current = ev.job_id || "active";
        setProgress(ev);
      });
      activeJobIdRef.current = null;
      setImporting(false);
      onImported(job);
    } catch (err) {
      activeJobIdRef.current = null;
      setImporting(false);
      setProgress(null);
      const rawMsg = String(err ?? "");
      if (
        rawMsg.includes("social-auth-required") ||
        rawMsg.includes("extractor-unavailable") ||
        rawMsg.includes("ffmpeg-unavailable") ||
        rawMsg.includes("remote-unavailable") ||
        rawMsg.includes("unsupported-social-resource")
      ) {
        setHighlightFallback(true);
      }
      if (rawMsg.includes("extractor-unavailable")) {
        setExtractorStatus((prev) => ({
          available: false,
          source: "missing",
          ffmpeg_available: prev?.ffmpeg_available,
          ffmpeg_source: prev?.ffmpeg_source,
          ffmpeg_auto_installable: prev?.ffmpeg_auto_installable
        }));
      }
      if (rawMsg.includes("ffmpeg-unavailable")) {
        setExtractorStatus((prev) => ({
          available: prev?.available ?? true,
          source: prev?.source ?? "managed",
          path: prev?.path ?? null,
          version: prev?.version ?? null,
          ffmpeg_available: false,
          ffmpeg_source: "missing",
          ffmpeg_auto_installable: prev?.ffmpeg_auto_installable
        }));
      }
      const localized = formatError(err, locale);
      setErrorText(`${localized.title} ${localized.action}`);
    }
  };

  const handleCancelImport = async () => {
    const targetId = activeJobIdRef.current ?? "active";
    try {
      await bridge.cancelJob(targetId);
    } catch {
      // Best effort
    }
  };

  const handlePickLocalVideo = async (file: File) => {
    setImporting(true);
    setErrorText(null);
    setProgress({
      job_id: "local",
      state: "VALIDATING",
      downloaded_bytes: file.size,
      total_bytes: file.size,
      percent: 100,
      message: labels.analyzingVideo
    });
    try {
      const job = await bridge.importLocalVideo(file);
      setImporting(false);
      onImported(job);
    } catch (err) {
      setImporting(false);
      setProgress(null);
      const rawMsg = String(err ?? "");
      if (rawMsg.includes("ffmpeg-unavailable")) {
        setExtractorStatus((prev) => ({
          available: prev?.available ?? true,
          source: prev?.source ?? "managed",
          path: prev?.path ?? null,
          version: prev?.version ?? null,
          ffmpeg_available: false,
          ffmpeg_source: "missing",
          ffmpeg_auto_installable: prev?.ffmpeg_auto_installable
        }));
      }
      const localized = formatError(err, locale);
      setErrorText(`${localized.title} ${localized.action}`);
    }
  };

  const canAutoInstallFfmpeg = extractorStatus?.ffmpeg_auto_installable !== false;
  const needsToolInstall =
    extractorStatus !== null &&
    (!extractorStatus.available || (extractorStatus.ffmpeg_available === false && canAutoInstallFfmpeg));
  const needsManualFfmpeg =
    extractorStatus !== null &&
    extractorStatus.available &&
    extractorStatus.ffmpeg_available === false &&
    !canAutoInstallFfmpeg;
  const fallbackFfmpegCopy = formatError("ffmpeg-unavailable", locale);
  const manualFfmpegMessage =
    labels.ffmpegSystemMissing ?? `${fallbackFfmpegCopy.title} ${fallbackFfmpegCopy.action}`;

  return (
    <div
      className="stik-modal-backdrop"
      data-testid="social-video-modal-backdrop"
      onClick={() => {
        if (!importing) onClose();
      }}
    >
      <div
        className="stik-modal stik-social-modal"
        data-testid="social-video-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="stik-social-modal-head">
          <h3 className="stik-social-modal-title">{labels.title}</h3>
          <button
            type="button"
            className="stik-social-close-x"
            disabled={importing}
            aria-label={labels.closeBtn}
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        {needsToolInstall && (
          <div className="stik-extractor-banner" data-testid="extractor-install-banner">
            <p className="stik-extractor-text">{labels.extractorMissing}</p>
            <button
              type="button"
              data-testid="install-extractor-btn"
              className="stik-pill-btn stik-pill-accent"
              disabled={installingExtractor || importing}
              onClick={handleInstallExtractor}
            >
              {installingExtractor ? labels.installingExtractor : labels.installExtractorBtn}
            </button>
          </div>
        )}

        {needsManualFfmpeg && (
          <div className="stik-extractor-banner" data-testid="ffmpeg-manual-install-banner">
            <p className="stik-extractor-text">{manualFfmpegMessage}</p>
            <button
              type="button"
              data-testid="recheck-ffmpeg-btn"
              className="stik-pill-btn stik-pill-accent"
              disabled={recheckingTools || importing}
              onClick={handleRecheckTools}
            >
              {labels.recheckFfmpegBtn ?? "Re-check FFmpeg"}
            </button>
          </div>
        )}

        <form className="stik-social-url-form" onSubmit={handleImportUrl}>
          <input
            type="url"
            data-testid="social-url-input"
            className="stik-url-input"
            value={url}
            disabled={importing}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={labels.urlPlaceholder}
            autoFocus
          />
          <button
            type="submit"
            data-testid="social-url-submit-btn"
            className="stik-pill-btn stik-pill-accent"
            disabled={importing || !url.trim()}
          >
            {labels.importBtn}
          </button>
        </form>

        {platformHint && !importing && (
          <div className="stik-platform-badge" data-testid="social-platform-badge">
            {labels.platformDetected.replace(
              "{platform}",
              platformHint === "instagram" ? "Instagram" : "TikTok"
            )}
          </div>
        )}

        {importing && progress && (
          <div className="stik-import-progress" data-testid="social-import-progress">
            <div className="stik-progress-track">
              <div
                className="stik-progress-fill"
                style={{ width: `${Math.min(100, Math.max(4, progress.percent ?? 15))}%` }}
              />
            </div>
            <div className="stik-progress-meta">
              <span>
                {progress.state === "VALIDATING"
                  ? labels.analyzingVideo
                  : `${Math.round(progress.percent ?? 0)}% · ${formatBytes(progress.downloaded_bytes)}${
                      progress.total_bytes ? ` / ${formatBytes(progress.total_bytes)}` : ""
                    }`}
              </span>
              <button
                type="button"
                data-testid="social-import-cancel-btn"
                className="stik-pill-btn stik-cancel-btn"
                onClick={handleCancelImport}
              >
                {labels.cancelBtn}
              </button>
            </div>
          </div>
        )}

        {errorText && (
          <div className="stik-toast error" data-testid="social-import-error">
            {errorText}
          </div>
        )}

        <div
          className={`stik-social-fallback ${highlightFallback ? "highlighted" : ""}`}
          data-testid="social-local-fallback"
        >
          <p className="stik-social-fallback-hint">{labels.localFallbackHint}</p>
          <input
            ref={localFileInputRef}
            type="file"
            data-testid="social-local-video-input"
            accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handlePickLocalVideo(f);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            data-testid="social-local-video-btn"
            className={`stik-pill-btn ${highlightFallback ? "stik-pill-accent" : ""}`}
            disabled={importing}
            onClick={() => localFileInputRef.current?.click()}
          >
            {labels.localFallbackBtn}
          </button>
        </div>

        {labels.ephemeralNotice && (
          <p className="stik-ephemeral-note" data-testid="social-ephemeral-note">
            {labels.ephemeralNotice}
          </p>
        )}
      </div>
    </div>
  );
};
