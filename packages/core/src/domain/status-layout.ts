import { LIMITS } from "./limits";
import type { StatusOverlayPlacement } from "./types";

export const DEFAULT_STATUS_PLACEMENT: StatusOverlayPlacement = {
  x: 0.5,
  y: 0.5,
  scale: LIMITS.DEFAULT_STATUS_STICKER_SCALE,
  rotation_deg: 0
};

export const STATUS_SAFE_ZONE = {
  topFraction: 0.14,
  bottomFraction: 0.2
} as const;

export interface CoverCropRect {
  srcX: number;
  srcY: number;
  srcW: number;
  srcH: number;
}

export interface ContainRect {
  dstX: number;
  dstY: number;
  dstW: number;
  dstH: number;
}

export interface StatusStickerRect {
  x: number;
  y: number;
  size: number;
  centerX: number;
  centerY: number;
  rotationDeg: number;
}

function round3(value: number): number {
  return Number(value.toFixed(3));
}

function clampFinite(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, value));
}

/**
 * Clamps and normalizes a Status sticker placement onto the 9:16 canvas.
 */
export function clampStatusPlacement(partial?: Partial<StatusOverlayPlacement>): StatusOverlayPlacement {
  const x = round3(clampFinite(partial?.x, DEFAULT_STATUS_PLACEMENT.x, 0.05, 0.95));
  const y = round3(clampFinite(partial?.y, DEFAULT_STATUS_PLACEMENT.y, 0.05, 0.95));
  const scale = round3(
    clampFinite(
      partial?.scale,
      DEFAULT_STATUS_PLACEMENT.scale,
      LIMITS.MIN_STATUS_STICKER_SCALE,
      LIMITS.MAX_STATUS_STICKER_SCALE
    )
  );
  const rotation_deg = round3(clampFinite(partial?.rotation_deg, 0, -180, 180));
  return { x, y, scale, rotation_deg };
}

/**
 * Computes source crop coordinates to cover `targetWidth × targetHeight` without aspect distortion.
 */
export function computeCoverCrop(
  srcWidth: number,
  srcHeight: number,
  targetWidth: number,
  targetHeight: number,
  cropX = 0.5,
  cropY = 0.5
): CoverCropRect {
  const safeSrcW = Math.max(1, Math.round(srcWidth));
  const safeSrcH = Math.max(1, Math.round(srcHeight));
  const safeTargetW = Math.max(1, Math.round(targetWidth));
  const safeTargetH = Math.max(1, Math.round(targetHeight));

  const targetAspect = safeTargetW / safeTargetH;
  const srcAspect = safeSrcW / safeSrcH;

  let srcW: number;
  let srcH: number;
  if (srcAspect > targetAspect) {
    srcH = safeSrcH;
    srcW = Math.max(1, Math.min(safeSrcW, Math.round(safeSrcH * targetAspect)));
  } else {
    srcW = safeSrcW;
    srcH = Math.max(1, Math.min(safeSrcH, Math.round(safeSrcW / targetAspect)));
  }

  const nx = clampFinite(cropX, 0.5, 0, 1);
  const ny = clampFinite(cropY, 0.5, 0, 1);
  const srcX = Math.max(0, Math.min(safeSrcW - srcW, Math.round((safeSrcW - srcW) * nx)));
  const srcY = Math.max(0, Math.min(safeSrcH - srcH, Math.round((safeSrcH - srcH) * ny)));

  return { srcX, srcY, srcW, srcH };
}

/**
 * Computes destination bounds to contain `srcWidth × srcHeight` inside `targetWidth × targetHeight`.
 */
export function computeContainRect(
  srcWidth: number,
  srcHeight: number,
  targetWidth: number,
  targetHeight: number
): ContainRect {
  const safeSrcW = Math.max(1, Math.round(srcWidth));
  const safeSrcH = Math.max(1, Math.round(srcHeight));
  const safeTargetW = Math.max(1, Math.round(targetWidth));
  const safeTargetH = Math.max(1, Math.round(targetHeight));

  const scale = Math.min(safeTargetW / safeSrcW, safeTargetH / safeSrcH);
  const dstW = Math.max(1, Math.min(safeTargetW, Math.round(safeSrcW * scale)));
  const dstH = Math.max(1, Math.min(safeTargetH, Math.round(safeSrcH * scale)));
  const dstX = Math.round((safeTargetW - dstW) / 2);
  const dstY = Math.round((safeTargetH - dstH) / 2);

  return { dstX, dstY, dstW, dstH };
}

/**
 * Computes pixel coordinates and even square dimensions for the sticker overlay on a Status canvas.
 */
export function computeStatusStickerRect(
  canvasWidth: number,
  canvasHeight: number,
  placement: StatusOverlayPlacement
): StatusStickerRect {
  const safeW = Math.max(2, Math.round(canvasWidth));
  const safeH = Math.max(2, Math.round(canvasHeight));
  const clamped = clampStatusPlacement(placement);

  const rawSize = Math.max(2, Math.round(safeW * clamped.scale));
  const evenSize = rawSize <= 2 ? 2 : rawSize - (rawSize % 2);
  const size = Math.min(safeW, evenSize);
  const centerX = Math.round(safeW * clamped.x);
  const centerY = Math.round(safeH * clamped.y);
  const x = Math.round(centerX - size / 2);
  const y = Math.round(centerY - size / 2);

  return {
    x,
    y,
    size,
    centerX,
    centerY,
    rotationDeg: clamped.rotation_deg ?? 0
  };
}
