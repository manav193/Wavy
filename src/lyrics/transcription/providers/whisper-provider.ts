import type {
  TranscriptionProvider,
  TranscriptionProviderConfig,
  TranscriptionRequest,
  TranscriptionResponse,
  TranscriptionSegment,
  TranscriptionWord,
} from "../types";

export const MAX_WHISPER_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB standard Whisper API limit

export class TranscriptionError extends Error {
  readonly status?: number;
  readonly isNetworkError: boolean;

  constructor(message: string, options?: { status?: number; isNetworkError?: boolean }) {
    super(message);
    this.name = "TranscriptionError";
    this.status = options?.status;
    this.isNetworkError = options?.isNetworkError ?? false;
  }
}

export function isLocalEndpoint(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "::1" ||
      parsed.hostname === "[::1]"
    );
  } catch {
    return false;
  }
}

interface RawWhisperWord {
  word: string;
  start: number;
  end: number;
}

interface RawWhisperSegment {
  id?: number | string;
  text: string;
  start: number;
  end: number;
  words?: RawWhisperWord[];
}

interface RawWhisperVerboseJsonResponse {
  text?: string;
  language?: string;
  duration?: number;
  segments?: RawWhisperSegment[];
  words?: RawWhisperWord[];
}

export class WhisperTranscriptionProvider implements TranscriptionProvider {
  readonly id = "whisper";
  readonly name = "Whisper Speech-to-Text";
  readonly description = "OpenAI Whisper-compatible endpoint supporting multilingual song transcription and word-level timestamps.";
  readonly supportsWordTimings = true;

  get isExternal(): boolean {
    return !isLocalEndpoint(this.defaultEndpoint);
  }

  constructor(private readonly defaultEndpoint: string = "http://localhost:8080/v1/audio/transcriptions") {}

  async transcribe(
    request: TranscriptionRequest,
    config?: TranscriptionProviderConfig
  ): Promise<TranscriptionResponse> {
    const endpoint = (config?.endpointUrl || this.defaultEndpoint).trim();
    if (!endpoint) {
      throw new TranscriptionError("Transcription endpoint URL is not configured.");
    }

    // Audio size validation
    if (request.audio.size > MAX_WHISPER_AUDIO_BYTES) {
      const mb = (request.audio.size / (1024 * 1024)).toFixed(1);
      throw new TranscriptionError(
        `Audio file is ${mb} MB, exceeding the 25 MB limit for this transcription engine. Use audio extraction or a shorter track first.`
      );
    }

    if (request.audio.size === 0) {
      throw new TranscriptionError("Audio file is empty. Select a valid audio track.");
    }

    const formData = new FormData();
    const fileName = request.fileName || "audio.wav";
    formData.append("file", request.audio, fileName);
    formData.append("model", config?.model || "whisper-1");
    formData.append("response_format", "verbose_json");
    formData.append("timestamp_granularities[]", "word");
    formData.append("timestamp_granularities[]", "segment");

    if (request.language) {
      formData.append("language", request.language);
    }
    if (request.prompt) {
      formData.append("prompt", request.prompt);
    }
    if (config?.temperature !== undefined) {
      formData.append("temperature", String(config.temperature));
    }

    const headers: Record<string, string> = {};
    if (config?.apiKey && config.apiKey.trim()) {
      headers["Authorization"] = `Bearer ${config.apiKey.trim()}`;
    }

    request.onProgress?.("Uploading audio to transcription service...");

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers,
        body: formData,
        signal: request.signal,
      });
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw err;
      }
      throw new TranscriptionError(
        `Could not connect to transcription endpoint (${endpoint}). Verify server is reachable and CORS is enabled.`,
        { isNetworkError: true }
      );
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new TranscriptionError(
          "Authentication failed for transcription endpoint. Provide a valid API key or use a local server.",
          { status: response.status }
        );
      }
      if (response.status === 429) {
        throw new TranscriptionError(
          "Transcription rate limit exceeded. Please wait a moment before trying again.",
          { status: 429 }
        );
      }
      if (response.status === 413) {
        throw new TranscriptionError(
          "Audio payload was rejected as too large by the server.",
          { status: 413 }
        );
      }
      let errDetail = `HTTP ${response.status}`;
      try {
        const json = await response.json();
        if (json?.error?.message) errDetail = json.error.message;
      } catch {
        // ignore json parse errors on failed responses
      }
      throw new TranscriptionError(`Transcription failed: ${errDetail}`, { status: response.status });
    }

    request.onProgress?.("Processing recognized segments and word timings...");

    let raw: RawWhisperVerboseJsonResponse;
    try {
      raw = (await response.json()) as RawWhisperVerboseJsonResponse;
    } catch {
      throw new TranscriptionError("Transcription service returned an invalid JSON response.");
    }

    const fullText = (raw.text || "").trim();
    const rawSegments = raw.segments || [];
    const topLevelWords: TranscriptionWord[] = (raw.words || []).map((w) => ({
      word: w.word,
      startMs: Math.round(w.start * 1000),
      endMs: Math.round(w.end * 1000),
    }));

    let segments: TranscriptionSegment[] = rawSegments.map((s, idx) => {
      const segStartMs = Math.round(s.start * 1000);
      const segEndMs = Math.round(s.end * 1000);
      let words: TranscriptionWord[] = (s.words || []).map((w) => ({
        word: w.word,
        startMs: Math.round(w.start * 1000),
        endMs: Math.round(w.end * 1000),
      }));

      // OpenAI's verbose_json places word timings in top-level `raw.words` rather than inside each segment.
      if (words.length === 0 && topLevelWords.length > 0) {
        words = topLevelWords.filter((w) => {
          const midMs = (w.startMs + w.endMs) / 2;
          return midMs >= segStartMs - 50 && midMs <= segEndMs + 50;
        });
      }

      return {
        id: `seg-${s.id ?? idx}`,
        text: s.text.trim(),
        startMs: segStartMs,
        endMs: segEndMs,
        words: words.length > 0 ? words : undefined,
      };
    });

    if (segments.length === 0 && topLevelWords.length > 0) {
      segments = [{
        id: "seg-0",
        text: fullText || topLevelWords.map((w) => w.word).join(" ").trim(),
        startMs: topLevelWords[0].startMs,
        endMs: topLevelWords[topLevelWords.length - 1].endMs,
        words: topLevelWords,
      }];
    }

    const hasWordTimings = segments.some((s) => s.words && s.words.length > 0);

    return {
      providerId: this.id,
      text: fullText,
      segments,
      language: raw.language,
      durationSec: raw.duration,
      hasWordTimings,
    };
  }
}
