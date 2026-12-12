import { describe, expect, it, vi } from "vitest";
import {
  transcribeWithNimo,
} from "./nimo-client";
import { NimoTranscriptionProvider } from "../lyrics/transcription/providers/nimo-provider";

describe("NIMO client - transcribeWithNimo", () => {
  it("rejects empty audio files with 0 bytes", async () => {
    const emptyBlob = new Blob([]);
    await expect(
      transcribeWithNimo(emptyBlob, { baseUrl: "http://localhost:8787" })
    ).rejects.toThrow("Audio file is empty");
  });

  it("rejects oversized audio files exceeding 25 MB", async () => {
    const bigBlob = new Blob([new Uint8Array(26 * 1024 * 1024)]);
    await expect(
      transcribeWithNimo(bigBlob, { baseUrl: "http://localhost:8787" })
    ).rejects.toThrow("exceeding the 25 MB limit");
  });

  it("sends audio to /api/nimo/transcribe and parses structured segments", async () => {
    const mockResponse = {
      success: true,
      provider: "nimo-core",
      engine: "openrouter",
      hasWordTimings: false,
      language: "en",
      durationSec: 10,
      text: "Line one\nLine two",
      segments: [
        { id: "s1", text: "Line one", startMs: 1000, endMs: 3000 },
        { id: "s2", text: "Line two", startMs: 3500, endMs: 6000 },
      ],
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue(mockResponse),
    });
    vi.stubGlobal("fetch", fetchMock);

    const blob = new Blob(["mock-wav-bytes"], { type: "audio/wav" });
    const result = await transcribeWithNimo(blob, {
      baseUrl: "http://localhost:8787",
      fileName: "song.wav",
      language: "en",
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8787/api/nimo/transcribe",
      expect.objectContaining({
        method: "POST",
        body: expect.any(FormData),
      })
    );

    expect(result.provider).toBe("nimo-core");
    expect(result.hasWordTimings).toBe(false);
    expect(result.segments).toHaveLength(2);
    expect(result.segments[0].text).toBe("Line one");
    expect(result.segments[0].startMs).toBe(1000);

    vi.unstubAllGlobals();
  });

  it("handles 503 Provider Not Configured error with clear guidance", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        json: vi.fn().mockResolvedValue({
          error: "No transcription provider configured on NIMO CORE",
        }),
      })
    );

    const blob = new Blob(["mock-wav-bytes"], { type: "audio/wav" });
    await expect(
      transcribeWithNimo(blob, { baseUrl: "http://localhost:8787" })
    ).rejects.toThrow(/NIMO CORE transcription is not ready/);

    vi.unstubAllGlobals();
  });

  it("handles 429 rate limit error cleanly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        json: vi.fn().mockResolvedValue({ error: "Rate limit reached" }),
      })
    );

    const blob = new Blob(["mock-wav-bytes"], { type: "audio/wav" });
    await expect(
      transcribeWithNimo(blob, { baseUrl: "http://localhost:8787" })
    ).rejects.toThrow(/rate limit reached/i);

    vi.unstubAllGlobals();
  });

  it("handles network unreachable error cleanly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("Failed to fetch"))
    );

    const blob = new Blob(["mock-wav-bytes"], { type: "audio/wav" });
    await expect(
      transcribeWithNimo(blob, { baseUrl: "http://localhost:8787" })
    ).rejects.toThrow(/Could not reach NIMO CORE/);

    vi.unstubAllGlobals();
  });
});

describe("NimoTranscriptionProvider", () => {
  it("integrates with transcription provider interface without requiring client API key", async () => {
    const mockResponse = {
      success: true,
      provider: "nimo-core",
      engine: "whisper",
      hasWordTimings: true,
      text: "Singing words",
      segments: [
        {
          id: "s1",
          text: "Singing words",
          startMs: 500,
          endMs: 2500,
          words: [
            { word: "Singing", startMs: 500, endMs: 1400 },
            { word: "words", startMs: 1500, endMs: 2500 },
          ],
        },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue(mockResponse),
      })
    );

    const provider = new NimoTranscriptionProvider("http://localhost:8787");
    expect(provider.id).toBe("nimo");
    expect(provider.isExternal).toBe(false);

    const blob = new Blob(["audio-bytes"], { type: "audio/wav" });
    const response = await provider.transcribe({
      audio: blob,
      fileName: "song.wav",
    });

    expect(response.providerId).toBe("nimo");
    expect(response.hasWordTimings).toBe(true);
    expect(response.segments[0].words).toHaveLength(2);

    vi.unstubAllGlobals();
  });
});
