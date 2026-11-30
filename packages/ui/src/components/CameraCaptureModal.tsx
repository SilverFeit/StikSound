import React, { useCallback, useEffect, useRef, useState } from "react";
import { formatError, type LocaleCode } from "@stiksound/core";

export type CameraFacingMode = "user" | "environment";

export interface CameraRecordingHandle {
  stop(): Promise<{ bytes: Uint8Array; name: string }>;
  cancel(): void;
}

export interface CameraCaptureBridge {
  openStream(options: {
    facingMode: CameraFacingMode;
    includeAudio: boolean;
  }): Promise<MediaStream>;
  startRecording(stream: MediaStream): CameraRecordingHandle;
  capturePhoto(videoEl: HTMLVideoElement, mirrored?: boolean): Promise<{ bytes: Uint8Array; name: string }>;
}

export interface CameraCaptureModalLabels {
  title: string;
  recordBtn: string;
  stopBtn: string;
  photoBtn: string;
  flipBtn: string;
  micOn: string;
  micOff: string;
  nativeFallbackBtn: string;
  closeBtn: string;
}

export interface CameraCaptureModalProps {
  open: boolean;
  locale: LocaleCode;
  maxDurationMs: 5000 | 10000;
  bridge: CameraCaptureBridge;
  labels: CameraCaptureModalLabels;
  onCaptured: (bytes: Uint8Array, name: string) => void;
  onClose: () => void;
}

function stopStreamTracks(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore already-stopped tracks
    }
  }
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  open,
  locale,
  maxDurationMs,
  bridge,
  labels,
  onCaptured,
  onClose
}) => {
  const [facingMode, setFacingMode] = useState<CameraFacingMode>("user");
  const [includeAudio, setIncludeAudio] = useState(true);
  const [streamReady, setStreamReady] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [errorText, setErrorText] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordingRef = useRef<CameraRecordingHandle | null>(null);
  const startedAtRef = useRef<number>(0);
  const nativeFileInputRef = useRef<HTMLInputElement>(null);

  const releaseAll = useCallback(() => {
    if (recordingRef.current) {
      recordingRef.current.cancel();
      recordingRef.current = null;
    }
    stopStreamTracks(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreamReady(false);
    setIsRecording(false);
    setElapsedMs(0);
  }, []);

  useEffect(() => {
    if (!open) {
      releaseAll();
      setErrorText(null);
      return;
    }

    let cancelled = false;
    setErrorText(null);
    setStreamReady(false);

    bridge
      .openStream({ facingMode, includeAudio })
      .then((stream) => {
        if (cancelled) {
          stopStreamTracks(stream);
          return;
        }
        stopStreamTracks(streamRef.current);
        streamRef.current = stream;
        if (videoRef.current) {
          try {
            videoRef.current.srcObject = stream;
          } catch {
            // jsdom may not accept mock MediaStream objects in srcObject
          }
          videoRef.current.muted = true;
          Promise.resolve(videoRef.current.play?.()).catch(() => undefined);
        }
        setStreamReady(true);
      })
      .catch((err) => {
        if (cancelled) return;
        const localized = formatError(err, locale);
        setErrorText(`${localized.title} ${localized.action}`);
      });

    return () => {
      cancelled = true;
      releaseAll();
    };
  }, [open, facingMode, includeAudio, bridge, locale, releaseAll]);

  const handleStopRecording = useCallback(async () => {
    const handle = recordingRef.current;
    if (!handle) return;
    recordingRef.current = null;
    setIsRecording(false);
    try {
      const result = await handle.stop();
      releaseAll();
      onCaptured(result.bytes, result.name);
    } catch (err) {
      const localized = formatError(err, locale);
      setErrorText(`${localized.title} ${localized.action}`);
    }
  }, [locale, onCaptured, releaseAll]);

  useEffect(() => {
    if (!isRecording) return;
    const interval = window.setInterval(() => {
      const elapsed = Date.now() - startedAtRef.current;
      if (elapsed >= maxDurationMs) {
        window.clearInterval(interval);
        void handleStopRecording();
      } else {
        setElapsedMs(elapsed);
      }
    }, 100);
    return () => window.clearInterval(interval);
  }, [isRecording, maxDurationMs, handleStopRecording]);

  if (!open) return null;

  const handleStartRecording = () => {
    const stream = streamRef.current;
    if (!stream || isRecording) return;
    setErrorText(null);
    try {
      const handle = bridge.startRecording(stream);
      recordingRef.current = handle;
      startedAtRef.current = Date.now();
      setElapsedMs(0);
      setIsRecording(true);
    } catch (err) {
      const localized = formatError(err, locale);
      setErrorText(`${localized.title} ${localized.action}`);
    }
  };

  const handleTakePhoto = async () => {
    const el = videoRef.current;
    if (!el || !streamReady || isRecording) return;
    setErrorText(null);
    try {
      const result = await bridge.capturePhoto(el, facingMode === "user");
      releaseAll();
      onCaptured(result.bytes, result.name);
    } catch (err) {
      const localized = formatError(err, locale);
      setErrorText(`${localized.title} ${localized.action}`);
    }
  };

  const handleNativeCapture = async (file: File) => {
    releaseAll();
    const bytes = new Uint8Array(await file.arrayBuffer());
    onCaptured(bytes, file.name || "camera-capture.mp4");
  };

  return (
    <div
      className="stik-modal-backdrop"
      data-testid="camera-modal-backdrop"
      onClick={() => {
        if (!isRecording) {
          releaseAll();
          onClose();
        }
      }}
    >
      <div
        className="stik-modal stik-camera-modal"
        data-testid="camera-capture-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="stik-social-modal-head">
          <h3 className="stik-social-modal-title">{labels.title}</h3>
          <button
            type="button"
            data-testid="camera-close-btn"
            className="stik-social-close-x"
            disabled={isRecording}
            aria-label={labels.closeBtn}
            onClick={() => {
              releaseAll();
              onClose();
            }}
          >
            ✕
          </button>
        </div>

        <div className="stik-camera-viewport">
          <video
            ref={videoRef}
            data-testid="camera-preview-video"
            className={`stik-camera-video${facingMode === "user" ? " mirrored" : ""}`}
            autoPlay
            muted
            playsInline
          />
          {isRecording && (
            <span className="stik-camera-timer" data-testid="camera-record-timer">
              ● {(elapsedMs / 1000).toFixed(1)}s / {(maxDurationMs / 1000).toFixed(0)}s
            </span>
          )}
        </div>

        <div className="stik-camera-toolbar">
          <button
            type="button"
            data-testid="camera-flip-btn"
            className="stik-trans-chip"
            disabled={isRecording}
            onClick={() => setFacingMode((m) => (m === "user" ? "environment" : "user"))}
          >
            ⇄ {labels.flipBtn}
          </button>
          <button
            type="button"
            data-testid="camera-mic-toggle"
            className={`stik-trans-chip ${includeAudio ? "active" : ""}`}
            disabled={isRecording}
            onClick={() => setIncludeAudio((v) => !v)}
          >
            {includeAudio ? `🎙 ${labels.micOn}` : `🔇 ${labels.micOff}`}
          </button>
        </div>

        <div className="stik-camera-actions">
          {isRecording ? (
            <button
              type="button"
              data-testid="camera-stop-btn"
              className="stik-pill-btn stik-record-btn stik-recording"
              onClick={() => void handleStopRecording()}
            >
              {labels.stopBtn} ({(elapsedMs / 1000).toFixed(1)}s)
            </button>
          ) : (
            <>
              <button
                type="button"
                data-testid="camera-record-btn"
                className="stik-pill-btn stik-pill-accent"
                disabled={!streamReady}
                onClick={handleStartRecording}
              >
                {labels.recordBtn}
              </button>
              <button
                type="button"
                data-testid="camera-photo-btn"
                className="stik-pill-btn"
                disabled={!streamReady}
                onClick={() => void handleTakePhoto()}
              >
                {labels.photoBtn}
              </button>
            </>
          )}
        </div>

        {errorText && (
          <div className="stik-toast error" data-testid="camera-error-banner">
            {errorText}
          </div>
        )}

        <div className="stik-camera-fallback">
          <input
            ref={nativeFileInputRef}
            type="file"
            data-testid="camera-native-input"
            accept="video/*,image/*"
            capture="user"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleNativeCapture(f);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            data-testid="camera-native-fallback-btn"
            className="stik-pill-btn"
            disabled={isRecording}
            onClick={() => nativeFileInputRef.current?.click()}
          >
            {labels.nativeFallbackBtn}
          </button>
        </div>
      </div>
    </div>
  );
};
