import { LIMITS, StikSoundError } from "@stiksound/core";
import { encodeWavBytes, resampleMonoLinear } from "./audio-utils";

export interface MicrophoneRecording {
  stop(): Promise<{ bytes: Uint8Array; name: string }>;
  cancel(): void;
}

const MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus"
] as const;

function pickSupportedAudioMime(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return undefined;
  }
  return MIME_CANDIDATES.find((mime) => {
    try {
      return MediaRecorder.isTypeSupported(mime);
    } catch {
      return false;
    }
  });
}

function formatRecordingTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

/**
 * Maps browser/WebView microphone exceptions into typed StikSoundError codes.
 */
export function microphoneError(err: unknown): StikSoundError {
  if (err instanceof StikSoundError) return err;
  const name = (err as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") {
    return new StikSoundError("microphone-denied", "Microphone permission was denied.");
  }
  return new StikSoundError(
    "microphone-unavailable",
    `Microphone could not start (${name ?? "unknown error"}).`
  );
}

/**
 * Decodes a recorded audio Blob via Web Audio API, mixes channels to mono,
 * resamples to 48 kHz, and encodes a standard 16-bit PCM WAV file.
 */
export async function recordedBlobToWav(blob: Blob): Promise<Uint8Array> {
  if (!blob || blob.size === 0) {
    throw new StikSoundError("microphone-unavailable", "Nothing was recorded.");
  }

  const AudioCtx =
    globalThis.AudioContext ??
    (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new StikSoundError("microphone-unavailable", "AudioContext is unavailable.");
  }

  const ctx = new AudioCtx();
  try {
    const raw = await blob.arrayBuffer();
    let decoded: AudioBuffer;
    try {
      decoded = await ctx.decodeAudioData(raw.slice(0));
    } catch {
      throw new StikSoundError("unsupported-audio", "The recorded audio could not be decoded.");
    }

    const length = decoded.length;
    const channels = Math.max(1, decoded.numberOfChannels);
    if (length === 0) {
      throw new StikSoundError("microphone-unavailable", "Nothing was recorded.");
    }

    const mono = new Float32Array(length);
    for (let c = 0; c < channels; c++) {
      const ch = decoded.getChannelData(c);
      for (let i = 0; i < length; i++) {
        mono[i] = (mono[i] ?? 0) + (ch[i] ?? 0) / channels;
      }
    }

    const targetRate = LIMITS.OPUS_SAMPLE_RATE;
    const resampled =
      decoded.sampleRate === targetRate
        ? mono
        : resampleMonoLinear(mono, decoded.sampleRate, targetRate);
    const durationMs = Math.round((resampled.length / targetRate) * 1000);

    return encodeWavBytes({
      sampleRate: 48000,
      channels: 1,
      samples: resampled,
      durationMs
    });
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

/**
 * Starts an audio-only microphone recording session.
 * The caller is responsible for enforcing `LIMITS.MAX_RECORDING_MS` (30 s).
 */
export async function startMicrophoneRecording(): Promise<MicrophoneRecording> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== "function" ||
    typeof MediaRecorder === "undefined"
  ) {
    throw new StikSoundError(
      "microphone-unavailable",
      "Microphone recording is not supported in this browser."
    );
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });
  } catch (err) {
    throw microphoneError(err);
  }

  const releaseTracks = () => {
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // Ignore already-stopped tracks
      }
    }
  };

  let recorder: MediaRecorder;
  try {
    const mimeType = pickSupportedAudioMime();
    recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  } catch (err) {
    releaseTracks();
    throw microphoneError(err);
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
    releaseTracks();
    throw microphoneError(err);
  }

  return {
    stop(): Promise<{ bytes: Uint8Array; name: string }> {
      if (finished || cancelled) {
        releaseTracks();
        return Promise.reject(new StikSoundError("microphone-unavailable", "Recording already stopped."));
      }
      finished = true;

      return new Promise<{ bytes: Uint8Array; name: string }>((resolve, reject) => {
        const finalize = async () => {
          releaseTracks();
          if (cancelled) return;
          try {
            const type = recorder.mimeType || "audio/webm";
            const blob = new Blob(chunks, { type });
            const bytes = await recordedBlobToWav(blob);
            resolve({ bytes, name: `mic-${formatRecordingTimestamp()}.wav` });
          } catch (err) {
            reject(err instanceof StikSoundError ? err : microphoneError(err));
          }
        };

        recorder.onstop = () => {
          void finalize();
        };
        recorder.onerror = () => {
          releaseTracks();
          reject(new StikSoundError("microphone-unavailable", "MediaRecorder error during capture."));
        };

        try {
          if (recorder.state !== "inactive") {
            recorder.stop();
          } else {
            void finalize();
          }
        } catch (err) {
          releaseTracks();
          reject(microphoneError(err));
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
        // Ignore stop error on cancel
      }
      releaseTracks();
    }
  };
}
