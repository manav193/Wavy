import { describe, expect, it } from "vitest";
import {
  computeKaraokeState,
  getKaraokePreset,
  listKaraokePresets,
  registerKaraokePreset,
  type KaraokePresetId,
} from "./karaoke-registry";
import type { LyricLine } from "./lrc";

describe("Karaoke Animation Preset Registry & Engine", () => {
  const verifiedLine: LyricLine = {
    id: "line-1",
    startMs: 2000,
    text: "Never gonna give you up",
    words: [
      { id: "w1", text: "Never", startMs: 2000, endMs: 2400 },
      { id: "w2", text: "gonna", startMs: 2400, endMs: 2700 },
      { id: "w3", text: "give", startMs: 2700, endMs: 3000 },
      { id: "w4", text: "you", startMs: 3000, endMs: 3200 },
      { id: "w5", text: "up", startMs: 3200, endMs: 3600 },
    ],
  };

  const untimedLine: LyricLine = {
    id: "line-2",
    startMs: -1,
    text: "Untimed draft lyrics",
  };

  const lineWithoutWordTimings: LyricLine = {
    id: "line-3",
    startMs: 1000,
    text: "Line with no manual words",
  };

  it("lists all 5 initial presets", () => {
    const presets = listKaraokePresets();
    const ids = presets.map((p) => p.id);
    expect(ids).toContain("pop");
    expect(ids).toContain("bounce");
    expect(ids).toContain("fill");
    expect(ids).toContain("fade");
    expect(ids).toContain("slide");
    expect(presets).toHaveLength(5);
  });

  describe("Deterministic clock-driven state", () => {
    it("reports all words as upcoming/future before line start time", () => {
      const state = computeKaraokeState(verifiedLine, 1000, "pop");
      expect(state.isLineActive).toBe(false);
      expect(state.hasVerifiedWords).toBe(true);
      expect(state.words.every((w) => w.isFuture)).toBe(true);
      expect(state.words.some((w) => w.isActive)).toBe(false);
      expect(state.words.some((w) => w.isPast)).toBe(false);
    });

    it("activates first word exactly at startMs", () => {
      const state = computeKaraokeState(verifiedLine, 2000, "pop");
      expect(state.isLineActive).toBe(true);
      expect(state.words[0].isActive).toBe(true);
      expect(state.words[0].progress).toBe(0);
      expect(state.words[1].isFuture).toBe(true);
    });

    it("transitions active word sequentially mid-line", () => {
      // 2550ms is inside w2 ("gonna", 2400-2700)
      const state = computeKaraokeState(verifiedLine, 2550, "pop");
      expect(state.words[0].isPast).toBe(true);
      expect(state.words[1].isActive).toBe(true);
      expect(state.words[1].progress).toBeCloseTo(0.5, 1);
      expect(state.words[2].isFuture).toBe(true);
    });

    it("handles seeking backwards and forwards deterministically", () => {
      const at3100 = computeKaraokeState(verifiedLine, 3100, "bounce");
      expect(at3100.words[3].isActive).toBe(true); // "you" (3000-3200)

      // Seek back to 2100
      const backAt2100 = computeKaraokeState(verifiedLine, 2100, "bounce");
      expect(backAt2100.words[0].isActive).toBe(true); // "Never"

      // Seek forward again to 3100
      const forwardAt3100 = computeKaraokeState(verifiedLine, 3100, "bounce");
      expect(forwardAt3100).toEqual(at3100);
    });

    it("handles restarting playback (playbackMs = 0)", () => {
      const restarted = computeKaraokeState(verifiedLine, 0, "slide");
      expect(restarted.isLineActive).toBe(false);
      expect(restarted.words.every((w) => w.isFuture)).toBe(true);
    });
  });

  describe("Fallback behavior without word timings", () => {
    it("safely generates proportional estimated words and flags hasVerifiedWords as false", () => {
      const state = computeKaraokeState(lineWithoutWordTimings, 2000, "pop", { lineEndMs: 4000 });
      expect(state.hasVerifiedWords).toBe(false);
      expect(state.words.length).toBeGreaterThan(0);
      expect(state.words.every((w) => !w.isVerified)).toBe(true);
      expect(state.isLineActive).toBe(true);
    });

    it("handles untimed lines safely without throwing", () => {
      const state = computeKaraokeState(untimedLine, 5000, "fill");
      expect(state.isLineActive).toBe(false);
      expect(state.words.every((w) => w.isFuture)).toBe(true);
    });

    it("handles null or empty lines gracefully", () => {
      const state = computeKaraokeState(null, 1000, "pop");
      expect(state.words).toEqual([]);
      expect(state.text).toBe("");
    });
  });

  describe("Reduced motion support across all 5 presets", () => {
    const presetIds: KaraokePresetId[] = ["pop", "bounce", "fill", "fade", "slide"];

    presetIds.forEach((presetId) => {
      it(`preset "${presetId}" respects reducedMotion=true`, () => {
        const normalState = computeKaraokeState(verifiedLine, 2100, presetId, { reducedMotion: false });
        const reducedState = computeKaraokeState(verifiedLine, 2100, presetId, { reducedMotion: true });

        const activeNormal = normalState.words.find((w) => w.isActive);
        const activeReduced = reducedState.words.find((w) => w.isActive);

        expect(activeNormal).toBeDefined();
        expect(activeReduced).toBeDefined();

        if (presetId === "bounce") {
          expect(String(activeReduced?.style?.transform)).toBe("translateY(-0.0px) scale(1.00)");
        } else if (presetId === "fade") {
          expect(activeReduced?.style?.filter).toBe("none");
        } else if (presetId === "slide") {
          expect(activeReduced?.style?.transform).toBe("none");
        } else if (presetId === "pop") {
          expect(activeReduced?.style?.transform).toBe("none");
        } else if (presetId === "fill") {
          expect(activeReduced?.style?.backgroundImage).toBeUndefined();
        }
      });
    });
  });

  describe("Extensibility", () => {
    it("allows registering and retrieving custom presets", () => {
      registerKaraokePreset({
        id: "pop",
        name: "Custom Pop",
        description: "Customized pop preset",
        computeWordStyle: () => ({ className: "custom", style: { color: "red" } }),
      });

      expect(getKaraokePreset("pop").name).toBe("Custom Pop");

      // Reset to original pop
      const defaultPresets = listKaraokePresets();
      expect(defaultPresets.length).toBe(5);
    });
  });
});
