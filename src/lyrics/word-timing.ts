import type { LyricLine } from "./lrc";

export interface WordTiming {
  id: string;
  lineId?: string;
  text: string;
  startMs: number;
  endMs: number;
}

export interface WordTimingValidationIssue {
  wordId: string;
  wordIndex: number;
  type: "invalid_duration" | "out_of_order" | "overlap" | "empty_text" | "before_line";
  message: string;
}

export interface WordTimingValidationResult {
  valid: boolean;
  issues: WordTimingValidationIssue[];
  errors: string[];
  warnings: string[];
}

export function makeWordId(lineId?: string, index?: number): string {
  const rand = Math.random().toString(36).slice(2, 7);
  const prefix = lineId ? `w-${lineId}` : "w";
  return `${prefix}-${index !== undefined ? index : Date.now().toString(36)}-${rand}`;
}

/**
 * Splits line text into word tokens.
 * Handles whitespace, punctuation, multilingual text (including CJK), and empty lines.
 */
export function splitLineIntoWords(text: string, lineId?: string): WordTiming[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  // Check if string contains spaces
  if (/\s/.test(trimmed)) {
    return trimmed.split(/\s+/).filter(Boolean).map((word, index) => ({
      id: makeWordId(lineId, index),
      lineId,
      text: word,
      startMs: -1,
      endMs: -1,
    }));
  }

  // If no spaces, check for CJK or other non-segmented scripts using Intl.Segmenter where available
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    try {
      const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
      const segments = Array.from(segmenter.segment(trimmed));
      const words = segments
        .map((s) => s.segment.trim())
        .filter(Boolean);
      if (words.length > 0) {
        return words.map((word, index) => ({
          id: makeWordId(lineId, index),
          lineId,
          text: word,
          startMs: -1,
          endMs: -1,
        }));
      }
    } catch {
      // Fallback below
    }
  }

  // Fallback: single word token
  return [{
    id: makeWordId(lineId, 0),
    lineId,
    text: trimmed,
    startMs: -1,
    endMs: -1,
  }];
}

/**
 * Checks whether a word has a verified manual timestamp.
 */
export function isWordTimed(word: WordTiming): boolean {
  return word.startMs >= 0 && word.endMs >= word.startMs;
}

/**
 * Checks if a lyric line has verified word-level timings.
 * True only if words exist and at least one word has a verified timestamp.
 */
export function hasVerifiedWordTimings(line?: LyricLine | null): boolean {
  if (!line || !Array.isArray(line.words) || line.words.length === 0) return false;
  return line.words.some(isWordTimed);
}

/**
 * Validates word timings for a lyric line.
 * Checks for invalid durations, order, overlaps, empty text, and line bounds.
 */
export function validateWordTimings(
  words: WordTiming[],
  options?: {
    lineStartMs?: number;
    lineEndMs?: number;
    allowOverlap?: boolean;
  }
): WordTimingValidationResult {
  const issues: WordTimingValidationIssue[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];

  const allowOverlap = Boolean(options?.allowOverlap);
  const lineStartMs = options?.lineStartMs;

  for (let i = 0; i < words.length; i++) {
    const word = words[i];

    if (!word.text.trim()) {
      issues.push({
        wordId: word.id,
        wordIndex: i,
        type: "empty_text",
        message: `Word #${i + 1} has empty text.`,
      });
      errors.push(`Word #${i + 1} has empty text.`);
    }

    const hasStart = word.startMs >= 0;
    const hasEnd = word.endMs >= 0;

    // One timestamp set without the other
    if ((hasStart && !hasEnd) || (!hasStart && hasEnd)) {
      issues.push({
        wordId: word.id,
        wordIndex: i,
        type: "invalid_duration",
        message: `Word "${word.text}" has an incomplete timestamp (requires both start and end times).`,
      });
      warnings.push(`Word "${word.text}" has an incomplete timestamp.`);
    }

    // End before start
    if (hasStart && hasEnd && word.endMs < word.startMs) {
      issues.push({
        wordId: word.id,
        wordIndex: i,
        type: "invalid_duration",
        message: `Word "${word.text}" ends (${word.endMs}ms) before it starts (${word.startMs}ms).`,
      });
      errors.push(`Word "${word.text}" has end time before start time.`);
    }

    // Word starts before parent line
    if (hasStart && lineStartMs !== undefined && lineStartMs >= 0 && word.startMs < lineStartMs) {
      issues.push({
        wordId: word.id,
        wordIndex: i,
        type: "before_line",
        message: `Word "${word.text}" starts (${word.startMs}ms) before parent line start (${lineStartMs}ms).`,
      });
      warnings.push(`Word "${word.text}" starts before its parent line.`);
    }

    // Sequence checks with previous timed word
    if (i > 0 && hasStart) {
      // Find the most recent preceding timed word
      for (let prevIdx = i - 1; prevIdx >= 0; prevIdx--) {
        const prev = words[prevIdx];
        if (prev.startMs >= 0) {
          if (word.startMs < prev.startMs) {
            issues.push({
              wordId: word.id,
              wordIndex: i,
              type: "out_of_order",
              message: `Word "${word.text}" starts (${word.startMs}ms) before previous word "${prev.text}" (${prev.startMs}ms).`,
            });
            errors.push(`Word "${word.text}" is out of chronological order.`);
          } else if (!allowOverlap && prev.endMs > 0 && word.startMs < prev.endMs) {
            issues.push({
              wordId: word.id,
              wordIndex: i,
              type: "overlap",
              message: `Word "${word.text}" (${word.startMs}ms) overlaps with previous word "${prev.text}" (ends at ${prev.endMs}ms).`,
            });
            warnings.push(`Word "${word.text}" overlaps with "${prev.text}".`);
          }
          break;
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    issues,
    errors,
    warnings,
  };
}

/**
 * Produces estimated word timings across a line duration as a non-verified fallback.
 * Uses character length weighting to give longer words proportionally longer durations.
 */
export function estimateWordTimings(
  line: LyricLine,
  lineEndMs?: number
): WordTiming[] {
  const lineStart = Math.max(0, line.startMs);
  const end = Math.max(lineStart + 1000, lineEndMs ?? (lineStart + 3000));
  const totalDuration = end - lineStart;

  // If line already has words assigned, reuse their text and ids
  const baseWords = (line.words && line.words.length > 0)
    ? line.words
    : splitLineIntoWords(line.text, line.id);

  if (baseWords.length === 0) return [];

  // Calculate weights based on character length (minimum weight 1)
  const weights = baseWords.map((w) => Math.max(1, w.text.trim().length));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);

  let currentStart = lineStart;
  return baseWords.map((word, i) => {
    const fraction = weights[i] / totalWeight;
    const duration = Math.max(100, Math.round(fraction * totalDuration));
    const wordStart = currentStart;
    const wordEnd = Math.min(end, wordStart + duration);
    currentStart = wordEnd;

    return {
      id: word.id || makeWordId(line.id, i),
      lineId: line.id,
      text: word.text,
      startMs: wordStart,
      endMs: wordEnd,
    };
  });
}
