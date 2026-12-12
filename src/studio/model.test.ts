import { describe, expect, it } from "vitest";
import {
  createDefaultProject,
  getCanvasDimensions,
  normalizeClip,
  parseStudioProject,
  snapSeconds,
  type StudioProject,
} from "./model";

describe("Wavy Studio project model", () => {
  it("creates a versioned default project with editing tracks", () => {
    const project = createDefaultProject();
    expect(project.schemaVersion).toBe(1);
    expect(project.clips.map((clip) => clip.track)).toEqual(["audio", "visualizer", "overlay"]);
    expect(project.karaokePreset).toBe("pop");
  });

  it("maps aspect ratios to expected 1080 output dimensions", () => {
    expect(getCanvasDimensions("16:9", 1080)).toEqual({ width: 1920, height: 1080 });
    expect(getCanvasDimensions("9:16", 1080)).toEqual({ width: 1080, height: 1920 });
    expect(getCanvasDimensions("1:1", 720)).toEqual({ width: 720, height: 720 });
  });

  it("snaps time only when enabled and avoids invalid negative values", () => {
    expect(snapSeconds(1.13, true)).toBe(1.25);
    expect(snapSeconds(1.13, false)).toBe(1.13);
    expect(snapSeconds(-4, true)).toBe(0);
  });

  it("keeps clip position and duration within project duration", () => {
    const clip = normalizeClip({ id: "x", track: "overlay", name: "Title", startSec: 19.9, durationSec: 12, enabled: true }, 20, false);
    expect(clip.startSec).toBe(19.9);
    expect(clip.durationSec).toBeCloseTo(0.1);
  });

  it("round-trips valid project JSON", () => {
    const project = createDefaultProject();
    expect(parseStudioProject(JSON.stringify(project))).toEqual(project);
  });

  it("round-trips project JSON containing karaokePreset and word-level lyrics", () => {
    const project: StudioProject = {
      ...createDefaultProject(),
      karaokePreset: "bounce",
      lyrics: [
        {
          id: "line-1",
          startMs: 2500,
          text: "Wavy studio vibes",
          words: [
            { id: "w1", lineId: "line-1", text: "Wavy", startMs: 2500, endMs: 2900 },
            { id: "w2", lineId: "line-1", text: "studio", startMs: 2900, endMs: 3400 },
            { id: "w3", lineId: "line-1", text: "vibes", startMs: 3400, endMs: 3900 },
          ],
        },
      ],
    };
    const serialized = JSON.stringify(project);
    const parsed = parseStudioProject(serialized);
    expect(parsed).toEqual(project);
    expect(parsed.lyrics?.[0].words).toHaveLength(3);
    expect(parsed.karaokePreset).toBe("bounce");
  });

  it("backward-compatible defaults for legacy projects without karaokePreset or lyrics", () => {
    const legacyJson = JSON.stringify({
      schemaVersion: 1,
      name: "Legacy Project",
      aspectRatio: "16:9",
      resolution: 1080,
      frameRate: 30,
      background: "midnight",
      showLyrics: true,
      showVisualizer: true,
      snapEnabled: true,
      pixelsPerSecond: 42,
      clips: [
        { id: "audio-main", track: "audio", name: "Audio", startSec: 0, durationSec: 0, enabled: true },
      ],
    });
    const parsed = parseStudioProject(legacyJson);
    expect(parsed.karaokePreset).toBe("pop");
    expect(parsed.lyrics).toBeUndefined();
  });

  it("rejects duplicate clip IDs in imported projects", () => {
    const project = createDefaultProject();
    project.clips.push({ ...project.clips[0], name: "Duplicate ID" });
    expect(() => parseStudioProject(JSON.stringify(project))).toThrow(/duplicate clip IDs/);
  });

  it("rejects malformed word timings in imported projects", () => {
    const badJson = JSON.stringify({
      ...createDefaultProject(),
      lyrics: [
        {
          id: "line-1",
          startMs: 1000,
          text: "Hello",
          words: [{ id: "w1", text: "Hello", startMs: "not a number" }],
        },
      ],
    });
    expect(() => parseStudioProject(badJson)).toThrow(/malformed word timing/);
  });

  it("rejects unknown schema versions, malformed settings, and excessive clips", () => {
    expect(() => parseStudioProject(JSON.stringify({ schemaVersion: 9 }))).toThrow(/Unsupported project version/);
    expect(() => parseStudioProject("{oops")).toThrow(/valid JSON/);
    const project = createDefaultProject();
    project.clips = Array.from({ length: 201 }, (_, index) => ({ ...project.clips[0], id: String(index) }));
    expect(() => parseStudioProject(JSON.stringify(project))).toThrow(/maximum 200/);
  });
});
