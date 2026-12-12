import { describe, expect, it } from "vitest";
import { computeSawtoothPoints } from "./AudioCanvas";

describe("AudioCanvas Visualizer - computeSawtoothPoints", () => {
  it("generates points across all cycles with bounded coordinates", () => {
    const data = new Uint8Array(1024).fill(128);
    const freq = new Uint8Array(512).fill(0);
    const cw = 600;
    const ch = 300;
    const cycles = 6;
    const pointsPerCycle = 32;

    const points = computeSawtoothPoints(data, freq, cw, ch, cycles, pointsPerCycle);

    // Total points = cycles * (pointsPerCycle + 1)
    expect(points.length).toBe(cycles * (pointsPerCycle + 1));
    expect(points[0].x).toBe(0);
    expect(points[points.length - 1].x).toBeCloseTo(cw);

    // All points must be within canvas height bounds
    for (const pt of points) {
      expect(Number.isFinite(pt.x)).toBe(true);
      expect(Number.isFinite(pt.y)).toBe(true);
      expect(pt.x).toBeGreaterThanOrEqual(0);
      expect(pt.x).toBeLessThanOrEqual(cw + 0.001);
      expect(pt.y).toBeGreaterThanOrEqual(ch * 0.06);
      expect(pt.y).toBeLessThanOrEqual(ch * 0.94);
    }
  });

  it("produces sharp vertical transitions between consecutive sawtooth cycles", () => {
    const data = new Uint8Array(1024).fill(128);
    const freq = new Uint8Array(512).fill(64);
    const cw = 600;
    const ch = 300;
    const cycles = 6;
    const pointsPerCycle = 32;

    const points = computeSawtoothPoints(data, freq, cw, ch, cycles, pointsPerCycle);

    // Cycle 0 ends at index 32, Cycle 1 starts at index 33
    const cycle0End = points[32];
    const cycle1Start = points[33];

    // X coordinates must match at the tooth boundary (vertical drop)
    expect(cycle0End.x).toBeCloseTo(cycle1Start.x, 3);
    // Y coordinates must differ significantly (bottom of tooth to top of next tooth)
    expect(cycle0End.y).toBeGreaterThan(ch / 2);
    expect(cycle1Start.y).toBeLessThan(ch / 2);
    expect(Math.abs(cycle0End.y - cycle1Start.y)).toBeGreaterThan(20);
  });

  it("reacts dynamically to audio sample amplitude changes (bug regression)", () => {
    const silentData = new Uint8Array(1024).fill(128);
    const loudData = new Uint8Array(1024).fill(240); // high amplitude
    const freq = new Uint8Array(512).fill(0);
    const cw = 500;
    const ch = 200;

    const silentPoints = computeSawtoothPoints(silentData, freq, cw, ch);
    const loudPoints = computeSawtoothPoints(loudData, freq, cw, ch);

    // In the old broken implementation, points were completely identical regardless of audio.
    // Verify that the loud points differ noticeably from silent points.
    let differencesCount = 0;
    for (let i = 0; i < silentPoints.length; i++) {
      if (Math.abs(silentPoints[i].y - loudPoints[i].y) > 0.01) {
        differencesCount++;
      }
    }

    expect(differencesCount).toBeGreaterThan(silentPoints.length * 0.8);
  });

  it("reacts dynamically to frequency data changes", () => {
    const data = new Uint8Array(1024).fill(128);
    const lowFreq = new Uint8Array(512).fill(0);
    const highFreq = new Uint8Array(512).fill(250);
    const cw = 500;
    const ch = 200;

    const lowFreqPoints = computeSawtoothPoints(data, lowFreq, cw, ch);
    const highFreqPoints = computeSawtoothPoints(data, highFreq, cw, ch);

    // High frequency energy expands the tooth amplitude
    let amplitudeIncreased = false;
    for (let i = 0; i < lowFreqPoints.length; i++) {
      if (Math.abs(highFreqPoints[i].y - ch / 2) > Math.abs(lowFreqPoints[i].y - ch / 2) + 1) {
        amplitudeIncreased = true;
        break;
      }
    }
    expect(amplitudeIncreased).toBe(true);
  });

  it("safely handles empty data or frequency buffers without throwing", () => {
    const emptyData = new Uint8Array(0);
    const emptyFreq = new Uint8Array(0);
    const points = computeSawtoothPoints(emptyData, emptyFreq, 400, 200);

    expect(points.length).toBeGreaterThan(0);
    for (const pt of points) {
      expect(Number.isFinite(pt.x)).toBe(true);
      expect(Number.isFinite(pt.y)).toBe(true);
    }
  });
});
