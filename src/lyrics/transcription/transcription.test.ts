import { describe, expect, it, vi } from "vitest";
import {
  WhisperTranscriptionProvider,
  isLocalEndpoint,
} from "./providers/whisper-provider";
import { MockTranscriptionProvider } from "./providers/mock-provider";
import { getTranscriptionProvider, listTranscriptionProviders } from "./registry";

describe("WhisperTranscriptionProvider", () => {
  it("correctly identifies local vs external endpoints", () => {
    expect(isLocalEndpoint("http://localhost:8080/v1/audio/transcriptions")).toBe(true);
    expect(isLocalEndpoint("http://127.0.0.1:8000/transcribe")).toBe(true);
    expect(isLocalEndpoint("https://api.openai.com/v1/audio/transcriptions")).toBe(false);
    expect(isLocalEndpoint("https://my-backend-proxy.internal/api/transcribe")).toBe(false);
    expect(isLocalEndpoint("invalid-url")).toBe(false);
  });

  it("rejects files exceeding 25 MB limit", async () => {
    const provider = new WhisperTranscriptionProvider();
    const oversizedBlob = new Blob([new Uint8Array(26 * 1024 * 1024)]);

    await expect(
      provider.transcribe({
        audio: oversizedBlob,
        fileName: "large.wav",
      })
    ).rejects.toThrow("exceeding the 25 MB limit");
  });

  it("rejects empty audio files", async () => {
    const provider = new WhisperTranscriptionProvider();
    const emptyBlob = new Blob([]);

    await expect(
      provider.transcribe({
        audio: emptyBlob,
        fileName: "empty.wav",
      })
    ).rejects.toThrow("Audio file is empty");
  });

  it("successfully parses verbose_json response with segments and word timings", async () => {
    const mockVerboseJson = {
      text: "Hello world this is Wavy",
      language: "en",
      duration: 3.5,
      segments: [
        {
          id: 0,
          text: "Hello world",
          start: 0.5,
          end: 1.8,
          words: [
            { word: "Hello", start: 0.5, end: 1.0 },
            { word: "world", start: 1.1, end: 1.8 },
          ],
        },
        {
          id: 1,
          text: "this is Wavy",
          start: 2.0,
          end: 3.5,
          words: [
            { word: "this", start: 2.0, end: 2.4 },
            { word: "is", start: 2.5, end: 2.8 },
            { word: "Wavy", start: 2.9, end: 3.5 },
          ],
        },
      ],
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue(mockVerboseJson),
    });
    vi.stubGlobal("fetch", fetchMock);

    const provider = new WhisperTranscriptionProvider("http://localhost:8080/v1/audio/transcriptions");
    const blob = new Blob(["audio-bytes"], { type: "audio/wav" });

    const result = await provider.transcribe(
      {
        audio: blob,
        fileName: "test.wav",
      },
      { apiKey: "test-key" }
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8080/v1/audio/transcriptions",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer test-key",
        }),
      })
    );

    expect(result.text).toBe("Hello world this is Wavy");
    expect(result.hasWordTimings).toBe(true);
    expect(result.segments).toHaveLength(2);
    expect(result.segments[0].startMs).toBe(500);
    expect(result.segments[0].endMs).toBe(1800);
    expect(result.segments[0].words).toHaveLength(2);
    expect(result.segments[0].words?.[0]).toEqual({
      word: "Hello",
      startMs: 500,
      endMs: 1000,
    });

    vi.unstubAllGlobals();
  });

  it("maps top-level words from OpenAI verbose_json into segments", async () => {
    const mockVerboseJson = {
      text: "Hello world this is Wavy",
      language: "en",
      duration: 3.5,
      segments: [
        { id: 0, text: "Hello world", start: 0.5, end: 1.8 },
        { id: 1, text: "this is Wavy", start: 2.0, end: 3.5 },
      ],
      words: [
        { word: "Hello", start: 0.5, end: 1.0 },
        { word: "world", start: 1.1, end: 1.8 },
        { word: "this", start: 2.0, end: 2.4 },
        { word: "is", start: 2.5, end: 2.8 },
        { word: "Wavy", start: 2.9, end: 3.5 },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue(mockVerboseJson),
      })
    );

    const provider = new WhisperTranscriptionProvider("http://localhost:8080/v1/audio/transcriptions");
    const result = await provider.transcribe({
      audio: new Blob(["audio-bytes"], { type: "audio/wav" }),
      fileName: "test.wav",
    });

    expect(result.hasWordTimings).toBe(true);
    expect(result.segments[0].words?.map((w) => w.word)).toEqual(["Hello", "world"]);
    expect(result.segments[1].words?.map((w) => w.word)).toEqual(["this", "is", "Wavy"]);

    vi.unstubAllGlobals();
  });

  it("handles 401 authentication errors gracefully", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
      })
    );

    const provider = new WhisperTranscriptionProvider();
    const blob = new Blob(["audio-bytes"], { type: "audio/wav" });

    await expect(
      provider.transcribe({
        audio: blob,
        fileName: "test.wav",
      })
    ).rejects.toThrow("Authentication failed");

    vi.unstubAllGlobals();
  });

  it("handles 429 rate limit errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
      })
    );

    const provider = new WhisperTranscriptionProvider();
    const blob = new Blob(["audio-bytes"], { type: "audio/wav" });

    await expect(
      provider.transcribe({
        audio: blob,
        fileName: "test.wav",
      })
    ).rejects.toThrow("rate limit exceeded");

    vi.unstubAllGlobals();
  });

  it("handles network failure cleanly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("Failed to fetch"))
    );

    const provider = new WhisperTranscriptionProvider();
    const blob = new Blob(["audio-bytes"], { type: "audio/wav" });

    await expect(
      provider.transcribe({
        audio: blob,
        fileName: "test.wav",
      })
    ).rejects.toThrow("Could not connect to transcription endpoint");

    vi.unstubAllGlobals();
  });
});

describe("MockTranscriptionProvider", () => {
  it("generates realistic simulated segments with valid word timings", async () => {
    const provider = new MockTranscriptionProvider();
    const blob = new Blob(["dummy-audio"]);

    const result = await provider.transcribe({
      audio: blob,
      fileName: "song.mp3",
    });

    expect(result.segments.length).toBeGreaterThan(0);
    expect(result.hasWordTimings).toBe(true);
    for (const seg of result.segments) {
      expect(seg.words?.length).toBeGreaterThan(0);
      for (const w of seg.words || []) {
        expect(w.endMs).toBeGreaterThan(w.startMs);
      }
    }
  });

  it("can be cancelled using AbortSignal", async () => {
    const provider = new MockTranscriptionProvider();
    const blob = new Blob(["dummy-audio"]);
    const controller = new AbortController();

    const promise = provider.transcribe({
      audio: blob,
      fileName: "song.mp3",
      signal: controller.signal,
    });

    controller.abort();

    await expect(promise).rejects.toThrow();
  });
});

describe("Transcription Registry", () => {
  it("provides available providers", () => {
    const list = listTranscriptionProviders();
    expect(list.some((p) => p.id === "whisper")).toBe(true);
    expect(list.some((p) => p.id === "mock")).toBe(true);
    expect(getTranscriptionProvider("whisper")).toBeDefined();
    expect(getTranscriptionProvider("mock")).toBeDefined();
    expect(getTranscriptionProvider("non-existent")).toBeUndefined();
  });
});
