import { LIMITS, StikSoundError } from "@stiksound/core";

export type CameraFacingMode = "user" | "environment";

export interface CameraVideoRecording {
  stop(): Promise<{ bytes: Uint8Array; name: string }>;
  cancel(): void;
}

const VIDEO_MIME_CANDIDATES = [
  "video/mp4;codecs=avc1,mp4a.40.2",
  "video/mp4",
  "video/webm;codecs=vp8,opus",
  "video/webm;codecs=vp9,opus",
  "video/webm"
] as const;

function pickSupportedVideoMime(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return undefined;
  }
  return VIDEO_MIME_CANDIDATES.find((mime) => {
    try {
      return MediaRecorder.isTypeSupported(mime);
    } catch {
      return false;
    }
  });
}

function formatCaptureTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

/**
 * Maps browser camera/getUserMedia exceptions into typed StikSoundError codes.
 */
export function cameraError(err: unknown): StikSoundError {
  if (err instanceof StikSoundError) return err;
  const name = (err as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") {
    return new StikSoundError("camera-denied", "Camera permission was denied.");
  }
  return new StikSoundError(
    "camera-unavailable",
    `Camera could not start (${name ?? "unknown error"}).`
  );
}

/**
 * Opens a live camera `MediaStream` (with optional microphone audio) for sticker capture.
 */
export async function openCameraStream(options: {
  facingMode: CameraFacingMode;
  includeAudio: boolean;
}): Promise<MediaStream> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== "function"
  ) {
    throw new StikSoundError(
      "camera-unavailable",
      "Camera capture is not supported in this browser."
    );
  }

  const videoConstraints: MediaTrackConstraints = {
    facingMode: { ideal: options.facingMode },
    width: { ideal: 720 },
    height: { ideal: 720 }
  };
  const audioConstraints: boolean | MediaTrackConstraints = options.includeAudio
    ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    : false;

  try {
    return await navigator.mediaDevices.getUserMedia({
      video: videoConstraints,
      audio: audioConstraints
    });
  } catch (err) {
    // If audio track fails on a video-only device, retry video-only when requested
    const name = (err as { name?: string } | null)?.name;
    if (options.includeAudio && name === "NotFoundError") {
      try {
        return await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false
        });
      } catch (retryErr) {
        throw cameraError(retryErr);
      }
    }
    throw cameraError(err);
  }
}

/**
 * Starts recording a video sticker take from an already-open camera `MediaStream`.
 * Does NOT stop the underlying preview stream tracks so the modal controls lifecycle cleanly.
 */
export function startCameraVideoRecording(stream: MediaStream): CameraVideoRecording {
  if (typeof MediaRecorder === "undefined") {
    throw new StikSoundError(
      "camera-unavailable",
      "Video recording is not supported in this browser."
    );
  }

  let recorder: MediaRecorder;
  try {
    const mimeType = pickSupportedVideoMime();
    recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  } catch (err) {
    throw cameraError(err);
  }

  const chunks: BlobPart[] = [];
  let finished = false;
  let cancelled = false;

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  try {
    recorder.start(250);
  } catch (err) {
    throw cameraError(err);
  }

  return {
    stop(): Promise<{ bytes: Uint8Array; name: string }> {
      if (finished || cancelled) {
        return Promise.reject(new StikSoundError("camera-unavailable", "Recording already stopped."));
      }
      finished = true;

      return new Promise<{ bytes: Uint8Array; name: string }>((resolve, reject) => {
        const finalize = async () => {
          if (cancelled) return;
          try {
            const mime = (recorder.mimeType || "video/webm").toLowerCase();
            const blob = new Blob(chunks, { type: mime });
            if (blob.size === 0) {
              reject(new StikSoundError("camera-unavailable", "Empty camera recording."));
              return;
            }
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const ext = mime.includes("mp4") ? "mp4" : "webm";
            resolve({ bytes, name: `cam-${formatCaptureTimestamp()}.${ext}` });
          } catch (err) {
            reject(cameraError(err));
          }
        };

        recorder.onstop = () => {
          void finalize();
        };
        recorder.onerror = () => {
          reject(new StikSoundError("camera-unavailable", "Camera recorder error."));
        };

        try {
          if (recorder.state !== "inactive") {
            recorder.stop();
          } else {
            void finalize();
          }
        } catch (err) {
          reject(cameraError(err));
        }
      });
    },

    cancel(): void {
      cancelled = true;
      finished = true;
      recorder.onstop = null;
      recorder.onerror = null;
      try {
        if (recorder.state !== "inactive") {
          recorder.stop();
        }
      } catch {
        // Ignore stop errors on cancel
      }
    }
  };
}

/**
 * Captures a centered 1:1 512x512 PNG snapshot from a live camera `<video>` element.
 */
export async function captureCameraPhotoPng(
  videoEl: HTMLVideoElement,
  mirrored = false
): Promise<{ bytes: Uint8Array; name: string }> {
  const vw = videoEl.videoWidth;
  const vh = videoEl.videoHeight;
  if (!vw || !vh || typeof document === "undefined") {
    throw new StikSoundError("camera-unavailable", "Camera frame is not ready yet.");
  }

  const size = LIMITS.STICKER_DIMENSION_PX;
  const side = Math.min(vw, vh);
  const sx = Math.floor((vw - side) / 2);
  const sy = Math.floor((vh - side) / 2);

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new StikSoundError("camera-unavailable", "Canvas 2D context unavailable.");
  }

  if (mirrored) {
    ctx.translate(size, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(videoEl, sx, sy, side, side, 0, 0, size, size);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob || blob.size === 0) {
    throw new StikSoundError("camera-unavailable", "Could not encode camera snapshot.");
  }

  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    name: `cam-${formatCaptureTimestamp()}.png`
  };
}
