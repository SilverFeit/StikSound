import {
  StikSoundError,
  computeContainRect,
  computeCoverCrop,
  computeStatusStickerRect,
  type RenderBackgroundInput,
  type StatusOverlayPlacement
} from "@stiksound/core";
import { sniffImageHeader } from "./sniffers";

export interface StatusBackgroundRenderer {
  draw(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D): void;
  dispose(): void;
}

export interface H264CodecCandidate {
  codec: string;
  bitrate: number;
  avc?: { format: "avc" | "annexb" };
}

/**
 * Selects H.264 codec profile/level candidates suitable for `width × height` macroblock counts.
 * Level 3.0 (`1E`) maxes at 1620 macroblocks (~512×512); 720×1280 (3600 MBs) needs Level 3.1/3.2,
 * and 1080×1920 (8160 MBs) needs Level 4.0/4.1.
 */
export function selectH264CodecCandidates(width: number, height: number): H264CodecCandidate[] {
  const safeW = Math.max(2, Math.round(width));
  const safeH = Math.max(2, Math.round(height));
  const macroblocks = Math.ceil(safeW / 16) * Math.ceil(safeH / 16);

  if (macroblocks <= 1620) {
    return [
      { codec: "avc1.42001E", bitrate: 1_200_000, avc: { format: "avc" } },
      { codec: "avc1.42E01E", bitrate: 1_200_000, avc: { format: "avc" } },
      { codec: "avc1.4D401E", bitrate: 1_200_000, avc: { format: "avc" } },
      { codec: "avc1.42001E", bitrate: 1_200_000 }
    ];
  }

  if (macroblocks <= 3600) {
    return [
      { codec: "avc1.4D401F", bitrate: 2_500_000, avc: { format: "avc" } },
      { codec: "avc1.42E01F", bitrate: 2_500_000, avc: { format: "avc" } },
      { codec: "avc1.64001F", bitrate: 2_500_000, avc: { format: "avc" } },
      { codec: "avc1.4D4020", bitrate: 2_500_000, avc: { format: "avc" } },
      { codec: "avc1.42001F", bitrate: 2_500_000 }
    ];
  }

  return [
    { codec: "avc1.4D4028", bitrate: 4_500_000, avc: { format: "avc" } },
    { codec: "avc1.640028", bitrate: 4_500_000, avc: { format: "avc" } },
    { codec: "avc1.42E028", bitrate: 4_500_000, avc: { format: "avc" } },
    { codec: "avc1.640029", bitrate: 4_500_000, avc: { format: "avc" } },
    { codec: "avc1.4D4028", bitrate: 4_500_000 }
  ];
}

function createCanvasSurface(width: number, height: number): {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
} {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new StikSoundError("encode-failed", "2D context unavailable.");
    return { canvas, ctx };
  }
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new StikSoundError("encode-failed", "2D context unavailable.");
    return { canvas, ctx };
  }
  throw new StikSoundError("unsupported-codec", "Canvas surface is unavailable in this environment.");
}

async function decodePhotoSource(
  bytes: Uint8Array,
  format: string
): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  dispose: () => void;
}> {
  const mime = `image/${format}`;
  const blob = new Blob([bytes.slice().buffer], { type: mime });

  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(blob);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      dispose: () => bitmap.close()
    };
  }

  if (typeof Image !== "undefined" && typeof URL.createObjectURL === "function") {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.src = url;
    try {
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new StikSoundError("unsupported-image", "Status background photo failed to load."));
      });
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      dispose: () => URL.revokeObjectURL(url)
    };
  }

  throw new StikSoundError("unsupported-codec", "Image decoder is unavailable in this environment.");
}

/**
 * Prepares a reusable Status canvas background renderer from an extensible `RenderBackgroundInput`.
 * Callers only invoke `draw(ctx)` and `dispose()`, decoupling video encoding from background kind.
 */
export async function prepareStatusBackground(
  background: RenderBackgroundInput,
  width: number,
  height: number
): Promise<StatusBackgroundRenderer> {
  switch (background.kind) {
    case "photo": {
      const probed =
        background.width && background.height ? null : sniffImageHeader(background.bytes);
      const { canvas, ctx } = createCanvasSurface(width, height);
      const decoded = await decodePhotoSource(background.bytes, background.format);
      try {
        const srcW = background.width ?? decoded.width ?? probed?.width ?? width;
        const srcH = background.height ?? decoded.height ?? probed?.height ?? height;
        const fit = background.fit ?? "cover";

        ctx.fillStyle = "#000000";
        ctx.fillRect(0, 0, width, height);

        if (fit === "contain") {
          const rect = computeContainRect(srcW, srcH, width, height);
          ctx.drawImage(decoded.source, 0, 0, srcW, srcH, rect.dstX, rect.dstY, rect.dstW, rect.dstH);
        } else {
          const crop = computeCoverCrop(
            srcW,
            srcH,
            width,
            height,
            background.cropX ?? 0.5,
            background.cropY ?? 0.5
          );
          ctx.drawImage(decoded.source, crop.srcX, crop.srcY, crop.srcW, crop.srcH, 0, 0, width, height);
        }
      } finally {
        decoded.dispose();
      }

      return {
        draw(targetCtx) {
          targetCtx.drawImage(canvas, 0, 0, width, height);
        },
        dispose() {
          // OffscreenCanvas/HTMLCanvasElement is garbage-collected when dropped.
        }
      };
    }
    default: {
      const unknownKind = (background as { kind?: unknown }).kind;
      throw new StikSoundError("encode-failed", `Unsupported status background kind: ${String(unknownKind)}`);
    }
  }
}

export type StatusStickerDrawer = (
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  dx: number,
  dy: number,
  dw: number,
  dh: number
) => void;

/**
 * Draws the Status background and composites the 1:1 sticker overlay with translation and rotation.
 */
export function drawStatusCompositeFrame(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  bg: StatusBackgroundRenderer,
  drawSticker: StatusStickerDrawer,
  canvasWidth: number,
  canvasHeight: number,
  placement: StatusOverlayPlacement
): void {
  bg.draw(ctx);
  const rect = computeStatusStickerRect(canvasWidth, canvasHeight, placement);
  ctx.save();
  ctx.translate(rect.centerX, rect.centerY);
  if (rect.rotationDeg !== 0) {
    ctx.rotate((rect.rotationDeg * Math.PI) / 180);
  }
  drawSticker(ctx, -rect.size / 2, -rect.size / 2, rect.size, rect.size);
  ctx.restore();
}
