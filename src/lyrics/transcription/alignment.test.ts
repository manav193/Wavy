import { describe, expect, it } from "vitest";
import { alignSegmentWords, alignTranscriptionToLyricLines } from "./alignment";
import { hasVerifiedWordTimings } from "../word-timing";
import type { TranscriptionResponse, TranscriptionSegment } from "./types";

describe("transcription alignment - alignSegmentWords", () => {
  it("returns unassigned words with startMs = -1 when no word timestamps are provided", () => {
    const segment: TranscriptionSegment = {
      id: "seg-1",
      text: "Hello beautiful world",
      startMs: 1000,
      endMs: 3000,
    };

    const words = alignSegmentWords(segment, "line-1");
    expect(words).toHaveLength(3);
    expect(words.map((w) => w.text)).toEqual(["Hello", "beautiful", "world"]);
    expect(words.every((w) => w.startMs === -1 && w.endMs === -1)).toBe(true);
  });

  it("aligns words with verified timestamps when provided by the engine", () => {
    const segment: TranscriptionSegment = {
      id: "seg-1",
      text: "Never let you down",
      startMs: 2000,
      endMs: 4000,
      words: [
        { word: "Never", startMs: 2000, endMs: 2400 },
        { word: "let", startMs: 2450, endMs: 2700 },
        { word: "you", startMs: 2750, endMs: 3100 },
        { word: "down", startMs: 3150, endMs: 3900 },
      ],
    };

    const words = alignSegmentWords(segment, "line-1");
    expect(words).toHaveLength(4);
    expect(words[0].startMs).toBe(2000);
    expect(words[0].endMs).toBe(2400);
    expect(words[3].startMs).toBe(3150);
    expect(words[3].endMs).toBe(3900);
    expect(words.every((w) => w.startMs >= 0 && w.endMs >= w.startMs)).toBe(true);
  });

  it("safely corrects overlapping or backward word timestamps", () => {
    const segment: TranscriptionSegment = {
      id: "seg-overlap",
      text: "One two three",
      startMs: 1000,
      endMs: 3000,
      words: [
        { word: "One", startMs: 1000, endMs: 1800 },
        // "two" starts before "One" ends
        { word: "two", startMs: 1500, endMs: 1400 }, // also invalid endMs < startMs
        { word: "three", startMs: 1600, endMs: 2500 },
      ],
    };

    const words = alignSegmentWords(segment, "line-1");
    expect(words).toHaveLength(3);
    for (let i = 0; i < words.length; i++) {
      expect(words[i].endMs).toBeGreaterThan(words[i].startMs);
      if (i > 0) {
        expect(words[i].startMs).toBeGreaterThanOrEqual(words[i - 1].endMs);
      }
    }
  });
});

describe("transcription alignment - alignTranscriptionToLyricLines", () => {
  it("converts multi-segment response with word timings into verified LyricLines", () => {
    const response: TranscriptionResponse = {
      providerId: "test-provider",
      text: "Line one\nLine two",
      hasWordTimings: true,
      segments: [
        {
          id: "seg-1",
          text: "Line one",
          startMs: 1000,
          endMs: 2500,
          words: [
            { word: "Line", startMs: 1000, endMs: 1600 },
            { word: "one", startMs: 1700, endMs: 2400 },
          ],
        },
        {
          id: "seg-2",
          text: "Line two",
          startMs: 3000,
          endMs: 4500,
          words: [
            { word: "Line", startMs: 3000, endMs: 3600 },
            { word: "two", startMs: 3700, endMs: 4400 },
          ],
        },
      ],
    };

    const lines = alignTranscriptionToLyricLines(response);
    expect(lines).toHaveLength(2);
    expect(lines[0].startMs).toBe(1000);
    expect(lines[0].text).toBe("Line one");
    expect(hasVerifiedWordTimings(lines[0])).toBe(true);

    expect(lines[1].startMs).toBe(3000);
    expect(lines[1].text).toBe("Line two");
    expect(hasVerifiedWordTimings(lines[1])).toBe(true);
  });

  it("handles responses without word timings by leaving words unverified (estimated)", () => {
    const response: TranscriptionResponse = {
      providerId: "line-only-provider",
      text: "Line without word timestamps",
      hasWordTimings: false,
      segments: [
        {
          id: "seg-1",
          text: "Line without word timestamps",
          startMs: 1500,
          endMs: 3500,
        },
      ],
    };

    const lines = alignTranscriptionToLyricLines(response);
    expect(lines).toHaveLength(1);
    expect(lines[0].startMs).toBe(1500);
    // Words are present as tokens, but without timestamps, so hasVerifiedWordTimings must be false
    expect(hasVerifiedWordTimings(lines[0])).toBe(false);
  });

  it("preserves multilingual lyrics and CJK text", () => {
    const response: TranscriptionResponse = {
      providerId: "multilingual-provider",
      text: "こんにちは世界\nDespacito quiero respirar tu cuello",
      hasWordTimings: false,
      segments: [
        { id: "s1", text: "こんにちは世界", startMs: 500, endMs: 2000 },
        { id: "s2", text: "Despacito quiero respirar tu cuello", startMs: 2200, endMs: 5000 },
      ],
    };

    const lines = alignTranscriptionToLyricLines(response);
    expect(lines).toHaveLength(2);
    expect(lines[0].text).toBe("こんにちは世界");
    expect(lines[1].text).toBe("Despacito quiero respirar tu cuello");
  });

  it("handles text-only fallback when no segments are available", () => {
    const response: TranscriptionResponse = {
      providerId: "raw-text",
      text: "First raw line\nSecond raw line",
      hasWordTimings: false,
      segments: [],
    };

    const lines = alignTranscriptionToLyricLines(response);
    expect(lines).toHaveLength(2);
    expect(lines[0].text).toBe("First raw line");
    expect(lines[0].startMs).toBe(-1);
    expect(lines[1].text).toBe("Second raw line");
  });
});
