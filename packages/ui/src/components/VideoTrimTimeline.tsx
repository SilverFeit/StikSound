import React from "react";
import { LIMITS } from "@stiksound/core";

export interface VideoTrimTimelineProps {
  durationMs: number;
  startMs: number;
  endMs: number;
  maxWindowMs: 5000 | 10000;
  effectiveFps: number;
  isPlaying: boolean;
  isBusy: boolean;
  waveformMaxs?: number[] | null;
  labels: {
    play: string;
    stop: string;
    startLabel: string;
    endLabel: string;
    stepBack: string;
    stepForward: string;
    maxDurationAria: string;
  };
  onChangeRange: (startMs: number, endMs: number) => void;
  onChangeMaxWindowMs: (nextMax: 5000 | 10000) => void;
  onTogglePlay: () => void;
  onStepFrame: (deltaMs: number) => void;
}

export const VideoTrimTimeline: React.FC<VideoTrimTimelineProps> = ({
  durationMs,
  startMs,
  endMs,
  maxWindowMs,
  effectiveFps,
  isPlaying,
  isBusy,
  waveformMaxs,
  labels,
  onChangeRange,
  onChangeMaxWindowMs,
  onTogglePlay,
  onStepFrame
}) => {
  const safeDur = Math.max(LIMITS.MIN_TRIM_DURATION_MS, durationMs);
  const selectedMs = Math.max(LIMITS.MIN_TRIM_DURATION_MS, endMs - startMs);
  const frameMs = Math.max(16, Math.round(1000 / Math.max(1, effectiveFps || 30)));
  const leftPct = (startMs / safeDur) * 100;
  const widthPct = Math.min(100 - leftPct, (selectedMs / safeDur) * 100);

  const clampAndEmit = (rawStart: number, rawEnd: number) => {
    let s = Math.max(0, Math.min(safeDur - LIMITS.MIN_TRIM_DURATION_MS, Math.round(rawStart)));
    let e = Math.max(s + LIMITS.MIN_TRIM_DURATION_MS, Math.min(safeDur, Math.round(rawEnd)));
    if (e - s > maxWindowMs) {
      if (rawStart !== startMs) {
        e = Math.min(safeDur, s + maxWindowMs);
      } else {
        s = Math.max(0, e - maxWindowMs);
      }
    }
    onChangeRange(s, e);
  };

  const bars = waveformMaxs && waveformMaxs.length > 0
    ? Array.from({ length: 40 }, (_, i) => {
        const idx = Math.min(waveformMaxs.length - 1, Math.floor((i * waveformMaxs.length) / 40));
        return Math.max(0.08, Math.min(1, waveformMaxs[idx] ?? 0.1));
      })
    : null;

  return (
    <div className="stik-video-trim-bar" data-testid="video-trim-timeline">
      <div className="stik-video-trim-row">
        <button
          type="button"
          data-testid="video-play-btn"
          className="stik-play-btn"
          aria-label={isPlaying ? labels.stop : labels.play}
          onClick={onTogglePlay}
        >
          {isPlaying ? "■" : "▶"}
        </button>

        <button
          type="button"
          data-testid="video-step-back-btn"
          className="stik-step-btn"
          title={labels.stepBack}
          aria-label={labels.stepBack}
          disabled={isBusy}
          onClick={() => onStepFrame(-frameMs)}
        >
          ◀1f
        </button>
        <button
          type="button"
          data-testid="video-step-fwd-btn"
          className="stik-step-btn"
          title={labels.stepForward}
          aria-label={labels.stepForward}
          disabled={isBusy}
          onClick={() => onStepFrame(frameMs)}
        >
          1f▶
        </button>

        <div className="stik-waveform-track" data-testid="video-trim-track">
          {bars && (
            <div className="stik-waveform-bars">
              {bars.map((amp, i) => (
                <span key={i} className="stik-waveform-bar" style={{ height: `${Math.round(amp * 100)}%` }} />
              ))}
            </div>
          )}
          <div
            className="stik-trim-window"
            style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
          />
        </div>

        <span className="stik-duration-pill" data-testid="video-duration-readout">
          {(selectedMs / 1000).toFixed(1)}s / {(maxWindowMs / 1000).toFixed(0)}s
        </span>

        <div className="stik-duration-switch" role="group" aria-label={labels.maxDurationAria}>
          {([5000, 10000] as const).map((cap) => (
            <button
              key={cap}
              type="button"
              data-testid={`video-cap-${cap / 1000}s`}
              className={`stik-duration-switch-btn ${maxWindowMs === cap ? "active" : ""}`}
              disabled={isBusy}
              onClick={() => onChangeMaxWindowMs(cap)}
            >
              {cap / 1000}s
            </button>
          ))}
        </div>
      </div>

      <div className="stik-video-trim-inputs">
        <label className="stik-trim-num-field">
          <span>{labels.startLabel}</span>
          <input
            type="range"
            data-testid="video-start-slider"
            min={0}
            max={Math.max(0, safeDur - LIMITS.MIN_TRIM_DURATION_MS)}
            step={50}
            value={startMs}
            disabled={isBusy}
            onChange={(e) => clampAndEmit(Number(e.target.value), endMs)}
          />
          <input
            type="number"
            data-testid="video-start-input"
            min={0}
            max={Number(((safeDur - LIMITS.MIN_TRIM_DURATION_MS) / 1000).toFixed(1))}
            step={0.1}
            value={(startMs / 1000).toFixed(1)}
            disabled={isBusy}
            onChange={(e) => clampAndEmit(Number(e.target.value) * 1000, endMs)}
          />
        </label>

        <label className="stik-trim-num-field">
          <span>{labels.endLabel}</span>
          <input
            type="range"
            data-testid="video-end-slider"
            min={LIMITS.MIN_TRIM_DURATION_MS}
            max={safeDur}
            step={50}
            value={endMs}
            disabled={isBusy}
            onChange={(e) => clampAndEmit(startMs, Number(e.target.value))}
          />
          <input
            type="number"
            data-testid="video-end-input"
            min={0.1}
            max={Number((safeDur / 1000).toFixed(1))}
            step={0.1}
            value={(endMs / 1000).toFixed(1)}
            disabled={isBusy}
            onChange={(e) => clampAndEmit(startMs, Number(e.target.value) * 1000)}
          />
        </label>
      </div>
    </div>
  );
};
