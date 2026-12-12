import { describe, expect, it } from "vitest";
import {
  splitLineIntoWords,
  validateWordTimings,
  hasVerifiedWordTimings,
  estimateWordTimings,
  type WordTiming,
} from "./word-timing";
import type { LyricLine } from "./lrc";

describe("Word timing data model & utilities", () => {
  describe("splitLineIntoWords", () => {
    it("splits standard English whitespace-separated text", () => {
      const words = splitLineIntoWords("Hello world from Wavy studio");
      expect(words.map((w) => w.text)).toEqual(["Hello", "world", "from", "Wavy", "studio"]);
      expect(words.every((w) => w.startMs === -1 && w.endMs === -1)).toBe(true);
      expect(words.every((w) => Boolean(w.id))).toBe(true);
    });

    it("handles punctuation attached to words", () => {
      const words = splitLineIntoWords("Don't stop, believe it!");
      expect(words.map((w) => w.text)).toEqual(["Don't", "stop,", "believe", "it!"]);
    });

    it("handles empty strings and whitespace-only lines", () => {
      expect(splitLineIntoWords("")).toEqual([]);
      expect(splitLineIntoWords("   \n\t  ")).toEqual([]);
    });

    it("handles multilingual lyrics (Spanish, French, German)", () => {
      const spanish = splitLineIntoWords("¡Hola mundo! ¿Cómo estás?");
      expect(spanish.map((w) => w.text)).toEqual(["¡Hola", "mundo!", "¿Cómo", "estás?"]);

      const german = splitLineIntoWords("Über den Wolken muß die Freiheit wohl grenzenlos sein");
      expect(german[0].text).toBe("Über");
    });

    it("handles CJK text without crashing", () => {
      const cjk = splitLineIntoWords("夜に駆ける");
      expect(cjk.length).toBeGreaterThan(0);
      expect(cjk.every((w) => Boolean(w.text))).toBe(true);
    });
  });

  describe("validateWordTimings", () => {
    it("accepts valid, non-overlapping chronological word timings", () => {
      const words: WordTiming[] = [
        { id: "1", text: "First", startMs: 1000, endMs: 1400 },
        { id: "2", text: "second", startMs: 1400, endMs: 1800 },
        { id: "3", text: "third", startMs: 2000, endMs: 2500 },
      ];
      const result = validateWordTimings(words, { lineStartMs: 1000 });
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(result.warnings).toHaveLength(0);
    });

    it("detects invalid interval where end is before start", () => {
      const words: WordTiming[] = [
        { id: "1", text: "Bad", startMs: 1500, endMs: 1200 },
      ];
      const result = validateWordTimings(words);
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toMatch(/end time before start time/i);
    });

    it("detects out-of-order words", () => {
      const words: WordTiming[] = [
        { id: "1", text: "First", startMs: 2000, endMs: 2500 },
        { id: "2", text: "Second", startMs: 1500, endMs: 1900 },
      ];
      const result = validateWordTimings(words);
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toMatch(/chronological order/i);
    });

    it("flags overlapping intervals as warnings when allowOverlap is false", () => {
      const words: WordTiming[] = [
        { id: "1", text: "First", startMs: 1000, endMs: 1600 },
        { id: "2", text: "Overlap", startMs: 1400, endMs: 2000 },
      ];
      const result = validateWordTimings(words, { allowOverlap: false });
      expect(result.valid).toBe(true); // overlap is flagged as warning, not fatal error
      expect(result.warnings.some((w) => w.includes("overlaps"))).toBe(true);
    });

    it("warns if word starts before parent line start", () => {
      const words: WordTiming[] = [
        { id: "1", text: "Early", startMs: 800, endMs: 1200 },
      ];
      const result = validateWordTimings(words, { lineStartMs: 1000 });
      expect(result.warnings.some((w) => w.includes("before its parent line"))).toBe(true);
    });

    it("detects empty text words", () => {
      const words: WordTiming[] = [
        { id: "1", text: "   ", startMs: 1000, endMs: 1200 },
      ];
      const result = validateWordTimings(words);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("empty text"))).toBe(true);
    });
  });

  describe("hasVerifiedWordTimings", () => {
    it("returns false for null, undefined, or empty words array", () => {
      expect(hasVerifiedWordTimings(null)).toBe(false);
      expect(hasVerifiedWordTimings({ id: "1", startMs: 0, text: "hi" })).toBe(false);
      expect(hasVerifiedWordTimings({ id: "1", startMs: 0, text: "hi", words: [] })).toBe(false);
    });

    it("returns false when words are untimed (-1)", () => {
      const line: LyricLine = {
        id: "1",
        startMs: 1000,
        text: "hi there",
        words: [
          { id: "w1", text: "hi", startMs: -1, endMs: -1 },
          { id: "w2", text: "there", startMs: -1, endMs: -1 },
        ],
      };
      expect(hasVerifiedWordTimings(line)).toBe(false);
    });

    it("returns true when words have verified manual timestamps", () => {
      const line: LyricLine = {
        id: "1",
        startMs: 1000,
        text: "hi there",
        words: [
          { id: "w1", text: "hi", startMs: 1000, endMs: 1300 },
          { id: "w2", text: "there", startMs: 1350, endMs: 1800 },
        ],
      };
      expect(hasVerifiedWordTimings(line)).toBe(true);
    });
  });

  describe("estimateWordTimings", () => {
    it("proportional allocation spans line start to line end", () => {
      const line: LyricLine = {
        id: "1",
        startMs: 1000,
        text: "short longerword evenlongerword",
      };
      const estimated = estimateWordTimings(line, 4000);
      expect(estimated).toHaveLength(3);
      expect(estimated[0].startMs).toBe(1000);
      expect(estimated[2].endMs).toBeLessThanOrEqual(4000);
      // longer words receive longer duration
      const durationShort = estimated[0].endMs - estimated[0].startMs;
      const durationLong = estimated[2].endMs - estimated[2].startMs;
      expect(durationLong).toBeGreaterThan(durationShort);
    });
  });
});
