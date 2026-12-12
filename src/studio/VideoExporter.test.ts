import { describe, expect, it, vi } from "vitest";
import type { LyricLine } from "../lyrics/lrc";
import { activeLineAt, drawProjectFrame } from "./VideoExporter";
import { createDefaultProject } from "./model";

const lines: LyricLine[] = [
  { id: "a", startMs: -1, text: "Untimed draft" },
  {
    id: "b",
    startMs: 1000,
    text: "First line",
    words: [
      { id: "w1", text: "First", startMs: 1000, endMs: 1500 },
      { id: "w2", text: "line", startMs: 1500, endMs: 2000 },
    ],
  },
  { id: "c", startMs: 2500, text: "Second line" },
  { id: "d", startMs: 5000, text: "Third line" },
];

function createMockContext() {
  const linearGradients: unknown[] = [];
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    createLinearGradient: vi.fn((x0: number, y0: number, x1: number, y1: number) => {
      const grad = {
        addColorStop: vi.fn(),
        x0, y0, x1, y1,
      };
      linearGradients.push(grad);
      return grad;
    }),
    linearGradients,
  } as unknown as CanvasRenderingContext2D & { linearGradients: unknown[] };
}

describe("deterministic export lyric clock", () => {
  it("has no active line before the first timestamp", () => {
    expect(activeLineAt(lines, 0)).toBeNull();
    expect(activeLineAt(lines, 0.999)).toBeNull();
  });

  it("selects the latest cue at exact boundaries and between cues", () => {
    expect(activeLineAt(lines, 1)).toEqual(lines[1]);
    expect(activeLineAt(lines, 2.49)).toEqual(lines[1]);
    expect(activeLineAt(lines, 2.5)).toEqual(lines[2]);
    expect(activeLineAt(lines, 4.99)).toEqual(lines[2]);
    expect(activeLineAt(lines, 5)).toEqual(lines[3]);
  });

  it("ignores untimed lyric drafts", () => {
    expect(activeLineAt([lines[0]], 60)).toBeNull();
  });
});

describe("drawProjectFrame canvas export renderer", () => {
  it("renders with sawtooth visualizer mode without throwing", () => {
    const ctx = createMockContext();
    const project = createDefaultProject();

    expect(() => {
      drawProjectFrame({
        ctx,
        width: 1280,
        height: 720,
        time: 1.2,
        project,
        lyricLines: lines,
        mode: "sawtooth",
        sample: 1,
      });
    }).not.toThrow();

    expect(ctx.fillRect).toHaveBeenCalled();
  });

  it("creates linear gradient for progressive color fill preset during active word", () => {
    const ctx = createMockContext();
    const project = {
      ...createDefaultProject(),
      karaokePreset: "fill" as const,
      showLyrics: true,
    };

    drawProjectFrame({
      ctx,
      width: 1280,
      height: 720,
      time: 1.25, // Within word w1: 1.0s to 1.5s
      project,
      lyricLines: lines,
      mode: "oscilloscope",
      sample: 1,
    });

    // Background gradient is first, followed by word linear gradient
    expect(ctx.createLinearGradient).toHaveBeenCalledTimes(2);
    expect(ctx.fillText).toHaveBeenCalledWith("First", expect.any(Number), expect.any(Number));
  });

  it("renders bounce, slide, pop, and fade presets cleanly", () => {
    const presets = ["bounce", "slide", "pop", "fade"] as const;
    for (const preset of presets) {
      const ctx = createMockContext();
      const project = {
        ...createDefaultProject(),
        karaokePreset: preset,
        showLyrics: true,
      };

      expect(() => {
        drawProjectFrame({
          ctx,
          width: 1280,
          height: 720,
          time: 1.25,
          project,
          lyricLines: lines,
          mode: "spectrum",
          sample: 1,
        });
      }).not.toThrow();

      expect(ctx.fillText).toHaveBeenCalled();
    }
  });
});
