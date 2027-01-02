import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Download, Film, Grid2X2, MoveHorizontal, Music2, Plus, RotateCcw, SkipBack, Settings2, Sparkles, Type, Upload, Waves } from "lucide-react";
import type { LyricLine } from "../lyrics/lrc";
import AudioCanvas, { type VisualizerMode } from "../visualizer/AudioCanvas";
import VideoExporter from "./VideoExporter";
import {
  createDefaultProject,
  getCanvasDimensions,
  normalizeClip,
  parseStudioProject,
  PROJECT_STORAGE_KEY,
  snapSeconds,
  type StudioClip,
  type StudioProject,
  type StudioTrackKind,
} from "./model";
import { computeKaraokeState, type KaraokePresetId } from "../lyrics/karaoke-registry";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion";

interface StudioTimelineProps {
  currentTime: number;
  duration: number;
  seek: (seconds: number) => void;
  trackName: string;
  trackUrl: string;
  lyricLines: LyricLine[];
  onMoveLyric: (id: string, startMs: number) => void;
  onImportLyrics?: (lines: LyricLine[]) => void;
  analyser: AnalyserNode | null;
  playing: boolean;
  visualizerMode: VisualizerMode;
  karaokePreset?: KaraokePresetId;
  onKaraokePresetChange?: (preset: KaraokePresetId) => void;
}

type DragMode = "move" | "resize";
interface DragState {
  clipId: string;
  mode: DragMode;
  startX: number;
  initialStart: number;
  initialDuration: number;
}

const TRACKS: { id: StudioTrackKind | "lyrics"; label: string; icon: typeof Music2; hint: string }[] = [
  { id: "audio", label: "Audio", icon: Music2, hint: "Source media" },
  { id: "visualizer", label: "Visualizer", icon: Waves, hint: "Reactive layer" },
  { id: "lyrics", label: "Lyrics", icon: Type, hint: "LRC cue points" },
  { id: "overlay", label: "Overlays", icon: Film, hint: "Move / resize clips" },
];

function readSavedProject(): StudioProject {
  if (typeof window === "undefined") return createDefaultProject();
  try {
    const saved = window.localStorage.getItem(PROJECT_STORAGE_KEY);
    return saved ? parseStudioProject(saved) : createDefaultProject();
  } catch {
    return createDefaultProject();
  }
}

function timeLabel(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const minutes = Math.floor(safe / 60);
  const rest = (safe % 60).toFixed(1).padStart(4, "0");
  return `${String(minutes).padStart(2, "0")}:${rest}`;
}

function makeId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function StudioTimeline({
  currentTime,
  duration,
  seek,
  trackName: _trackName,
  trackUrl,
  lyricLines,
  onMoveLyric,
  onImportLyrics,
  analyser,
  playing,
  visualizerMode,
  karaokePreset,
  onKaraokePresetChange,
}: StudioTimelineProps) {
  const [project, setProject] = useState<StudioProject>(readSavedProject);
  const [selectedClipId, setSelectedClipId] = useState<string | null>("overlay-title");
  const [notice, setNotice] = useState("");
  const [warning, setWarning] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [showSettings, setShowSettings] = useState(true);
  const reducedMotion = usePrefersReducedMotion();
  const dragRef = useRef<DragState | null>(null);
  const laneRefs = useRef<Partial<Record<StudioTrackKind, HTMLDivElement | null>>>({});
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try { window.localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(project)); }
    catch { setWarning("Autosave is unavailable in this browser storage context. Export a project JSON backup."); }
  }, [project]);

  const prevExternalPresetRef = useRef(karaokePreset);

  // Sync external karaoke preset selection from LyricsWorkspace when it changes after mount
  useEffect(() => {
    if (karaokePreset && karaokePreset !== prevExternalPresetRef.current) {
      prevExternalPresetRef.current = karaokePreset;
      setProject((current) => (current.karaokePreset === karaokePreset ? current : { ...current, karaokePreset }));
    }
  }, [karaokePreset]);

  // Propagate saved/imported preset upward to keep LyricsWorkspace aligned
  useEffect(() => {
    if (project.karaokePreset) {
      onKaraokePresetChange?.(project.karaokePreset);
    }
  }, [project.karaokePreset, onKaraokePresetChange]);

  useEffect(() => {
    if (selectedClipId && project.clips.some((clip) => clip.id === selectedClipId)) return;
    setSelectedClipId(project.clips.find((clip) => clip.track === "overlay")?.id ?? null);
  }, [project.clips, selectedClipId]);

  useEffect(() => {
    if (duration <= 0) return;
    setProject((current) => {
      let changed = false;
      const clips = current.clips.map((clip) => {
        if (clip.track === "audio") {
          if (clip.startSec !== 0 || Math.abs(clip.durationSec - duration) > 0.01) {
            changed = true;
            return { ...clip, startSec: 0, durationSec: duration };
          }
          return clip;
        }
        const normalized = normalizeClip(clip, duration, current.snapEnabled);
        if (normalized.startSec !== clip.startSec || normalized.durationSec !== clip.durationSec) changed = true;
        return normalized;
      });
      return changed ? { ...current, clips } : current;
    });
  }, [duration]);

  const safeDuration = Math.max(1, duration || 60);
  const playheadPercent = Math.max(0, Math.min(100, (currentTime / safeDuration) * 100));
  const timelineWidth = Math.max(720, safeDuration * project.pixelsPerSecond);
  const timelineLaneWidth = Math.max(616, timelineWidth - 104);
  const selectedClip = project.clips.find((clip) => clip.id === selectedClipId) ?? null;
  const activeLyricIndex = useMemo(() => {
    let activeIdx = -1;
    for (let i = 0; i < lyricLines.length; i++) {
      if (lyricLines[i].startMs < 0) continue;
      if (lyricLines[i].startMs <= currentTime * 1000) activeIdx = i;
      else break;
    }
    return activeIdx;
  }, [lyricLines, currentTime]);
  const activeLyric = activeLyricIndex >= 0 ? lyricLines[activeLyricIndex] : null;
  const nextTimedLyric = activeLyricIndex >= 0 ? lyricLines.slice(activeLyricIndex + 1).find((line) => line.startMs >= 0) : null;
  const activeLineEndMs = nextTimedLyric?.startMs ?? (activeLyric ? Math.max(activeLyric.startMs + 2500, duration * 1000) : undefined);

  const previewKaraokeState = useMemo(() => {
    return computeKaraokeState(activeLyric, currentTime * 1000, project.karaokePreset ?? "pop", {
      lineEndMs: activeLineEndMs,
      reducedMotion,
    });
  }, [activeLyric, currentTime, project.karaokePreset, activeLineEndMs, reducedMotion]);

  const visualizerIsActive = project.showVisualizer && project.clips.some((clip) => clip.track === "visualizer" && clip.enabled && currentTime >= clip.startSec && currentTime <= clip.startSec + clip.durationSec);
  const activeOverlay = project.clips.find((clip) =>
    clip.track === "overlay" && clip.enabled && currentTime >= clip.startSec && currentTime <= clip.startSec + clip.durationSec && clip.text?.trim(),
  );
  const dimensions = getCanvasDimensions(project.aspectRatio, project.resolution);
  const previewClass = `studio-preview background-${project.background}`;

  const updateProject = (patch: Partial<StudioProject>) => setProject((current) => ({ ...current, ...patch }));
  const updateClip = (id: string, patch: Partial<StudioClip>) => setProject((current) => ({
    ...current,
    clips: current.clips.map((clip) => clip.id === id
      ? normalizeClip({ ...clip, ...patch }, safeDuration, current.snapEnabled)
      : clip),
  }));

  const beginDrag = (event: ReactPointerEvent<HTMLElement>, clip: StudioClip, mode: DragMode = "move") => {
    if (event.button !== 0 || clip.track === "audio") return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { clipId: clip.id, mode, startX: event.clientX, initialStart: clip.startSec, initialDuration: clip.durationSec };
    setSelectedClipId(clip.id);
    setIsDragging(true);
  };

  const moveDrag = (event: ReactPointerEvent<HTMLElement>, track: StudioTrackKind) => {
    const drag = dragRef.current;
    const lane = laneRefs.current[track];
    if (!drag || !lane) return;
    const width = lane.getBoundingClientRect().width;
    if (width <= 0) return;
    const deltaSeconds = (event.clientX - drag.startX) / width * safeDuration;
    const nextStart = drag.mode === "move" ? drag.initialStart + deltaSeconds : drag.initialStart;
    const nextDuration = drag.mode === "resize" ? drag.initialDuration + deltaSeconds : drag.initialDuration;
    updateClip(drag.clipId, {
      startSec: Math.max(0, Math.min(safeDuration - 0.25, nextStart)),
      durationSec: Math.max(0.25, Math.min(safeDuration - drag.initialStart, nextDuration)),
    });
  };

  const endDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    setIsDragging(false);
  };

  const addOverlay = () => {
    const id = makeId();
    const clip: StudioClip = {
      id,
      track: "overlay",
      name: `Overlay ${trackClips("overlay").length + 1}`,
      startSec: snapSeconds(currentTime, project.snapEnabled),
      durationSec: 4,
      enabled: true,
      text: "NEW OVERLAY",
    };
    setProject((current) => ({ ...current, clips: [...current.clips, normalizeClip(clip, safeDuration, current.snapEnabled)] }));
    setSelectedClipId(id);
    setNotice("Added text overlay clip.");
    setWarning("");
  };

  const removeClip = (id: string) => {
    setProject((current) => ({ ...current, clips: current.clips.filter((clip) => clip.id !== id) }));
    if (selectedClipId === id) setSelectedClipId(null);
    setNotice("Removed timeline clip.");
    setWarning("");
  };

  const exportProject = () => {
    const toExport: StudioProject = {
      ...project,
      lyrics: lyricLines,
    };
    const blob = new Blob([JSON.stringify(toExport, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${project.name.trim().replace(/[^a-z0-9-_]+/gi, "-").replace(/^-|-$/g, "") || "wavy-project"}.wavy.json`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice("Project JSON exported. This saves settings and timeline metadata, not the source media or a rendered video.");
    setWarning("");
  };

  const importProject = async (file?: File) => {
    if (!file) return;
    if (file.size > 1024 * 1024) {
      setWarning("Project JSON is larger than 1 MB.");
      return;
    }
    try {
      const parsed = parseStudioProject(await file.text());
      const imported = { ...parsed, clips: parsed.clips.map((clip) => normalizeClip(clip, safeDuration, parsed.snapEnabled)) };
      setProject(imported);
      setSelectedClipId(imported.clips.find((clip) => clip.track === "overlay")?.id ?? null);
      if (parsed.lyrics && parsed.lyrics.length > 0 && onImportLyrics) {
        onImportLyrics(parsed.lyrics);
      }
      setNotice("Project settings and timeline imported. Re-import the source media separately; media bytes are not embedded in the project file.");
      setWarning("");
    } catch (error) {
      setWarning(error instanceof Error ? error.message : "Could not import this project.");
    } finally {
      if (importRef.current) importRef.current.value = "";
    }
  };

  const resetProject = () => {
    if (!window.confirm("Reset Studio settings and timeline to defaults? This does not delete your media or lyric source.")) return;
    setProject(createDefaultProject());
    setSelectedClipId("overlay-title");
    setNotice("Studio project reset.");
    setWarning("");
  };

  const trackClips = (track: StudioTrackKind) => project.clips.filter((clip) => clip.track === track);

  return (
    <section className="info-card studio-workspace" aria-labelledby="studio-heading">
      <div className="card-heading">
        <span><Film size={17} /> STUDIO TIMELINE</span>
        <span className="small-status">PHASE 4 · VIDEO EXPORT</span>
      </div>
      <div className="studio-header">
        <div>
          <div className="eyebrow">PROJECT WORKSPACE</div>
          <h2 id="studio-heading">Build your lyric video.</h2>
          <p>Arrange visual layers and lyric cues on a shared timeline. Preview and project metadata are local to this browser.</p>
        </div>
        <div className="studio-project-actions">
          <button className="secondary-action" onClick={exportProject}><Download size={14} /> Export project</button>
          <button className="secondary-action" onClick={() => importRef.current?.click()}><Upload size={14} /> Import project</button>
          <input ref={importRef} type="file" accept=".json,.wavy.json,application/json" className="visually-hidden" onChange={(event) => void importProject(event.target.files?.[0])} />
        </div>
      </div>

      <div className="studio-layout">
        <div className="studio-preview-column">
          <div className="studio-preview-top">
            <span className="eyebrow">LIVE COMPOSITION PREVIEW</span>
            <span className="studio-dimensions">{dimensions.width} × {dimensions.height} · {project.frameRate} FPS</span>
          </div>
          <div className={previewClass} style={{ aspectRatio: project.aspectRatio.replace(":", " / ") }}>
            <div className="studio-preview-grid" />
            {visualizerIsActive && <div className="studio-preview-visualizer" aria-label="Audio-reactive preview visualizer"><AudioCanvas analyser={analyser} mode={visualizerMode} playing={playing} compact /></div>}
            {project.showLyrics && (
              <div className={`studio-preview-lyrics preset-${project.karaokePreset ?? "pop"}`}>
                {previewKaraokeState.words.length > 0 ? (
                  previewKaraokeState.words.map((w, index) => (
                    <span key={w.id || index} className={w.className} style={w.style}>
                      {w.text}{index < previewKaraokeState.words.length - 1 ? " " : ""}
                    </span>
                  ))
                ) : (
                  activeLyric?.text ?? "Your lyrics appear here"
                )}
              </div>
            )}
            {activeOverlay?.text && <div className="studio-preview-overlay">{activeOverlay.text}</div>}
            <span className="studio-preview-time">{timeLabel(currentTime)}</span>
          </div>
          <div className="studio-preview-note">Live preview · final export uses the project clock and captured source audio</div>
        </div>

        <div className="studio-settings">
          <div className="studio-settings-heading">
            <span><Settings2 size={15} /> PROJECT SETTINGS</span>
            <button className="studio-icon-action" aria-label={showSettings ? "Collapse project settings" : "Expand project settings"} onClick={() => setShowSettings((value) => !value)}><Grid2X2 size={15} /></button>
          </div>
          {showSettings && <>
            <label className="studio-field"><span>Project name</span><input maxLength={120} value={project.name} onChange={(event) => updateProject({ name: event.target.value })} /></label>
            <label className="studio-field"><span>Canvas ratio</span><select value={project.aspectRatio} onChange={(event) => updateProject({ aspectRatio: event.target.value as StudioProject["aspectRatio"] })}><option value="16:9">16:9 · YouTube</option><option value="9:16">9:16 · Shorts / Reels</option><option value="1:1">1:1 · Square</option></select></label>
            <label className="studio-field"><span>Resolution preset</span><select value={project.resolution} onChange={(event) => updateProject({ resolution: Number(event.target.value) as StudioProject["resolution"] })}><option value={720}>720p</option><option value={1080}>1080p</option></select></label>
            <label className="studio-field"><span>Frame rate</span><select value={project.frameRate} onChange={(event) => updateProject({ frameRate: Number(event.target.value) as StudioProject["frameRate"] })}><option value={24}>24 FPS</option><option value={30}>30 FPS</option><option value={60}>60 FPS</option></select></label>
            <label className="studio-field"><span>Background</span><select value={project.background} onChange={(event) => updateProject({ background: event.target.value as StudioProject["background"] })}><option value="midnight">Midnight reactor</option><option value="aurora">Aurora green</option><option value="sunset">Sunset glow</option><option value="paper">Warm paper</option></select></label>
            <label className="studio-field"><span>Karaoke animation</span><select value={project.karaokePreset ?? "pop"} onChange={(event) => updateProject({ karaokePreset: event.target.value as KaraokePresetId })}><option value="pop">Word Pop + Highlight</option><option value="bounce">Bounce</option><option value="fill">Progressive Color Fill</option><option value="fade">Blur/Fade Reveal</option><option value="slide">Slide/Stagger Reveal</option></select></label>
            <label className="studio-toggle"><input type="checkbox" checked={project.showVisualizer} onChange={(event) => updateProject({ showVisualizer: event.target.checked })} /> Show visualizer layer</label>
            <label className="studio-toggle"><input type="checkbox" checked={project.showLyrics} onChange={(event) => updateProject({ showLyrics: event.target.checked })} /> Show lyric layer</label>
            <label className="studio-toggle"><input type="checkbox" checked={project.snapEnabled} onChange={(event) => updateProject({ snapEnabled: event.target.checked })} /> Snap edits to 250 ms</label>
            <label className="studio-field"><span>Timeline zoom · {project.pixelsPerSecond} px/s</span><input type="range" min={18} max={120} step={3} value={project.pixelsPerSecond} onChange={(event) => updateProject({ pixelsPerSecond: Number(event.target.value) })} /></label>
          </>}
          <div className="studio-settings-footer"><span><span className="status-light" /> AUTO-SAVED LOCALLY</span><button onClick={resetProject}><RotateCcw size={12} /> Reset</button></div>
        </div>
      </div>

      <VideoExporter project={project} lyricLines={lyricLines} trackUrl={trackUrl} duration={duration} visualizerMode={visualizerMode} />

      <div className="studio-timeline-toolbar">
        <div className="studio-timeline-title"><span><MoveHorizontal size={15} /> MULTI-TRACK TIMELINE</span><span>{timeLabel(currentTime)} / {timeLabel(duration)}</span></div>
        <div className="studio-toolbar-actions">
          <button className="secondary-action" onClick={addOverlay}><Plus size={13} /> Add text overlay</button>
          <button className="secondary-action" onClick={() => seek(0)}><SkipBack size={13} /> Go to start</button>
        </div>
      </div>

      <div className="studio-tracks-scroll" style={{ width: "100%" }}>
        <div className="studio-tracks-canvas" style={{ width: `${timelineWidth}px` }}>
          {TRACKS.map((track) => {
            const Icon = track.icon;
            return (
              <div key={track.id} className="studio-track-row">
                <div className="studio-track-header">
                  <span><Icon size={13} /> {track.label}</span>
                  <small>{track.hint}</small>
                </div>

                {track.id === "lyrics" ? <div
                  className="studio-track-lane studio-lyric-lane"
                  onClick={(event) => {
                    if (event.target !== event.currentTarget) return;
                    const rect = event.currentTarget.getBoundingClientRect();
                    if (rect.width > 0) seek(Math.max(0, Math.min(safeDuration, ((event.clientX - rect.left) / rect.width) * safeDuration)));
                  }}
                >
                  <div className="studio-playhead" aria-hidden="true" style={{ left: `${playheadPercent}%` }} />
                  {lyricLines.filter((line) => line.startMs >= 0 && line.startMs <= safeDuration * 1000).map((line) => {
                    const left = Math.max(0, Math.min(100, (line.startMs / 1000 / safeDuration) * 100));
                    const nextLine = lyricLines.find((item) => item.startMs > line.startMs);
                    const width = Math.max(2, Math.min(100 - left, (((nextLine?.startMs ?? (line.startMs + 2000)) - line.startMs) / 1000 / safeDuration) * 100));
                    return <button key={line.id} className="studio-lyric-cue" title={`${timeLabel(line.startMs / 1000)} · ${line.text}`} style={{ left: `${left}%`, width: `${width}%` }} onClick={() => seek(line.startMs / 1000)} onDoubleClick={() => {
                      const next = window.prompt("Set lyric start time (seconds)", String((line.startMs / 1000).toFixed(2)));
                      if (next !== null && next.trim() && Number.isFinite(Number(next))) onMoveLyric(line.id, snapSeconds(Math.max(0, Math.min(duration || Number(next), Number(next))), project.snapEnabled) * 1000);
                    }}><span>{line.text}</span></button>;
                  })}
                  {lyricLines.every((line) => line.startMs < 0) && <span className="studio-empty-lane">Import or timestamp lyrics to see cue points</span>}
                </div> : <div
                  ref={(element) => { if (track.id !== "lyrics") laneRefs.current[track.id] = element; }}
                  className="studio-track-lane"
                  style={{ width: `${timelineLaneWidth}px` }}
                  onClick={(event) => {
                    if (event.target !== event.currentTarget) return;
                    const rect = event.currentTarget.getBoundingClientRect();
                    if (rect.width > 0) seek(Math.max(0, Math.min(safeDuration, ((event.clientX - rect.left) / rect.width) * safeDuration)));
                  }}
                >
                  <div className="studio-playhead" aria-hidden="true" style={{ left: `${playheadPercent}%` }} />
                  {trackClips(track.id).map((clip) => {
                    const left = Math.max(0, Math.min(100, (clip.startSec / safeDuration) * 100));
                    const width = Math.max(2, Math.min(100 - left, (clip.durationSec / safeDuration) * 100));
                    const isSelected = selectedClipId === clip.id;
                    return (
                      <button
                        key={clip.id}
                        type="button"
                        aria-label={`Clip: ${clip.name}`}
                        className={`studio-clip studio-clip-${clip.track} ${isSelected ? "selected" : ""} ${clip.enabled ? "" : "disabled"} ${isDragging && dragRef.current?.clipId === clip.id ? "dragging" : ""}`}
                        style={{ left: `${left}%`, width: `${width}%` }}
                        onClick={() => setSelectedClipId(clip.id)}
                        onPointerDown={(event) => beginDrag(event, clip, "move")}
                        onPointerMove={(event) => moveDrag(event, clip.track)}
                        onPointerUp={endDrag}
                        onPointerCancel={endDrag}
                      >
                        <span className="studio-clip-title">{clip.name}</span>
                        {clip.track === "overlay" && <span
                          className="studio-clip-resize"
                          role="slider"
                          aria-label={`Resize ${clip.name}`}
                          aria-valuenow={clip.durationSec}
                          tabIndex={0}
                          onPointerDown={(event) => beginDrag(event, clip, "resize")}
                          onPointerMove={(event) => moveDrag(event, clip.track)}
                          onPointerUp={endDrag}
                          onPointerCancel={endDrag}
                        />}
                      </button>
                    );
                  })}
                </div>}
              </div>
            );
          })}
        </div>
      </div>

      {selectedClip && selectedClip.track === "overlay" && (
        <div className="studio-inspector">
          <div className="inspector-label">SELECTED CLIP · {selectedClip.name}</div>
          <div className="studio-inspector-grid">
            <label className="studio-field"><span>Overlay text</span><input maxLength={240} value={selectedClip.text ?? ""} onChange={(event) => updateClip(selectedClip.id, { text: event.target.value })} /></label>
            <label className="studio-field"><span>Start · seconds</span><input type="number" step={0.25} min={0} max={safeDuration} value={Number(selectedClip.startSec.toFixed(2))} onChange={(event) => updateClip(selectedClip.id, { startSec: Number(event.target.value) })} /></label>
            <label className="studio-field"><span>Duration · seconds</span><input type="number" step={0.25} min={0.25} max={safeDuration} value={Number(selectedClip.durationSec.toFixed(2))} onChange={(event) => updateClip(selectedClip.id, { durationSec: Number(event.target.value) })} /></label>
            <div className="studio-clip-actions">
              <label className="studio-toggle"><input type="checkbox" checked={selectedClip.enabled} onChange={(event) => updateClip(selectedClip.id, { enabled: event.target.checked })} /> Enabled</label>
              <button className="secondary-action danger" onClick={() => removeClip(selectedClip.id)}>Delete clip</button>
            </div>
          </div>
          <p className="studio-inspector-help">Drag a clip to move it; drag its right handle to change its duration. Double-click a lyric cue to adjust its start time.</p>
        </div>
      )}
      {notice && <div className="lyrics-notice" role="status">{notice}</div>}
      {warning && <div className="lyrics-warning" role="alert">{warning}</div>}
      <div className="studio-footnote"><Sparkles size={13} /> Project settings auto-save in this browser. Exported .wavy.json files contain timeline metadata and word timings - source media is never embedded. Video export records the rendered canvas in real time; MP4 is used only when the browser exposes a compatible encoder, otherwise the download is WebM.</div>
    </section>
  );
}
