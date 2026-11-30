import { LIMITS } from "./limits";

export interface SquareCropRect {
  srcX: number;
  srcY: number;
  cropSide: number;
  outputSize: number;
}

/**
 * Computes a 1:1 square crop anchored at normalized (cropX, cropY) in [0, 1]
 * (0.5, 0.5 = center) with optional zoom factor in [1.0, 4.0].
 * When forceExact512 is true (e.g. WhatsApp WebP sticker profiles), outputSize is always 512.
 * Otherwise output resolution is capped at 512 and aligned to an even pixel count.
 */
export function computeSquareCrop(
  srcWidth: number,
  srcHeight: number,
  cropX = 0.5,
  cropY = 0.5,
  cropZoom = 1,
  forceExact512 = false
): SquareCropRect {
  const safeW = Math.max(1, Math.round(srcWidth));
  const safeH = Math.max(1, Math.round(srcHeight));
  const baseSide = Math.min(safeW, safeH);
  const zoom = Number.isFinite(cropZoom)
    ? Math.max(LIMITS.MIN_CROP_ZOOM, Math.min(LIMITS.MAX_CROP_ZOOM, cropZoom))
    : 1;

  let cropSide: number;
  if (zoom <= 1) {
    cropSide = baseSide;
  } else {
    const rawSide = Math.max(2, Math.round(baseSide / zoom));
    cropSide = rawSide <= 2 ? rawSide : rawSide - (rawSide % 2);
    cropSide = Math.min(cropSide, baseSide);
  }

  let outputSize: number;
  if (forceExact512) {
    outputSize = LIMITS.STICKER_DIMENSION_PX;
  } else {
    const rawOut = Math.min(LIMITS.STICKER_DIMENSION_PX, cropSide);
    outputSize = rawOut <= 2 ? rawOut : rawOut - (rawOut % 2);
  }

  const nx = Number.isFinite(cropX) ? Math.max(0, Math.min(1, cropX)) : 0.5;
  const ny = Number.isFinite(cropY) ? Math.max(0, Math.min(1, cropY)) : 0.5;

  const srcX = Math.round((safeW - cropSide) * nx);
  const srcY = Math.round((safeH - cropSide) * ny);

  return { srcX, srcY, cropSide, outputSize };
}
