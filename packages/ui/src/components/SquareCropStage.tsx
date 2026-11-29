import React, { useRef, useState } from "react";
import { computeSquareCrop, LIMITS } from "@stiksound/core";

export interface SquareCropStageProps {
  previewUrl: string;
  videoRef: React.RefObject<HTMLVideoElement>;
  displayWidth: number;
  displayHeight: number;
  cropX: number;
  cropY: number;
  cropZoom: number;
  hasAudio: boolean;
  isMuted: boolean;
  labels: {
    zoomLabel: string;
    centerBtn: string;
    resetBtn: string;
  };
  onChangeCrop: (next: { cropX: number; cropY: number; cropZoom: number }) => void;
  onTogglePlay: () => void;
}

export const SquareCropStage: React.FC<SquareCropStageProps> = ({
  previewUrl,
  videoRef,
  displayWidth,
  displayHeight,
  cropX,
  cropY,
  cropZoom,
  hasAudio,
  isMuted,
  labels,
  onChangeCrop,
  onTogglePlay
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startCropX: number;
    startCropY: number;
    moved: boolean;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const safeW = Math.max(1, displayWidth);
  const safeH = Math.max(1, displayHeight);
  const crop = computeSquareCrop(safeW, safeH, cropX, cropY, cropZoom, true);

  // Exact CSS geometry matching FFmpeg `crop=cropSide:cropSide:srcX:srcY,scale=512:512`
  const widthPct = (safeW / crop.cropSide) * 100;
  const heightPct = (safeH / crop.cropSide) * 100;
  const leftPct = -(crop.srcX / crop.cropSide) * 100;
  const topPct = -(crop.srcY / crop.cropSide) * 100;

  const canPanX = safeW > crop.cropSide;
  const canPanY = safeH > crop.cropSide;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canPanX && !canPanY) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startCropX: cropX,
      startCropY: cropY,
      moved: false
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const box = viewportRef.current?.getBoundingClientRect();
    if (!drag || !box || box.width <= 0 || box.height <= 0) return;

    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
      drag.moved = true;
    }

    const overflowPxX = ((safeW - crop.cropSide) / crop.cropSide) * box.width;
    const overflowPxY = ((safeH - crop.cropSide) / crop.cropSide) * box.height;

    const nextX =
      overflowPxX > 0.5
        ? Math.max(0, Math.min(1, drag.startCropX - dx / overflowPxX))
        : 0.5;
    const nextY =
      overflowPxY > 0.5
        ? Math.max(0, Math.min(1, drag.startCropY - dy / overflowPxY))
        : 0.5;

    onChangeCrop({
      cropX: Number(nextX.toFixed(3)),
      cropY: Number(nextY.toFixed(3)),
      cropZoom
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    if (e.currentTarget.hasPointerCapture?.(drag.pointerId)) {
      e.currentTarget.releasePointerCapture(drag.pointerId);
    }
    const wasTap = !drag.moved;
    dragStateRef.current = null;
    setIsDragging(false);
    if (wasTap) {
      onTogglePlay();
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.1 : -0.1;
    const nextZoom = Number(
      Math.max(LIMITS.MIN_CROP_ZOOM, Math.min(LIMITS.MAX_CROP_ZOOM, cropZoom + step)).toFixed(2)
    );
    if (nextZoom !== cropZoom) {
      onChangeCrop({ cropX, cropY, cropZoom: nextZoom });
    }
  };

  return (
    <div className="stik-crop-stage-wrap" data-testid="square-crop-stage">
      <div
        ref={viewportRef}
        data-testid="square-crop-viewport"
        className={`stik-crop-viewport ${isDragging ? "dragging" : ""}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        onClick={() => {
          if (!canPanX && !canPanY) onTogglePlay();
        }}
      >
        <video
          ref={videoRef}
          data-testid="social-video-preview"
          src={previewUrl}
          className="stik-crop-video"
          muted={isMuted}
          autoPlay
          loop
          playsInline
          style={{
            width: `${widthPct}%`,
            height: `${heightPct}%`,
            left: `${leftPct}%`,
            top: `${topPct}%`
          }}
        />
        {isDragging && (
          <div className="stik-crop-grid" aria-hidden="true">
            <span className="stik-grid-v1" />
            <span className="stik-grid-v2" />
            <span className="stik-grid-h1" />
            <span className="stik-grid-h2" />
          </div>
        )}
        <span data-testid="crop-resolution-pill" className="stik-res-badge">
          1:1 · 512×512 · {cropZoom.toFixed(1)}×
        </span>
        {hasAudio && (
          <span className="stik-speaker-badge" aria-label={isMuted ? "Muted" : "Audio active"}>
            {isMuted ? "🔇" : "🔊"}
          </span>
        )}
      </div>

      <div className="stik-crop-controls">
        <label className="stik-crop-zoom-row">
          <span>{labels.zoomLabel}</span>
          <input
            type="range"
            data-testid="crop-zoom-slider"
            min={LIMITS.MIN_CROP_ZOOM}
            max={LIMITS.MAX_CROP_ZOOM}
            step={0.05}
            value={cropZoom}
            onChange={(e) =>
              onChangeCrop({
                cropX,
                cropY,
                cropZoom: Number(Number(e.target.value).toFixed(2))
              })
            }
          />
          <span className="stik-duration-pill">{cropZoom.toFixed(1)}×</span>
        </label>
        <div className="stik-crop-quick-btns">
          <button
            type="button"
            data-testid="crop-center-btn"
            className="stik-trans-chip"
            onClick={() => onChangeCrop({ cropX: 0.5, cropY: 0.5, cropZoom })}
          >
            ⌖ {labels.centerBtn}
          </button>
          <button
            type="button"
            data-testid="crop-reset-btn"
            className="stik-trans-chip"
            onClick={() => onChangeCrop({ cropX: 0.5, cropY: 0.5, cropZoom: 1 })}
          >
            ↺ {labels.resetBtn}
          </button>
        </div>
      </div>
    </div>
  );
};
