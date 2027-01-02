import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { Download, FileText, Music2, RefreshCw, Sparkles, Timer, Upload, WandSparkles } from "lucide-react";
import { activeLyricIndex, formatLrcTimestamp, parseLrc, serializeLrc, type LyricLine } from "./lrc";
import { assistWithLyrics, NimoClientError } from "../services/nimo-client";
import {
  computeKaraokeState,
  listKaraokePresets,
  type KaraokePresetId,
} from "./karaoke-registry";
import { hasVerifiedWordTimings, type WordTiming } from "./word-timing";
import WordTimingEditor from "./WordTimingEditor";
import GenerateLyricsModal from "./GenerateLyricsModal";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion";

interface LyricsWorkspaceProps {
  currentTime: number;
  duration: number;
  seek: (seconds: number) => void;
  onLinesChange?: (lines: LyricLine[]) => void;
  timelineTimingEdit?: { id: string; startMs: number; nonce: number } | null;
  externalLines?: LyricLine[];
  activePreset?: KaraokePresetId;
  onPresetChange?: (preset: KaraokePresetId) => void;
  sourceFile?: File | null;
  trackName?: string;
  trackUrl?: string;
}

function makeId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `line-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function LyricsWorkspace({
  currentTime,
  duration,
  seek,
  onLinesChange,
  timelineTimingEdit,
  externalLines,
  activePreset = "pop",
  onPresetChange,
  sourceFile,
  trackName = "",
  trackUrl = "",
}: LyricsWorkspaceProps) {
  const [lines, setLines] = useState<LyricLine[]>(() => externalLines ?? []);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [offsetMs, setOffsetMs] = useState(0);
  const [plainText, setPlainText] = useState("");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [warning, setWarning] = useState("");
  const [showEditor, setShowEditor] = useState(true);
  const [animationPreset, setAnimationPreset] = useState<KaraokePresetId>(activePreset);
  const [isGenerateModalOpen, setIsGenerateModalOpen] = useState(false);
  const reducedMotion = usePrefersReducedMotion();

  const presets = useMemo(() => listKaraokePresets(), []);

  useEffect(() => {
    setAnimationPreset(activePreset);
  }, [activePreset]);

  // Sync external lines from project imports without clobbering local edits
  useEffect(() => {
    if (!externalLines || externalLines.length === 0) return;
    setLines((current) => (current === externalLines ? current : externalLines));
    setSelectedId((currentSelected) => {
      if (currentSelected && externalLines.some((line) => line.id === currentSelected)) {
        return currentSelected;
      }
      return externalLines[0]?.id ?? null;
    });
  }, [externalLines]);

  const activeIndex = useMemo(
    () => activeLyricIndex(lines, Math.max(0, currentTime * 1000 - offsetMs)),
    [lines, currentTime, offsetMs],
  );
  const activeId = activeIndex >= 0 ? lines[activeIndex]?.id : null;
  const previewTimeMs = Math.max(0, currentTime * 1000 - offsetMs);
  const activeLine = activeIndex >= 0 ? lines[activeIndex] : null;
  const nextTimedLine = activeIndex >= 0 ? lines.slice(activeIndex + 1).find((line) => line.startMs >= 0) : null;
  const activeLineStart = activeLine?.startMs ?? 0;
  const lineEnd = nextTimedLine?.startMs ?? Math.max(activeLineStart + 2500, duration * 1000);

  // Compute deterministic animation state from playback clock
  const karaokeState = useMemo(() => {
    return computeKaraokeState(activeLine, previewTimeMs, animationPreset, {
      lineEndMs: lineEnd,
      reducedMotion,
    });
  }, [activeLine, previewTimeMs, animationPreset, lineEnd, reducedMotion]);

  const selectedIndex = useMemo(() => lines.findIndex((line) => line.id === selectedId), [lines, selectedId]);
  const selectedLine = selectedIndex >= 0 ? lines[selectedIndex] : null;
  const hasPrevLine = selectedIndex > 0;
  const hasNextLine = selectedIndex >= 0 && selectedIndex < lines.length - 1;

  const selectPrevLine = useCallback(() => {
    if (hasPrevLine) setSelectedId(lines[selectedIndex - 1].id);
  }, [hasPrevLine, lines, selectedIndex]);

  const selectNextLine = useCallback(() => {
    if (hasNextLine) setSelectedId(lines[selectedIndex + 1].id);
  }, [hasNextLine, lines, selectedIndex]);

  const activeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeId]);

  useEffect(() => {
    onLinesChange?.(lines);
  }, [lines, onLinesChange]);

  useEffect(() => {
    if (!timelineTimingEdit) return;
    setLines((current) => current.map((line) => line.id === timelineTimingEdit.id
      ? { ...line, startMs: Math.max(0, Math.round(timelineTimingEdit.startMs)) }
      : line).sort((a, b) => {
        if (a.startMs < 0) return 1;
        if (b.startMs < 0) return -1;
        return a.startMs - b.startMs;
      }));
    setSelectedId(timelineTimingEdit.id);
    setMessage("Lyric cue timing updated from the Studio timeline.");
    setWarning("");
  }, [timelineTimingEdit]);

  const handlePresetSelect = (presetId: KaraokePresetId) => {
    setAnimationPreset(presetId);
    onPresetChange?.(presetId);
  };

  const importLrc = async (file?: File) => {
    if (!file) return;
    setMessage("");
    setWarning("");
    if (file.size > 1024 * 1024) {
      setWarning("LRC file is larger than 1 MB. Choose a smaller text file.");
      return;
    }
    try {
      const content = await file.text();
      const parsed = parseLrc(content);
      if (!parsed.lines.length) {
        setWarning(parsed.warnings.join(" ") || "No lyric lines were found.");
        return;
      }
      setLines(parsed.lines);
      setSelectedId(parsed.lines[0].id);
      setOffsetMs(0);
      setPlainText(parsed.lines.map((line) => line.text).join("\n"));
      setDraft("");
      setWarning(parsed.warnings.join(" "));
      setMessage(`Imported ${parsed.lines.length} lyric lines from ${file.name}. Embedded LRC offset was applied.`);
    } catch {
      setWarning("Could not read this file. Try a UTF-8 LRC text file.");
    }
  };

  const usePlainText = () => {
    const next = plainText.split(/\r?\n/).map((text) => text.trim()).filter(Boolean)
      .map((text) => ({ id: makeId(), startMs: -1, text }));
    if (!next.length) {
      setWarning("Paste lyrics first, then select Use text.");
      return;
    }
    setLines(next);
    setSelectedId(next[0].id);
    setOffsetMs(0);
    setDraft("");
    setWarning("");
    setMessage(`Loaded ${next.length} untimed lines. Select a line and use Set current time while the song plays.`);
  };

  const updateLine = (id: string, update: Partial<Pick<LyricLine, "text" | "startMs">>) => {
    setLines((current) => current.map((line) => line.id === id ? { ...line, ...update } : line)
      .sort((a, b) => {
        if (a.startMs < 0) return 1;
        if (b.startMs < 0) return -1;
        return a.startMs - b.startMs;
      }));
  };

  const updateLineWords = useCallback((lineId: string, nextWords: WordTiming[]) => {
    setLines((current) => current.map((line) => (line.id === lineId ? { ...line, words: nextWords } : line)));
  }, []);

  const stampSelected = () => {
    if (!selectedLine) {
      setWarning("Select a lyric line first.");
      return;
    }
    updateLine(selectedLine.id, { startMs: Math.max(0, Math.round(currentTime * 1000)) });
    setWarning("");
    setMessage(`Timestamp set to ${formatLrcTimestamp(currentTime * 1000)}.`);
  };

  const exportLrc = () => {
    const content = serializeLrc(lines);
    if (!content) {
      setWarning("No timestamped lines to export. Set line timestamps first.");
      return;
    }
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "wavy-lyrics.lrc";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("Exported timestamped lyrics as LRC.");
  };

  const runNimoAssist = async () => {
    setBusy(true);
    setMessage("");
    setWarning("");
    try {
      const input = lines.length ? lines.map((line) => line.text).join("\n") : plainText;
      const result = await assistWithLyrics(input);
      setDraft(result.text);
      setMessage("NIMO returned an unverified formatting draft. Review it before applying.");
    } catch (error) {
      setWarning(error instanceof NimoClientError ? error.message : "NIMO assistance failed. Your lyrics are unchanged.");
    } finally {
      setBusy(false);
    }
  };

  const applyDraft = () => {
    const next = draft.split(/\r?\n/).map((text) => text.trim()).filter(Boolean)
      .map((text) => ({ id: makeId(), startMs: -1, text }));
    setLines(next);
    setPlainText(draft);
    setSelectedId(next[0]?.id ?? null);
    setOffsetMs(0);
    setDraft("");
    setMessage("Draft applied as untimed text. Existing timestamps were not carried over; sync the lines before export.");
    setWarning("");
  };

  const handleApplyGeneratedLyrics = (generatedLines: LyricLine[]) => {
    setLines(generatedLines);
    if (generatedLines.length > 0) {
      setSelectedId(generatedLines[0].id);
    }
    setOffsetMs(0);
    setMessage(`Generated ${generatedLines.length} synchronized lyric lines with word timings.`);
    setWarning("");
    onLinesChange?.(generatedLines);
  };

  const resetTimings = () => {
    setLines((current) => current.map((line) => ({ ...line, startMs: -1, words: undefined })));
    setOffsetMs(0);
    setMessage("All timestamps cleared. Lyric text was preserved.");
    setWarning("");
  };

  return (
    <div className="info-card lyrics-card lyrics-workspace">
      <div className="card-heading">
        <span><Music2 size={17} /> LYRIC TIMELINE</span>
        <span className="small-status">{lines.length} LINES</span>
      </div>

      <div className="lyrics-toolbar">
        <button className="lyrics-action generate-action" onClick={() => setIsGenerateModalOpen(true)}><WandSparkles size={14} /> Generate lyrics</button>
        <label className="lyrics-action" htmlFor="lrc-input"><Upload size={14} /> Import LRC</label>
        <input id="lrc-input" className="visually-hidden" type="file" accept=".lrc,.txt,text/plain" onChange={(event) => { void importLrc(event.target.files?.[0]); event.currentTarget.value = ""; }} />
        <button className="lyrics-action" onClick={() => setShowEditor((value) => !value)}><FileText size={14} /> {showEditor ? "Hide text input" : "Paste lyrics"}</button>
        <button className="lyrics-action" onClick={exportLrc}><Download size={14} /> Export LRC</button>
        <button className="lyrics-action nimo-action" onClick={() => void runNimoAssist()} disabled={busy}><Sparkles size={14} /> {busy ? "Asking NIMO…" : "NIMO assist"}</button>
      </div>

      {showEditor && <div className="lyrics-input-area">
        <textarea value={plainText} onChange={(event) => setPlainText(event.target.value)} placeholder={"Paste lyrics here, one line at a time…"} aria-label="Paste lyrics text" />
        <button className="secondary-action" onClick={usePlainText}>Use text as untimed lines</button>
      </div>}

      {draft && <div className="nimo-draft">
        <div className="draft-heading"><span><WandSparkles size={15} /> NIMO DRAFT · UNVERIFIED</span><span>Review before applying</span></div>
        <textarea value={draft} onChange={(event) => setDraft(event.target.value)} aria-label="Review NIMO lyric formatting draft" />
        <div className="draft-actions"><button className="secondary-action" onClick={() => setDraft("")}>Discard</button><button className="primary-action" onClick={applyDraft}>Apply draft</button></div>
      </div>}

      {message && <div className="lyrics-notice" role="status">{message}</div>}
      {warning && <div className="lyrics-warning" role="alert">{warning}</div>}

      <div className="offset-control">
        <label htmlFor="lyrics-offset"><Timer size={14} /> Preview offset <strong>{offsetMs > 0 ? "+" : ""}{offsetMs} ms</strong></label>
        <input id="lyrics-offset" type="range" min={-3000} max={3000} step={50} value={offsetMs} onChange={(event) => setOffsetMs(Number(event.target.value))} />
        <button onClick={() => setOffsetMs(0)} aria-label="Reset lyric offset"><RefreshCw size={13} /> Reset</button>
      </div>

      <div className="karaoke-controls" aria-label="Karaoke animation preset">
        <div className="karaoke-controls-heading">
          <span className="eyebrow">WORD ANIMATION PRESET</span>
          <span className={karaokeState.hasVerifiedWords ? "karaoke-status verified" : "karaoke-status estimate"}>
            {karaokeState.hasVerifiedWords ? "Verified word timing" : "Estimated word timing"}
          </span>
        </div>
        <div className="karaoke-preset-list">
          {presets.map((preset) => (
            <button
              key={preset.id}
              className={animationPreset === preset.id ? "karaoke-preset selected" : "karaoke-preset"}
              aria-pressed={animationPreset === preset.id}
              onClick={() => handlePresetSelect(preset.id)}
              title={preset.description}
            >
              {preset.name}
            </button>
          ))}
        </div>
      </div>

      <div className="lyric-current-preview">
        <span className="eyebrow">CURRENT LYRIC · {formatLrcTimestamp(currentTime * 1000)}</span>
        <strong className={`karaoke-word-stage preset-${animationPreset}`} aria-live="off">
          {karaokeState.words.length > 0 ? (
            karaokeState.words.map((w, index) => (
              <span
                key={w.id || `${activeLine?.id}-${index}`}
                className={w.className}
                style={w.style}
              >
                {w.text}{index < karaokeState.words.length - 1 ? " " : ""}
              </span>
            ))
          ) : (
            "No timed line at this position"
          )}
        </strong>
      </div>

      <div className="lyric-line-list" aria-label="Timestamped lyrics">
        {lines.length === 0 && <div className="lyrics-empty">Import an LRC file or paste lyrics to build a synchronized timeline.</div>}
        {lines.map((line) => {
          const isActive = line.id === activeId;
          const isSelected = line.id === selectedId;
          const hasWords = hasVerifiedWordTimings(line);
          return (
            <button
              key={line.id}
              ref={isActive ? activeRef : undefined}
              className={`lyric-line ${isActive ? "is-active" : ""} ${isSelected ? "is-selected" : ""}`}
              onClick={() => {
                setSelectedId(line.id);
                if (line.startMs >= 0) seek(Math.max(0, line.startMs / 1000 + offsetMs / 1000));
              }}
            >
              <span className="lyric-time">{line.startMs >= 0 ? formatLrcTimestamp(line.startMs) : "[--:--.--]"}</span>
              <span className="lyric-line-text">{line.text}</span>
              {hasWords && <span className="word-timing-indicator" title="Has manual word timestamps">WORDS</span>}
              {isActive && <span className="active-tag">NOW</span>}
            </button>
          );
        })}
      </div>

      {selectedLine && (
        <div className="line-inspector">
          <div className="inspector-label">SELECTED LINE</div>
          <label className="line-text-field">
            <span>Text</span>
            <input
              value={selectedLine.text}
              onChange={(event) => updateLine(selectedLine.id, { text: event.target.value })}
              aria-label="Selected lyric text"
            />
          </label>
          <label className="line-text-field">
            <span>Start time (ms)</span>
            <input
              type="number"
              min={0}
              max={duration > 0 ? Math.round(duration * 1000) : undefined}
              step={10}
              value={selectedLine.startMs < 0 ? "" : selectedLine.startMs}
              placeholder="Untimed"
              onChange={(event) =>
                updateLine(selectedLine.id, {
                  startMs: event.target.value === "" ? -1 : Math.max(0, Math.min(Math.round(Number(event.target.value)), duration > 0 ? duration * 1000 : Number.MAX_SAFE_INTEGER)),
                })
              }
            />
          </label>
          <div className="line-inspector-actions">
            <button className="secondary-action" onClick={stampSelected}><Timer size={14} /> Set current time</button>
            <button className="secondary-action" onClick={() => updateLine(selectedLine.id, { startMs: -1 })}>Clear time</button>
            <button className="secondary-action" onClick={resetTimings}>Reset all</button>
          </div>

          {/* Integrated Word Timing Editor */}
          <WordTimingEditor
            line={selectedLine}
            currentTime={currentTime}
            duration={duration}
            seek={seek}
            onUpdateLineWords={updateLineWords}
            onSelectPrevLine={selectPrevLine}
            onSelectNextLine={selectNextLine}
            hasPrevLine={hasPrevLine}
            hasNextLine={hasNextLine}
          />
        </div>
      )}

      <div className="lyrics-footer">
        <span>{lines.filter((line) => line.startMs >= 0).length} timed · {lines.filter((line) => line.startMs < 0).length} untimed · playback {formatLrcTimestamp(currentTime * 1000)}</span>
        <span>Audio remains local</span>
      </div>

      <GenerateLyricsModal
        isOpen={isGenerateModalOpen}
        onClose={() => setIsGenerateModalOpen(false)}
        sourceFile={sourceFile ?? null}
        trackName={trackName}
        trackUrl={trackUrl}
        duration={duration}
        onApplyLyrics={handleApplyGeneratedLyrics}
      />
    </div>
  );
}
