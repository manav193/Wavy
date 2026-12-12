import type { CSSProperties } from "react";
import type { LyricLine } from "./lrc";
import {
  estimateWordTimings,
  hasVerifiedWordTimings,
  type WordTiming,
} from "./word-timing";

export type KaraokePresetId = "pop" | "bounce" | "fill" | "fade" | "slide";

export interface KaraokeAnimationOptions {
  reducedMotion?: boolean;
  accentColor?: string;
  textColor?: string;
  dimColor?: string;
  lineEndMs?: number;
}

export interface WordProgressData {
  text: string;
  isPast: boolean;
  isActive: boolean;
  isFuture: boolean;
  progress: number; // 0 to 1 through this word
  index: number;
  totalWords: number;
}

export interface ComputedWordStyle {
  className: string;
  style: CSSProperties;
}

export interface KaraokePresetDefinition {
  id: KaraokePresetId;
  name: string;
  description: string;
  computeWordStyle: (
    word: WordProgressData,
    options: KaraokeAnimationOptions
  ) => ComputedWordStyle;
}

export interface KaraokeWordState {
  id: string;
  index: number;
  text: string;
  startMs: number;
  endMs: number;
  isPast: boolean;
  isActive: boolean;
  isFuture: boolean;
  progress: number;
  isVerified: boolean;
  className: string;
  style: CSSProperties;
}

export interface KaraokeLineState {
  lineId: string | null;
  text: string;
  playbackMs: number;
  presetId: KaraokePresetId;
  isLineActive: boolean;
  lineProgress: number;
  hasVerifiedWords: boolean;
  words: KaraokeWordState[];
}

const DEFAULT_ACCENT = "#80ffb3";
const DEFAULT_TEXT = "#e8fff0";
const DEFAULT_DIM = "rgba(180, 255, 206, 0.38)";

// 1. Word Pop + Highlight
const popPreset: KaraokePresetDefinition = {
  id: "pop",
  name: "Word Pop + Highlight",
  description: "Active word scales up with a reactor glow; past words stay brightly lit.",
  computeWordStyle: (word, options) => {
    const reduced = Boolean(options.reducedMotion);
    const accent = options.accentColor ?? DEFAULT_ACCENT;
    const text = options.textColor ?? DEFAULT_TEXT;
    const dim = options.dimColor ?? DEFAULT_DIM;

    if (word.isActive) {
      return {
        className: "karaoke-word is-active is-pop",
        style: {
          display: "inline-block",
          transform: reduced ? "none" : "scale(1.15)",
          color: "#07100c",
          backgroundColor: accent,
          padding: "0 0.22em",
          borderRadius: "0.25em",
          boxShadow: `0 0 20px ${accent}`,
          fontWeight: 800,
          transition: reduced ? "none" : "transform 0.15s ease-out, background-color 0.15s ease-out",
        },
      };
    }

    if (word.isPast) {
      return {
        className: "karaoke-word is-past",
        style: {
          display: "inline-block",
          transform: "none",
          color: text,
          textShadow: `0 0 6px ${accent}44`,
          transition: "none",
        },
      };
    }

    return {
      className: "karaoke-word is-future",
      style: {
        display: "inline-block",
        transform: "none",
        color: dim,
        transition: "none",
      },
    };
  },
};

// 2. Bounce
const bouncePreset: KaraokePresetDefinition = {
  id: "bounce",
  name: "Bounce",
  description: "Active word executes a smooth vertical bounce upon activation.",
  computeWordStyle: (word, options) => {
    const reduced = Boolean(options.reducedMotion);
    const accent = options.accentColor ?? DEFAULT_ACCENT;
    const text = options.textColor ?? DEFAULT_TEXT;
    const dim = options.dimColor ?? DEFAULT_DIM;

    if (word.isActive) {
      // Parabolic bounce curve from 0 to 1
      const bounceHeight = reduced ? 0 : Math.sin(word.progress * Math.PI) * 7;
      const scale = reduced ? 1 : 1 + Math.sin(word.progress * Math.PI) * 0.12;

      return {
        className: "karaoke-word is-active is-bounce",
        style: {
          display: "inline-block",
          transform: `translateY(-${bounceHeight.toFixed(1)}px) scale(${scale.toFixed(2)})`,
          color: accent,
          textShadow: `0 0 16px ${accent}`,
          fontWeight: 800,
          transition: reduced ? "none" : "transform 0.08s ease-out",
        },
      };
    }

    if (word.isPast) {
      return {
        className: "karaoke-word is-past",
        style: {
          display: "inline-block",
          transform: "none",
          color: text,
          textShadow: `0 0 6px ${accent}44`,
        },
      };
    }

    return {
      className: "karaoke-word is-future",
      style: {
        display: "inline-block",
        transform: "none",
        color: dim,
      },
    };
  },
};

// 3. Progressive Color Fill
const fillPreset: KaraokePresetDefinition = {
  id: "fill",
  name: "Progressive Color Fill",
  description: "Smooth left-to-right gradient color fill across the active word.",
  computeWordStyle: (word, options) => {
    const reduced = Boolean(options.reducedMotion);
    const accent = options.accentColor ?? DEFAULT_ACCENT;
    const dim = options.dimColor ?? DEFAULT_DIM;

    if (word.isActive) {
      const percent = Math.max(0, Math.min(100, Math.round(word.progress * 100)));
      if (reduced) {
        return {
          className: "karaoke-word is-active is-fill",
          style: {
            display: "inline-block",
            color: accent,
            fontWeight: 800,
          },
        };
      }

      return {
        className: "karaoke-word is-active is-fill",
        style: {
          display: "inline-block",
          backgroundImage: `linear-gradient(90deg, ${accent} ${percent}%, ${dim} ${percent}%)`,
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
          WebkitTextFillColor: "transparent",
          color: "transparent",
          fontWeight: 800,
          textShadow: percent > 50 ? `0 0 14px ${accent}66` : "none",
        },
      };
    }

    if (word.isPast) {
      return {
        className: "karaoke-word is-past",
        style: {
          display: "inline-block",
          color: accent,
          WebkitTextFillColor: accent,
          textShadow: `0 0 6px ${accent}44`,
        },
      };
    }

    return {
      className: "karaoke-word is-future",
      style: {
        display: "inline-block",
        color: dim,
        WebkitTextFillColor: dim,
      },
    };
  },
};

// 4. Blur/Fade Reveal
const fadePreset: KaraokePresetDefinition = {
  id: "fade",
  name: "Blur/Fade Reveal",
  description: "Upcoming words are blurred and dim; words unblur and sharpen into focus.",
  computeWordStyle: (word, options) => {
    const reduced = Boolean(options.reducedMotion);
    const accent = options.accentColor ?? DEFAULT_ACCENT;
    const text = options.textColor ?? DEFAULT_TEXT;
    const dim = options.dimColor ?? DEFAULT_DIM;

    if (word.isActive) {
      const blurAmount = reduced ? 0 : Math.max(0, (1 - word.progress) * 4);
      const opacity = 0.6 + 0.4 * word.progress;

      return {
        className: "karaoke-word is-active is-fade",
        style: {
          display: "inline-block",
          filter: blurAmount > 0 ? `blur(${blurAmount.toFixed(1)}px)` : "none",
          opacity,
          color: accent,
          textShadow: `0 0 14px ${accent}`,
          fontWeight: 800,
          transition: reduced ? "none" : "filter 0.12s ease-out, opacity 0.12s ease-out",
        },
      };
    }

    if (word.isPast) {
      return {
        className: "karaoke-word is-past",
        style: {
          display: "inline-block",
          filter: "none",
          opacity: 1,
          color: text,
          textShadow: `0 0 6px ${accent}44`,
        },
      };
    }

    return {
      className: "karaoke-word is-future",
      style: {
        display: "inline-block",
        filter: reduced ? "none" : "blur(4px)",
        opacity: 0.3,
        color: dim,
      },
    };
  },
};

// 5. Slide/Stagger Reveal
const slidePreset: KaraokePresetDefinition = {
  id: "slide",
  name: "Slide/Stagger Reveal",
  description: "Words glide into place with a subtle directional offset and crisp focus.",
  computeWordStyle: (word, options) => {
    const reduced = Boolean(options.reducedMotion);
    const accent = options.accentColor ?? DEFAULT_ACCENT;
    const text = options.textColor ?? DEFAULT_TEXT;
    const dim = options.dimColor ?? DEFAULT_DIM;

    if (word.isActive) {
      const offset = reduced ? 0 : Math.max(0, (1 - word.progress) * 8);
      const opacity = 0.6 + 0.4 * word.progress;

      return {
        className: "karaoke-word is-active is-slide",
        style: {
          display: "inline-block",
          transform: offset > 0 ? `translateY(${offset.toFixed(1)}px)` : "none",
          opacity,
          color: accent,
          textShadow: `0 0 12px ${accent}`,
          fontWeight: 800,
          transition: reduced ? "none" : "transform 0.12s ease-out, opacity 0.12s ease-out",
        },
      };
    }

    if (word.isPast) {
      return {
        className: "karaoke-word is-past",
        style: {
          display: "inline-block",
          transform: "none",
          opacity: 1,
          color: text,
          textShadow: `0 0 6px ${accent}44`,
        },
      };
    }

    return {
      className: "karaoke-word is-future",
      style: {
        display: "inline-block",
        transform: reduced ? "none" : "translateY(6px)",
        opacity: 0.28,
        color: dim,
      },
    };
  },
};

// Registry
const REGISTRY: Record<KaraokePresetId, KaraokePresetDefinition> = {
  pop: popPreset,
  bounce: bouncePreset,
  fill: fillPreset,
  fade: fadePreset,
  slide: slidePreset,
};

export function getKaraokePreset(id: KaraokePresetId): KaraokePresetDefinition {
  return REGISTRY[id] ?? REGISTRY.pop;
}

export function listKaraokePresets(): KaraokePresetDefinition[] {
  return Object.values(REGISTRY);
}

export function registerKaraokePreset(preset: KaraokePresetDefinition): void {
  REGISTRY[preset.id] = preset;
}

export function isKaraokePresetId(id: unknown): id is KaraokePresetId {
  return typeof id === "string" && id in REGISTRY;
}

/**
 * Pure deterministic state computation for a lyric line at a given audio playback clock timestamp.
 * Handles seeking, pausing, restarting, verified vs estimated word timings, and reduced motion.
 */
export function computeKaraokeState(
  line: LyricLine | null,
  playbackMs: number,
  presetId: KaraokePresetId = "pop",
  options?: KaraokeAnimationOptions
): KaraokeLineState {
  const safePlayback = Math.max(0, playbackMs);
  const preset = getKaraokePreset(presetId);

  if (!line || !line.text.trim()) {
    return {
      lineId: null,
      text: "",
      playbackMs: safePlayback,
      presetId,
      isLineActive: false,
      lineProgress: 0,
      hasVerifiedWords: false,
      words: [],
    };
  }

  const isUntimedLine = line.startMs < 0;
  const isLineActive = !isUntimedLine && safePlayback >= line.startMs;
  const hasVerified = hasVerifiedWordTimings(line);

  // If line has verified word timings, use them. Otherwise, calculate estimated fallback.
  let wordTimings: WordTiming[];
  if (hasVerified && line.words && line.words.length > 0) {
    wordTimings = line.words;
  } else {
    wordTimings = estimateWordTimings(line, options?.lineEndMs);
  }

  const totalWords = wordTimings.length;
  const lineStart = Math.max(0, line.startMs);
  const lineEnd = options?.lineEndMs ?? (wordTimings[totalWords - 1]?.endMs || lineStart + 3000);
  const lineProgress = isUntimedLine
    ? 0
    : Math.max(0, Math.min(1, (safePlayback - lineStart) / Math.max(1, lineEnd - lineStart)));

  // If the line is untimed or before line start, words are all upcoming/future
  if (isUntimedLine || safePlayback < lineStart) {
    const words: KaraokeWordState[] = wordTimings.map((w, index) => {
      const computed = preset.computeWordStyle(
        {
          text: w.text,
          isPast: false,
          isActive: false,
          isFuture: true,
          progress: 0,
          index,
          totalWords,
        },
        options ?? {}
      );
      return {
        id: w.id,
        index,
        text: w.text,
        startMs: w.startMs,
        endMs: w.endMs,
        isPast: false,
        isActive: false,
        isFuture: true,
        progress: 0,
        isVerified: hasVerified,
        className: computed.className,
        style: computed.style,
      };
    });

    return {
      lineId: line.id,
      text: line.text,
      playbackMs: safePlayback,
      presetId,
      isLineActive: false,
      lineProgress: 0,
      hasVerifiedWords: hasVerified,
      words,
    };
  }

  // Find active word
  // If words are timed, check exact boundary [startMs, endMs]
  let activeWordIndex = -1;
  for (let i = 0; i < totalWords; i++) {
    const w = wordTimings[i];
    if (w.startMs >= 0 && w.endMs >= w.startMs) {
      if (safePlayback >= w.startMs && safePlayback <= w.endMs) {
        activeWordIndex = i;
        break;
      }
    }
  }

  // If playback is past a word's endMs but before next word's startMs, keep the current word active or past
  if (activeWordIndex === -1) {
    for (let i = 0; i < totalWords; i++) {
      const w = wordTimings[i];
      if (w.startMs >= 0) {
        if (safePlayback >= w.startMs) {
          activeWordIndex = i;
        } else {
          break;
        }
      }
    }
  }

  // If still -1 and line is active, fallback to proportional
  if (activeWordIndex === -1 && isLineActive && totalWords > 0) {
    activeWordIndex = Math.min(totalWords - 1, Math.floor(lineProgress * totalWords));
  }

  const words: KaraokeWordState[] = wordTimings.map((w, index) => {
    const isPast = activeWordIndex > -1 ? index < activeWordIndex : false;
    const isActive = index === activeWordIndex;
    const isFuture = activeWordIndex > -1 ? index > activeWordIndex : true;

    let progress = 0;
    if (isPast) progress = 1;
    else if (isActive) {
      const duration = Math.max(1, w.endMs - w.startMs);
      progress = w.startMs >= 0 && w.endMs >= w.startMs
        ? Math.max(0, Math.min(1, (safePlayback - w.startMs) / duration))
        : Math.max(0, Math.min(1, (lineProgress * totalWords) - index));
    }

    const computed = preset.computeWordStyle(
      {
        text: w.text,
        isPast,
        isActive,
        isFuture,
        progress,
        index,
        totalWords,
      },
      options ?? {}
    );

    return {
      id: w.id,
      index,
      text: w.text,
      startMs: w.startMs,
      endMs: w.endMs,
      isPast,
      isActive,
      isFuture,
      progress,
      isVerified: hasVerified,
      className: computed.className,
      style: computed.style,
    };
  });

  return {
    lineId: line.id,
    text: line.text,
    playbackMs: safePlayback,
    presetId,
    isLineActive,
    lineProgress,
    hasVerifiedWords: hasVerified,
    words,
  };
}
