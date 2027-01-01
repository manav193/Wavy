export const MAX_EXTRACTION_BYTES = 200 * 1024 * 1024;

export type ExtractionFormat = "wav" | "mp3";

const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov", "m4v", "mkv", "avi"]);

export function getFileExtension(fileName: string): string {
  const match = /\.([^.]+)$/.exec(fileName);
  return match?.[1]?.toLowerCase() ?? "";
}

export function isSupportedVideoFile(file: Pick<File, "name" | "type">): boolean {
  return file.type.startsWith("video/") || VIDEO_EXTENSIONS.has(getFileExtension(file.name));
}

export function getExtractionInputName(fileName: string): string {
  const extension = getFileExtension(fileName);
  return VIDEO_EXTENSIONS.has(extension) ? `source.${extension}` : "source.media";
}

export function getExtractionOutputName(fileName: string, format: ExtractionFormat): string {
  const baseName = fileName.replace(/\.[^.]+$/, "").trim() || "wavy-extracted-audio";
  return `${baseName}.${format}`;
}

export function getExtractionMimeType(format: ExtractionFormat): "audio/wav" | "audio/mpeg" {
  return format === "wav" ? "audio/wav" : "audio/mpeg";
}

export function getErrorMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message) return cause.message;
  if (typeof cause === "string" && cause.trim()) return cause;
  if (cause && typeof cause === "object") {
    const record = cause as Record<string, unknown>;
    if (typeof record.message === "string" && record.message.trim()) return record.message;
    try {
      const serialized = JSON.stringify(cause);
      if (serialized && serialized !== "{}") return serialized;
    } catch {
      // Fall through to a safe generic message for circular error objects.
    }
  }
  return "Unexpected conversion error.";
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "Unknown size";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const CORE_BASE_URL = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm";

export async function prepareAudioForTranscription(
  file: File,
  options?: {
    onProgress?: (ratio: number, status: string) => void;
    signal?: AbortSignal;
  }
): Promise<{ audioBlob: Blob; fileName: string }> {
  if (!isSupportedVideoFile(file)) {
    return { audioBlob: file, fileName: file.name };
  }

  if (file.size > MAX_EXTRACTION_BYTES) {
    throw new Error(
      `This file is ${formatBytes(file.size)}. The in-browser extraction limit is ${formatBytes(MAX_EXTRACTION_BYTES)} to reduce memory failures.`
    );
  }

  if (options?.signal?.aborted) {
    throw new DOMException("Audio preparation cancelled.", "AbortError");
  }

  options?.onProgress?.(0.1, "Loading WebAssembly audio extractor…");
  const { FFmpeg } = await import("@ffmpeg/ffmpeg");
  const { fetchFile, toBlobURL } = await import("@ffmpeg/util");

  const ffmpeg = new FFmpeg();
  let coreURL = "";
  let wasmURL = "";

  const handleAbort = () => {
    try { ffmpeg.terminate(); } catch { /* ignore */ }
  };
  options?.signal?.addEventListener("abort", handleAbort, { once: true });

  try {
    if (options?.signal?.aborted) {
      throw new DOMException("Audio preparation cancelled.", "AbortError");
    }

    coreURL = await toBlobURL(`${CORE_BASE_URL}/ffmpeg-core.js`, "text/javascript");
    wasmURL = await toBlobURL(`${CORE_BASE_URL}/ffmpeg-core.wasm`, "application/wasm");

    await ffmpeg.load({ coreURL, wasmURL });
    if (options?.signal?.aborted) {
      throw new DOMException("Audio preparation cancelled.", "AbortError");
    }

    options?.onProgress?.(0.3, "Decoding source media…");
    const inputName = getExtractionInputName(file.name);
    await ffmpeg.writeFile(inputName, await fetchFile(file));

    ffmpeg.on("progress", ({ progress }) => {
      if (Number.isFinite(progress)) {
        options?.onProgress?.(0.3 + progress * 0.6, "Extracting audio track…");
      }
    });

    const exitCode = await ffmpeg.exec([
      "-i", inputName,
      "-map", "0:a:0",
      "-vn",
      "-c:a", "pcm_s16le",
      "-ar", "16000",
      "-ac", "1",
      "-f", "wav",
      "output.wav",
    ]);

    if (exitCode !== 0) {
      throw new Error("Could not extract audio track from video. Video may have no audio.");
    }

    const result = await ffmpeg.readFile("output.wav");
    if (typeof result === "string" || result.byteLength === 0) {
      throw new Error("Could not extract audio track from video. Video may have no audio.");
    }
    const blob = new Blob([new Uint8Array(result).buffer as ArrayBuffer], { type: "audio/wav" });
    const baseName = file.name.replace(/\.[^.]+$/, "");
    return { audioBlob: blob, fileName: `${baseName}.wav` };
  } finally {
    options?.signal?.removeEventListener("abort", handleAbort);
    try { ffmpeg.terminate(); } catch { /* ignore */ }
    if (coreURL) URL.revokeObjectURL(coreURL);
    if (wasmURL) URL.revokeObjectURL(wasmURL);
  }
}
