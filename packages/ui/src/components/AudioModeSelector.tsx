import React from "react";
import type { AudioMode } from "@stiksound/core";

export interface AudioModeSelectorProps {
  mode: AudioMode;
  hasOriginalAudio: boolean;
  audioOffsetMs: number;
  maxOffsetMs: number;
  disabled?: boolean;
  labels: {
    original: string;
    replace: string;
    none: string;
    noOriginalAudioBadge: string;
    offsetLabel: string;
  };
  onChangeMode: (next: AudioMode) => void;
  onChangeOffsetMs: (offsetMs: number) => void;
}

export const AudioModeSelector: React.FC<AudioModeSelectorProps> = ({
  mode,
  hasOriginalAudio,
  audioOffsetMs,
  maxOffsetMs,
  disabled = false,
  labels,
  onChangeMode,
  onChangeOffsetMs
}) => {
  return (
    <div className="stik-audio-mode-panel" data-testid="audio-mode-selector">
      <div className="stik-audio-mode-row">
        <div className="stik-segmented" role="group">
          <button
            type="button"
            data-testid="audio-mode-original"
            className={`stik-seg-btn ${mode === "original" ? "active" : ""}`}
            disabled={disabled || !hasOriginalAudio}
            title={!hasOriginalAudio ? labels.noOriginalAudioBadge : labels.original}
            onClick={() => onChangeMode("original")}
          >
            {labels.original}
          </button>
          <button
            type="button"
            data-testid="audio-mode-replace"
            className={`stik-seg-btn ${mode === "replaced" ? "active" : ""}`}
            disabled={disabled}
            onClick={() => onChangeMode("replaced")}
          >
            {labels.replace}
          </button>
          <button
            type="button"
            data-testid="audio-mode-none"
            className={`stik-seg-btn ${mode === "none" ? "active" : ""}`}
            disabled={disabled}
            onClick={() => onChangeMode("none")}
          >
            {labels.none}
          </button>
        </div>

        {!hasOriginalAudio && (
          <span className="stik-no-audio-badge" data-testid="video-no-audio-badge">
            {labels.noOriginalAudioBadge}
          </span>
        )}
      </div>

      {mode === "replaced" && maxOffsetMs > 0 && (
        <label className="stik-offset-row" data-testid="audio-offset-control">
          <span>{labels.offsetLabel}</span>
          <input
            type="range"
            data-testid="audio-offset-slider"
            min={0}
            max={maxOffsetMs}
            step={50}
            value={Math.min(audioOffsetMs, maxOffsetMs)}
            disabled={disabled}
            onChange={(e) => onChangeOffsetMs(Number(e.target.value))}
          />
          <span className="stik-duration-pill">+{(audioOffsetMs / 1000).toFixed(2)}s</span>
        </label>
      )}
    </div>
  );
};
