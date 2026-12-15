import React, { useRef, useState } from "react";
import {
  LIMITS,
  STATUS_SAFE_ZONE,
  isVideoFormat,
  type StatusOverlayPlacement,
  type StickerFormat
} from "@stiksound/core";

export interface StatusComposerLabels {
  dropPhotoTitle: string;
  dropPhotoHint: string;
  pickPhotoBtn: string;
  pickStickerBtn: string;
  addStickerPrompt: string;
  scaleLabel: string;
  resetBtn: string;
  dragHint: string;
  safeZoneTop: string;
  safeZoneBottom: string;
}

export interface StatusComposerStageProps {
  bgPreviewUrl: string | null;
  bgSourceName: string | null;
  stickerPreviewUrl: string | null;
  stickerSourceName: string | null;
  stickerFormat: StickerFormat | null;
  cropX: number;
  cropY: number;
  hasAudio: boolean;
  placement: StatusOverlayPlacement;
  canvasWidth: number;
  canvasHeight: number;
  durationSec: number;
  isBusy?: boolean;
  labels: StatusComposerLabels;
  onPickPhoto: () => void;
  onDropPhoto: (file: File) => void | Promise<void>;
  onPickSticker: () => void;
  onChangePlacement: (patch: Partial<StatusOverlayPlacement>) => void;
  onResetPlacement: () => void;
  onTogglePlay: () => void;
}

export const StatusComposerStage: React.FC<StatusComposerStageProps> = ({
  bgPreviewUrl,
  bgSourceName,
  stickerPreviewUrl,
  stickerSourceName,
  stickerFormat,
  cropX,
  cropY,
  hasAudio,
  placement,
  canvasWidth,
  canvasHeight,
  durationSec,
  isBusy = false,
  labels,
  onPickPhoto,
  onDropPhoto,
  onPickSticker,
  onChangePlacement,
  onResetPlacement,
  onTogglePlay
}) => {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  const stickerIsVideo = Boolean(stickerFormat && isVideoFormat(stickerFormat));
  const hasSticker = Boolean(stickerSourceName);

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isBusy || !hasSticker) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: placement.x,
      startY: placement.y,
      moved: false
    };
    setDragging(true);
  };

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      drag.moved = true;
    }

    const nextX = Math.max(0.05, Math.min(0.95, drag.startX + dx / rect.width));
    const nextY = Math.max(0.05, Math.min(0.95, drag.startY + dy / rect.height));
    onChangePlacement({
      x: Number(nextX.toFixed(3)),
      y: Number(nextY.toFixed(3))
    });
  };

  const handleOverlayPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    if (!drag.moved && hasAudio) {
      onTogglePlay();
    }
  };

  return (
    <main className="stik-status-stage-wrap" data-testid="status-composer-stage">
      <div
        ref={canvasRef}
        className={`stik-status-canvas${bgPreviewUrl || bgSourceName ? " has-bg" : " empty"}`}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const file = e.dataTransfer.files?.[0];
          if (file) {
            void onDropPhoto(file);
          }
        }}
        onClick={() => {
          if (!bgPreviewUrl && !bgSourceName) {
            onPickPhoto();
          }
        }}
      >
        {!bgPreviewUrl && !bgSourceName ? (
          <div className="stik-empty-sticker stik-status-dropzone" data-testid="status-photo-dropzone">
            <div className="stik-plus-icon">+</div>
            <p className="stik-empty-title">{labels.dropPhotoTitle}</p>
            <p className="stik-empty-hint">{labels.dropPhotoHint}</p>
          </div>
        ) : bgPreviewUrl ? (
          <img
            src={bgPreviewUrl}
            alt={bgSourceName ?? "Status background"}
            className="stik-status-bg-img"
            draggable={false}
          />
        ) : (
          <div className="stik-sticker-fallback" data-testid="status-bg-loaded-badge">
            {bgSourceName}
          </div>
        )}

        {(bgPreviewUrl || bgSourceName) && (
          <>
            <div
              className="stik-status-safe-top"
              style={{ height: `${STATUS_SAFE_ZONE.topFraction * 100}%` }}
              aria-hidden="true"
            >
              <span>{labels.safeZoneTop}</span>
            </div>
            <div
              className="stik-status-safe-bottom"
              style={{ height: `${STATUS_SAFE_ZONE.bottomFraction * 100}%` }}
              aria-hidden="true"
            >
              <span>{labels.safeZoneBottom}</span>
            </div>
          </>
        )}

        {hasSticker ? (
          <div
            data-testid="status-sticker-overlay"
            className={`stik-status-overlay${dragging ? " dragging" : ""}`}
            style={{
              left: `${placement.x * 100}%`,
              top: `${placement.y * 100}%`,
              width: `${placement.scale * 100}%`,
              transform: `translate(-50%, -50%) rotate(${placement.rotation_deg ?? 0}deg)`
            }}
            onPointerDown={handleOverlayPointerDown}
            onPointerMove={handleOverlayPointerMove}
            onPointerUp={handleOverlayPointerUp}
            onPointerCancel={handleOverlayPointerUp}
            onClick={(e) => e.stopPropagation()}
            title={labels.dragHint}
          >
            {stickerPreviewUrl && stickerIsVideo ? (
              <video
                src={stickerPreviewUrl}
                className="stik-status-overlay-media"
                muted
                autoPlay
                loop
                playsInline
                aria-label={stickerSourceName ?? "Sticker"}
                style={{
                  objectFit: "cover",
                  objectPosition: `${Math.round(cropX * 100)}% ${Math.round(cropY * 100)}%`
                }}
              />
            ) : stickerPreviewUrl ? (
              <img
                src={stickerPreviewUrl}
                alt={stickerSourceName ?? "Sticker"}
                className="stik-status-overlay-media"
                draggable={false}
                style={{
                  objectFit: "cover",
                  objectPosition: `${Math.round(cropX * 100)}% ${Math.round(cropY * 100)}%`
                }}
              />
            ) : (
              <div className="stik-sticker-fallback stik-status-overlay-fallback">
                {stickerSourceName}
              </div>
            )}
            {hasAudio && (
              <span className="stik-speaker-badge stik-status-speaker" aria-label="Audio attached">
                🔊
              </span>
            )}
          </div>
        ) : (
          <button
            type="button"
            data-testid="status-add-sticker-btn"
            className="stik-pill-btn stik-status-add-sticker"
            disabled={isBusy}
            onClick={(e) => {
              e.stopPropagation();
              onPickSticker();
            }}
          >
            + {labels.addStickerPrompt}
          </button>
        )}

        <span data-testid="status-resolution-pill" className="stik-res-badge">
          9:16 · {canvasWidth}×{canvasHeight} · {durationSec}s
        </span>
      </div>

      <div className="stik-status-controls" data-testid="status-controls">
        <button
          type="button"
          data-testid="status-pick-photo-btn"
          className="stik-pill-btn"
          disabled={isBusy}
          onClick={onPickPhoto}
        >
          🖼 {labels.pickPhotoBtn}
        </button>
        <button
          type="button"
          data-testid="status-pick-sticker-btn"
          className="stik-pill-btn"
          disabled={isBusy}
          onClick={onPickSticker}
        >
          ✨ {labels.pickStickerBtn}
        </button>
        <label className="stik-status-scale-group">
          <span className="stik-status-scale-label">{labels.scaleLabel}</span>
          <input
            type="range"
            data-testid="status-scale-slider"
            className="stik-status-scale-slider"
            aria-label={labels.scaleLabel}
            min={LIMITS.MIN_STATUS_STICKER_SCALE}
            max={LIMITS.MAX_STATUS_STICKER_SCALE}
            step={0.01}
            value={placement.scale}
            disabled={isBusy || !hasSticker}
            onChange={(e) => onChangePlacement({ scale: Number(e.target.value) })}
          />
        </label>
        <button
          type="button"
          data-testid="status-reset-placement-btn"
          className="stik-pill-btn"
          disabled={isBusy || !hasSticker}
          onClick={onResetPlacement}
        >
          {labels.resetBtn}
        </button>
      </div>
    </main>
  );
};
