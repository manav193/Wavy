export interface NimoAssistResult {
  text: string;
  source: "nimo";
  draft: true;
}

export class NimoClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NimoClientError";
  }
}

function extractText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const record = payload as Record<string, unknown>;
  for (const key of ["text", "response", "message", "answer", "content"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  if (record.data && typeof record.data === "object") return extractText(record.data);
  return "";
}

/**
 * Uses the verified NIMO-CORE chat contract as optional text assistance only.
 * This adapter does not transcribe audio or claim to produce verified timestamps.
 */
export async function assistWithLyrics(input: string, signal?: AbortSignal): Promise<NimoAssistResult> {
  const base = import.meta.env.VITE_NIMO_API_BASE_URL?.trim().replace(/\/$/, "");
  if (!base) {
    throw new NimoClientError("NIMO is not configured. Set VITE_NIMO_API_BASE_URL to your NIMO-CORE base URL.");
  }
  if (!input.trim()) throw new NimoClientError("Add or import lyrics before asking NIMO for help.");
  if (input.length > 6000) throw new NimoClientError("Lyrics input is too large for this assist request (maximum 6,000 characters).");

  let response: Response;
  try {
    const timeoutSignal = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(15_000) : undefined;
    response = await fetch(`${base}/api/nimo/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: [
          "You are assisting the Wavy lyrics editor.",
          "Only reformat the user-provided lyrics into clear line breaks.",
          "Preserve supplied words and language. Do not invent missing lyrics or timestamps and do not claim official accuracy.",
          "Return only the reformatted lyric text, without a preamble.",
          "",
          "User-provided lyrics:",
          input,
        ].join("\n"),
        context: { application: "wavy", task: "lyric-formatting", output: "plain-text-draft" },
      }),
      signal: signal ?? timeoutSignal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new NimoClientError("NIMO request timed out. Check the service and try again.");
    }
    throw new NimoClientError("Could not reach NIMO-CORE. Check the base URL, CORS policy, and service health.");
  }

  if (!response.ok) {
    if (response.status === 429) throw new NimoClientError("NIMO rate limit reached. Wait a moment and try again.");
    if (response.status === 401 || response.status === 403) throw new NimoClientError("NIMO rejected this request. Check service access configuration.");
    throw new NimoClientError(`NIMO-CORE returned HTTP ${response.status}. Check its logs and try again.`);
  }

  let payload: unknown;
  try { payload = await response.json(); } catch {
    throw new NimoClientError("NIMO returned an invalid JSON response.");
  }
  const text = extractText(payload);
  if (!text) throw new NimoClientError("NIMO returned no readable text. Your original lyrics were not changed.");
  return { text, source: "nimo", draft: true };
}

export interface NimoTranscribeOptions {
  baseUrl?: string;
  fileName?: string;
  language?: string;
  prompt?: string;
  signal?: AbortSignal;
  onProgress?: (step: string, percent?: number) => void;
}

export interface NimoTranscribeSegment {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  words?: Array<{
    word: string;
    startMs: number;
    endMs: number;
  }>;
}

export interface NimoTranscribeResult {
  provider: "nimo-core";
  engine?: string;
  hasWordTimings: boolean;
  language?: string;
  durationSec?: number;
  text: string;
  segments: NimoTranscribeSegment[];
}

/**
 * Transcribes audio through the dedicated NIMO-CORE /api/nimo/transcribe endpoint.
 * Reuses server-configured OpenRouter or Whisper credentials without requiring
 * client-side secrets.
 */
export async function transcribeWithNimo(
  audio: Blob | File,
  options?: NimoTranscribeOptions
): Promise<NimoTranscribeResult> {
  const base = (options?.baseUrl || import.meta.env.VITE_NIMO_API_BASE_URL || "http://localhost:8787")
    .trim()
    .replace(/\/$/, "");

  if (!base) {
    throw new NimoClientError("NIMO CORE base URL is not configured. Set VITE_NIMO_API_BASE_URL or specify a backend URL.");
  }

  if (audio.size === 0) {
    throw new NimoClientError("Audio file is empty. Provide a valid audio track.");
  }

  if (audio.size > 25 * 1024 * 1024) {
    const mb = (audio.size / (1024 * 1024)).toFixed(1);
    throw new NimoClientError(`Audio file is ${mb} MB, exceeding the 25 MB limit for NIMO CORE transcription.`);
  }

  options?.onProgress?.("Uploading audio to NIMO CORE backend…", 20);

  const formData = new FormData();
  formData.append("file", audio, options?.fileName || "audio.wav");
  if (options?.language) formData.append("language", options.language);
  if (options?.prompt) formData.append("prompt", options.prompt);

  let response: Response;
  try {
    response = await fetch(`${base}/api/nimo/transcribe`, {
      method: "POST",
      body: formData,
      signal: options?.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new NimoClientError(`Could not reach NIMO CORE at ${base}. Check that the backend server is running and CORS is enabled.`);
  }

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errPayload = await response.json();
      if (errPayload?.error) detail = errPayload.error;
    } catch {
      // Ignore json parse error
    }

    if (response.status === 413) throw new NimoClientError("Audio payload too large for NIMO CORE (max 25 MB).");
    if (response.status === 415) throw new NimoClientError("Audio format not supported by NIMO CORE.");
    if (response.status === 429) throw new NimoClientError("NIMO CORE rate limit reached. Please wait a moment and try again.");
    if (response.status === 503) {
      throw new NimoClientError(
        `NIMO CORE transcription is not ready: ${detail}. Set OPENROUTER_API_KEY with an audio model or WHISPER_API_URL on the server.`
      );
    }
    throw new NimoClientError(`NIMO CORE transcription failed: ${detail}`);
  }

  options?.onProgress?.("Processing recognized segments and timestamps…", 80);

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new NimoClientError("NIMO CORE returned an invalid JSON response.");
  }

  const record = (result && typeof result === "object" ? result : {}) as Record<string, unknown>;
  const rawSegments = Array.isArray(record.segments) ? record.segments : [];

  const segments: NimoTranscribeSegment[] = rawSegments.map((s, idx) => {
    const seg = s as Record<string, unknown>;
    const rawWords = Array.isArray(seg.words) ? seg.words : undefined;
    const words = rawWords?.map((w) => {
      const wordObj = w as Record<string, unknown>;
      return {
        word: String(wordObj.word || "").trim(),
        startMs: Number(wordObj.startMs || 0),
        endMs: Number(wordObj.endMs || 0),
      };
    }).filter((w) => Boolean(w.word));

    return {
      id: String(seg.id || `seg-${idx}`),
      text: String(seg.text || "").trim(),
      startMs: Math.max(0, Math.round(Number(seg.startMs || 0))),
      endMs: Math.max(0, Math.round(Number(seg.endMs || 0))),
      words: words && words.length > 0 ? words : undefined,
    };
  }).filter((s) => Boolean(s.text));

  const hasWordTimings = Boolean(record.hasWordTimings) && segments.some((s) => s.words && s.words.length > 0);

  return {
    provider: "nimo-core",
    engine: typeof record.engine === "string" ? record.engine : undefined,
    hasWordTimings,
    language: typeof record.language === "string" ? record.language : undefined,
    durationSec: typeof record.durationSec === "number" ? record.durationSec : undefined,
    text: String(record.text || segments.map((s) => s.text).join("\n")),
    segments,
  };
}
