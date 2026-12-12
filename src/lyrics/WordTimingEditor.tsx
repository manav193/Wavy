import { useState, useMemo, useEffect, useCallback } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  Scissors,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import type { LyricLine } from "./lrc";
import {
  splitLineIntoWords,
  validateWordTimings,
  hasVerifiedWordTimings,
  type WordTiming,
  makeWordId,
} from "./word-timing";

interface WordTimingEditorProps {
  line: LyricLine;
  currentTime: number; // in seconds
  duration: number; // in seconds
  seek: (seconds: number) => void;
  onUpdateLineWords: (lineId: string, words: WordTiming[]) => void;
  onSelectPrevLine?: () => void;
  onSelectNextLine?: () => void;
  hasPrevLine?: boolean;
  hasNextLine?: boolean;
}

function formatMs(ms: number): string {
  if (ms < 0) return "--:--.--";
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  const cs = Math.floor((ms % 1000) / 10);
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

export default function WordTimingEditor({
  line,
  currentTime,
  seek,
  onUpdateLineWords,
  onSelectPrevLine,
  onSelectNextLine,
  hasPrevLine,
  hasNextLine,
}: WordTimingEditorProps) {
  const currentPlaybackMs = Math.max(0, Math.round(currentTime * 1000));
  const words = useMemo(() => line.words ?? [], [line.words]);
  const [selectedWordIndex, setSelectedWordIndex] = useState<number>(0);

  // Keep selected index in bounds when words change
  useEffect(() => {
    if (words.length === 0) {
      setSelectedWordIndex(0);
    } else if (selectedWordIndex >= words.length) {
      setSelectedWordIndex(words.length - 1);
    }
  }, [words.length, selectedWordIndex]);

  const selectedWord: WordTiming | null = words[selectedWordIndex] ?? null;

  const validation = useMemo(() => {
    return validateWordTimings(words, {
      lineStartMs: line.startMs >= 0 ? line.startMs : undefined,
    });
  }, [words, line.startMs]);

  const isVerified = hasVerifiedWordTimings(line);

  // Split words from line text
  const handleSplitWords = () => {
    const newWords = splitLineIntoWords(line.text, line.id);
    onUpdateLineWords(line.id, newWords);
    setSelectedWordIndex(0);
  };

  // Update a specific word
  const updateWord = useCallback(
    (index: number, patch: Partial<WordTiming>) => {
      const next = words.map((w, i) => (i === index ? { ...w, ...patch } : w));
      onUpdateLineWords(line.id, next);
    },
    [words, line.id, onUpdateLineWords]
  );

  // Stamp current playback time to start of selected word
  const stampWordStart = () => {
    if (selectedWordIndex < 0 || selectedWordIndex >= words.length) return;
    updateWord(selectedWordIndex, { startMs: currentPlaybackMs });
  };

  // Stamp current playback time to end of selected word
  const stampWordEnd = () => {
    if (selectedWordIndex < 0 || selectedWordIndex >= words.length) return;
    updateWord(selectedWordIndex, { endMs: currentPlaybackMs });
  };

  // Quick sequential timing: stamps start of word, or ends current and starts next
  const stampQuickSequential = () => {
    if (words.length === 0) return;
    const current = words[selectedWordIndex];

    if (!current) return;

    if (current.startMs < 0 || current.endMs >= 0) {
      // Start this word
      updateWord(selectedWordIndex, { startMs: currentPlaybackMs, endMs: -1 });
    } else {
      // Finish this word and advance to next word
      const next = words.map((w, i) => {
        if (i === selectedWordIndex) {
          return { ...w, endMs: currentPlaybackMs };
        }
        if (i === selectedWordIndex + 1 && w.startMs < 0) {
          return { ...w, startMs: currentPlaybackMs };
        }
        return w;
      });
      onUpdateLineWords(line.id, next);
      if (selectedWordIndex < words.length - 1) {
        setSelectedWordIndex(selectedWordIndex + 1);
      }
    }
  };

  // Add a new word
  const handleAddWord = () => {
    const newWord: WordTiming = {
      id: makeWordId(line.id, words.length),
      lineId: line.id,
      text: "word",
      startMs: -1,
      endMs: -1,
    };
    const next = [...words, newWord];
    onUpdateLineWords(line.id, next);
    setSelectedWordIndex(next.length - 1);
  };

  // Remove selected word
  const handleDeleteWord = (index: number) => {
    const next = words.filter((_, i) => i !== index);
    onUpdateLineWords(line.id, next);
    if (selectedWordIndex >= next.length) {
      setSelectedWordIndex(Math.max(0, next.length - 1));
    }
  };

  // Clear word timing for this word
  const handleClearSelectedTiming = () => {
    if (selectedWordIndex < 0 || selectedWordIndex >= words.length) return;
    updateWord(selectedWordIndex, { startMs: -1, endMs: -1 });
  };

  // Clear all word timings for this line (reverts to line-level timing fallback)
  const handleClearAllWordTimings = () => {
    onUpdateLineWords(line.id, []);
    setSelectedWordIndex(0);
  };

  return (
    <div className="word-timing-editor" aria-label="Manual Word Timing Editor">
      <div className="word-editor-header">
        <div className="word-editor-title">
          <Clock size={15} />
          <span>WORD-LEVEL TIMING</span>
          <span className={isVerified ? "timing-badge verified" : "timing-badge unverified"}>
            {isVerified ? (
              <>
                <CheckCircle2 size={12} /> VERIFIED TIMINGS
              </>
            ) : (
              <>
                <Sparkles size={12} /> ESTIMATED FALLBACK
              </>
            )}
          </span>
        </div>

        <div className="line-nav-buttons">
          <button
            type="button"
            className="secondary-action nav-btn"
            disabled={!hasPrevLine}
            onClick={onSelectPrevLine}
            title="Previous lyric line"
          >
            <ChevronLeft size={14} /> Line
          </button>
          <button
            type="button"
            className="secondary-action nav-btn"
            disabled={!hasNextLine}
            onClick={onSelectNextLine}
            title="Next lyric line"
          >
            Line <ChevronRight size={14} />
          </button>
        </div>
      </div>

      {words.length === 0 ? (
        <div className="word-editor-empty">
          <p>This line has no individual word timings assigned. Line-level timing is used as a fallback.</p>
          <button type="button" className="primary-action split-btn" onClick={handleSplitWords}>
            <Scissors size={14} /> Split line into words
          </button>
        </div>
      ) : (
        <div className="word-editor-body">
          {/* Word chips timeline */}
          <div className="word-chips-container" role="listbox" aria-label="Word chips">
            {words.map((w, index) => {
              const isSelected = index === selectedWordIndex;
              const hasTiming = w.startMs >= 0 && w.endMs >= w.startMs;
              const isCurrentlyPlaying =
                hasTiming && currentPlaybackMs >= w.startMs && currentPlaybackMs <= w.endMs;
              const hasIssue = validation.issues.some((issue) => issue.wordIndex === index);

              return (
                <button
                  key={w.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`word-chip ${isSelected ? "selected" : ""} ${hasTiming ? "timed" : "untimed"} ${
                    isCurrentlyPlaying ? "active-playing" : ""
                  } ${hasIssue ? "has-issue" : ""}`}
                  onClick={() => {
                    setSelectedWordIndex(index);
                    if (w.startMs >= 0) seek(w.startMs / 1000);
                  }}
                >
                  <span className="word-chip-text">{w.text}</span>
                  <span className="word-chip-timing">
                    {w.startMs >= 0 ? `${formatMs(w.startMs)}` : "[untimed]"}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              className="word-chip add-chip"
              onClick={handleAddWord}
              title="Add word"
            >
              <Plus size={13} />
            </button>
          </div>

          {/* Validation alerts */}
          {validation.errors.length > 0 && (
            <div className="word-validation-alert error" role="alert">
              <AlertTriangle size={14} />
              <span>{validation.errors[0]}</span>
            </div>
          )}
          {validation.warnings.length > 0 && validation.errors.length === 0 && (
            <div className="word-validation-alert warning" role="status">
              <AlertTriangle size={14} />
              <span>{validation.warnings[0]}</span>
            </div>
          )}

          {/* Selected word inspector & controls */}
          {selectedWord && (
            <div className="selected-word-controls">
              <div className="word-control-row">
                <label className="word-text-input">
                  <span>Word</span>
                  <input
                    type="text"
                    value={selectedWord.text}
                    onChange={(e) => updateWord(selectedWordIndex, { text: e.target.value })}
                    aria-label="Selected word text"
                  />
                </label>

                <label className="word-time-input">
                  <span>Start (ms)</span>
                  <input
                    type="number"
                    min={0}
                    step={10}
                    value={selectedWord.startMs < 0 ? "" : selectedWord.startMs}
                    placeholder="Untimed"
                    onChange={(e) =>
                      updateWord(selectedWordIndex, {
                        startMs: e.target.value === "" ? -1 : Math.max(0, Math.round(Number(e.target.value))),
                      })
                    }
                  />
                  <button
                    type="button"
                    className="stamp-btn"
                    onClick={stampWordStart}
                    title="Stamp current playback time as word start"
                  >
                    Stamp
                  </button>
                </label>

                <label className="word-time-input">
                  <span>End (ms)</span>
                  <input
                    type="number"
                    min={0}
                    step={10}
                    value={selectedWord.endMs < 0 ? "" : selectedWord.endMs}
                    placeholder="Untimed"
                    onChange={(e) =>
                      updateWord(selectedWordIndex, {
                        endMs: e.target.value === "" ? -1 : Math.max(0, Math.round(Number(e.target.value))),
                      })
                    }
                  />
                  <button
                    type="button"
                    className="stamp-btn"
                    onClick={stampWordEnd}
                    title="Stamp current playback time as word end"
                  >
                    Stamp
                  </button>
                </label>
              </div>

              <div className="word-action-bar">
                <div className="word-nav-buttons">
                  <button
                    type="button"
                    className="secondary-action"
                    disabled={selectedWordIndex <= 0}
                    onClick={() => {
                      const nextIdx = selectedWordIndex - 1;
                      setSelectedWordIndex(nextIdx);
                      if (words[nextIdx]?.startMs >= 0) seek(words[nextIdx].startMs / 1000);
                    }}
                  >
                    <ChevronLeft size={13} /> Prev word
                  </button>
                  <button
                    type="button"
                    className="secondary-action"
                    disabled={selectedWordIndex >= words.length - 1}
                    onClick={() => {
                      const nextIdx = selectedWordIndex + 1;
                      setSelectedWordIndex(nextIdx);
                      if (words[nextIdx]?.startMs >= 0) seek(words[nextIdx].startMs / 1000);
                    }}
                  >
                    Next word <ChevronRight size={13} />
                  </button>
                </div>

                <div className="word-timing-quick-actions">
                  <button
                    type="button"
                    className="primary-action quick-stamp-btn"
                    onClick={stampQuickSequential}
                    title="Tap while music plays to set word start/end and advance"
                  >
                    <Clock size={13} /> Tap to time word
                  </button>

                  <button
                    type="button"
                    className="secondary-action"
                    onClick={handleClearSelectedTiming}
                    title="Clear timing for this word"
                  >
                    Clear word
                  </button>

                  <button
                    type="button"
                    className="secondary-action delete-word-btn"
                    onClick={() => handleDeleteWord(selectedWordIndex)}
                    title="Delete this word"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Footer toolbar */}
          <div className="word-editor-footer">
            <button
              type="button"
              className="text-action-btn"
              onClick={handleSplitWords}
              title="Re-split line text into words"
            >
              <Scissors size={12} /> Re-split from text
            </button>
            <button
              type="button"
              className="text-action-btn danger"
              onClick={handleClearAllWordTimings}
              title="Revert this line back to line-level timing"
            >
              <RotateCcw size={12} /> Clear all word timings (use line-level fallback)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
