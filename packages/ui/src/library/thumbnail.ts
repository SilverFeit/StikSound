import type { LibraryKind, LibraryThumbnailData } from "./types";

const MAX_THUMB_EDGE = 256;
const LARGE_ANIMATED_THRESHOLD_BYTES = 512 * 1024;

function mimeForInput(kind: LibraryKind, format: string): string {
  if (kind === "video") {
    if (format === "webm") return "video/webm";
    if (format === "mov") return "video/quicktime";
    return "video/mp4";
  }
  if (format === "jpg" || format === "jpeg") return "image/jpeg";
  return `image/${format}`;
}

function fitSize(width: number, height: number, maxEdge: number): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: maxEdge, height: maxEdge };
  if (width <= maxEdge && height <= maxEdge) return { width, height };
  const scale = maxEdge / Math.max(width, height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  };
}

function encodeCanvas(canvas: HTMLCanvasElement): Promise<LibraryThumbnailData | null> {
  if (typeof canvas.toBlob !== "function") return Promise.resolve(null);
  const tryType = (mime: string, quality: number): Promise<LibraryThumbnailData | null> =>
    new Promise((resolve) => {
      canvas.toBlob(
        async (blob) => {
          if (!blob || blob.size === 0) {
            resolve(null);
            return;
          }
          try {
            const bytes = new Uint8Array(await blob.arrayBuffer());
            resolve(bytes.byteLength > 0 ? { bytes, mime: blob.type || mime } : null);
          } catch {
            resolve(null);
          }
        },
        mime,
        quality
      );
    });

  return tryType("image/webp", 0.78).then((webp) => {
    if (webp && webp.mime === "image/webp") return webp;
    return tryType("image/jpeg", 0.8);
  });
}

async function generateImageThumbnail(
  bytes: Uint8Array,
  format: string
): Promise<LibraryThumbnailData | null> {
  if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return null;
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  const url = URL.createObjectURL(new Blob([copy], { type: mimeForInput("image", format) }));
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("thumb-image-decode-failed"));
      el.src = url;
    });
    const target = fitSize(img.naturalWidth || img.width, img.naturalHeight || img.height, MAX_THUMB_EDGE);
    const canvas = document.createElement("canvas");
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, target.width, target.height);
    const thumb = await encodeCanvas(canvas);
    if (!thumb || thumb.bytes.byteLength >= bytes.byteLength) {
      return null;
    }
    return thumb;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function generateVideoThumbnail(
  bytes: Uint8Array,
  format: string
): Promise<LibraryThumbnailData | null> {
  if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return null;
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  const url = URL.createObjectURL(new Blob([copy], { type: mimeForInput("video", format) }));
  try {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = url;

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("thumb-video-timeout")), 2500);
      const done = () => {
        window.clearTimeout(timer);
        resolve();
      };
      const fail = () => {
        window.clearTimeout(timer);
        reject(new Error("thumb-video-failed"));
      };
      video.onloadeddata = () => {
        if (video.readyState >= 2 && video.videoWidth > 0) {
          done();
        }
      };
      video.onseeked = done;
      video.onerror = fail;
      video.onloadedmetadata = () => {
        try {
          const seekTo = Number.isFinite(video.duration) && video.duration > 0.2 ? 0.1 : 0;
          video.currentTime = seekTo;
        } catch {
          if (video.videoWidth > 0) done();
        }
      };
    });

    if (video.videoWidth <= 0 || video.videoHeight <= 0) return null;
    const target = fitSize(video.videoWidth, video.videoHeight, MAX_THUMB_EDGE);
    const canvas = document.createElement("canvas");
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, target.width, target.height);
    return await encodeCanvas(canvas);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Generates a lightweight <=256px thumbnail for images, videos, and large GIFs.
 * Returns null gracefully in headless/jsdom environments or when decoding is unsupported.
 */
export async function generateLibraryThumbnail(
  bytes: Uint8Array,
  kind: LibraryKind,
  format: string,
  animated = false
): Promise<LibraryThumbnailData | null> {
  if (kind === "audio" || bytes.byteLength === 0) return null;
  if (kind === "video") {
    return generateVideoThumbnail(bytes, format);
  }
  // Keep small animated stickers (<= 512 KiB) playing natively; downscale large ones or still images.
  if ((kind === "gif" || animated) && bytes.byteLength <= LARGE_ANIMATED_THRESHOLD_BYTES) {
    return null;
  }
  return generateImageThumbnail(bytes, format);
}
