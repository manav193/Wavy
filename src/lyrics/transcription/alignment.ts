import type { LyricLine } from "../lrc";
import { makeWordId, splitLineIntoWords, type WordTiming } from "../word-timing";
import type { TranscriptionResponse, TranscriptionSegment } from "./types";

function createLineId(index: number): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `transcribed-${index}-${Date.now().toString(36)}-${rand}`;
}

/**
 * Normalizes and validates word timings from an automatic transcription segment.
 * Ensures timestamps are monotonically non-decreasing, non-negative, and non-overlapping.
 */
export function alignSegmentWords(
  segment: TranscriptionSegment,
  lineId: string
): WordTiming[] {
  if (!segment.words || segment.words.length === 0) {
    // When word timings are not provided by the recognizer, return unassigned words
    // so they are treated as estimates rather than falsely claiming verified status.
    return splitLineIntoWords(segment.text, lineId);
  }

  const aligned: WordTiming[] = [];
  let lastEndMs = Math.max(0, Math.round(segment.startMs));

  for (let i = 0; i < segment.words.length; i++) {
    const rawWord = segment.words[i];
    const wordText = rawWord.word.trim();
    if (!wordText) continue;

    let startMs = Math.max(0, Math.round(rawWord.startMs));
    let endMs = Math.max(startMs + 50, Math.round(rawWord.endMs));

    // Prevent negative durations or reverse ordering
    if (endMs < startMs) {
      endMs = startMs + 100;
    }

    // Resolve overlapping intervals between consecutive words safely
    if (startMs < lastEndMs) {
      if (aligned.length > 0) {
        // Adjust previous word end if it exceeded current word start
        const prev = aligned[aligned.length - 1];
        if (prev.endMs > startMs) {
          prev.endMs = Math.max(prev.startMs + 30, startMs);
        }
      }
      startMs = Math.max(startMs, aligned[aligned.length - 1]?.endMs ?? startMs);
      if (endMs <= startMs) {
        endMs = startMs + 80;
      }
    }

    aligned.push({
      id: makeWordId(lineId, aligned.length),
      lineId,
      text: wordText,
      startMs,
      endMs,
    });

    lastEndMs = endMs;
  }

  return aligned;
}

/**
 * Maps a TranscriptionResponse into Wavy LyricLine models with line-level
 * and word-level timing precision.
 */
export function alignTranscriptionToLyricLines(
  response: TranscriptionResponse
): LyricLine[] {
  if (!response.segments || response.segments.length === 0) {
    // Fallback: If only full text without segments was returned
    const textLines = (response.text || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    return textLines.map((text, i) => {
      const id = createLineId(i);
      return {
        id,
        startMs: -1,
        text,
        words: splitLineIntoWords(text, id),
      };
    });
  }

  const lines: LyricLine[] = [];

  for (let i = 0; i < response.segments.length; i++) {
    const segment = response.segments[i];
    const trimmedText = (segment.text || "").trim();
    if (!trimmedText) continue;

    const lineId = createLineId(i);
    const startMs = Math.max(0, Math.round(segment.startMs));
    const words = alignSegmentWords(segment, lineId);

    lines.push({
      id: lineId,
      startMs,
      text: trimmedText,
      words,
    });
  }

  // Ensure lines are sorted chronologically by start timestamp
  lines.sort((a, b) => {
    if (a.startMs >= 0 && b.startMs >= 0) return a.startMs - b.startMs;
    if (a.startMs >= 0) return -1;
    if (b.startMs >= 0) return 1;
    return 0;
  });

  return lines;
}
