# Wavy — Engineering Roadmap

This roadmap prioritizes a reliable local-first music and lyric-video workflow. Items are not considered complete until the relevant tests and device/browser checks pass.

## Current baseline

- [x] React + TypeScript + Vite foundation.
- [x] Local audio playback, seeking, volume, and five Canvas visualizer modes.
- [x] LRC import/export, line-level timing editor, preview offset, and NIMO text-formatting adapter.
- [x] MP3/audio file selection and browser-supported MP4/WebM/MOV/M4V media input; media audio is routed to Web Audio analysis.
- [x] Five selectable karaoke animation presets with verified word timings or line-interval estimation fallback.
- [x] Local FFmpeg.wasm audio extraction to WAV and MP3; Chromium E2E validates output codec, duration, 44.1 kHz stereo metadata, and audible samples.
- [x] Browser-based Studio video export implementation with project-clocked canvas frames, captured source audio, animated lyric cues, audio-reactive visualizer, progress/cancel, output-size guard, and MP4/WebM encoder detection. Actual browser artifact validation is in CI.

## Phase 1 — Word-level karaoke animation engine

**Goal:** Make each word animate in sync with the song, with selectable independent presets.

- [x] Add a typed animation preset contract and registry.
- [x] Ship Word Pop + Highlight, Bounce, Progressive Color Fill, Blur/Fade Reveal, and Slide/Stagger Reveal presets.
- [x] Add word timing data to the lyric model without breaking existing LRC line timings.
- [x] Support manually assigning word start/end times and an estimated-timing mode clearly marked as estimated.
- [x] Respect reduced-motion preferences and provide font, scale, color, spacing, and intensity controls.
- [x] Test deterministic active-word selection at boundaries and during seeking.

**Acceptance status:** Completed. Typed preset registry implemented for all 5 presets; word timing model validated with sequence/overlap checks; manual timing editor enables quick tap-to-time and playback-stamped start/end times; deterministic clock engine handles seeking/pausing/restarting without drift; reduced-motion preference verified across all presets; project JSON serialization round-trips word timings with backward compatibility for legacy project files. True audio-to-text forced alignment remains scheduled for Phase 5.

## Phase 2 — Media engine and audio extraction

**Goal:** Import audio-only files and videos, then produce a real downloadable audio file from a video source.

- [x] Add browser-supported video containers as media inputs and route their audio through Web Audio analysis.
- [x] Add a dedicated FFmpeg.wasm conversion adapter for client-side conversion where device memory permits.
- [x] Extract the first audio stream from supported video containers to downloadable 44.1 kHz stereo PCM WAV. MP3 encoding option added via libmp3lame; output verification on the loaded WebAssembly build remains pending.
- [x] Provide progress, cancellation, codec/format errors, and a 200 MB source-file guard.
- [x] Keep source files local by default; the conversion does not upload media.
- [x] Add browser-level media fixtures/tests for valid WAV/MP3 output, invalid media, silent videos, cancellation, and output validity.

**Acceptance status:** the WAV/MP3 flow and downloadable outputs pass Chromium E2E checks against generated video fixtures. Codec, duration, sample rate, channel count, and non-silent audio are inspected with ffprobe/FFmpeg. Unsupported codecs can still vary by source and browser/device.

## Phase 3 — Lyric-video studio timeline

- [x] Add project settings: 9:16, 16:9, and 1:1; 720p/1080p resolution presets and 24/30/60 FPS.
- [x] Add separate audio, visualizer, lyrics-cue, and text-overlay timeline lanes.
- [x] Add timeline zoom, 250 ms snapping, draggable/resizable visualizer and overlay clips, lyric cue seeking and direct timestamp editing.
- [x] Add a composition preview for background presets, active lyric cue, timed text overlays, and visualizer-layer timing.
- [x] Autosave project metadata locally and support versioned `.wavy.json` project import/export with schema validation.
- [x] Add a deterministic project-clock renderer for final video frames; frame visuals and lyric cue selection are derived from media time rather than CSS animation.
- [ ] Add image/video backgrounds, typography controls, text outlines/shadows, safe-area guides, and more complete layer styling.

**Acceptance status:** Chromium E2E covers autosave/reload, overlay move/resize, lyric cue timestamp edits, project JSON import/export, and the downloaded video artifact. Media relinking, audio trimming, mobile touch behavior, and full accessibility testing remain outstanding; a project JSON is not a rendered video.

## Phase 4 — MP4 lyric-video export

- [x] Implement a canvas renderer/export adapter with browser encoder capability detection.
- [x] Render lyric cues, overlays, backgrounds, and visualizer frames from the source media clock.
- [x] Capture source audio and combine it with canvas video frames; choose MP4 when supported and clearly fall back to WebM.
- [x] Show render progress, estimate output size, allow cancellation, clean up streams, and revoke temporary object URLs.
- [x] Add Chromium E2E artifact validation for video/audio streams, duration, dimensions, and frame rate.
- [ ] Verify long-form sync and encoder stability across mobile browsers and physical Android devices.

**Implementation status:** browser-based recording now exports a real playable video with source audio, lyric cues, the selected visualizer mode, background, and enabled overlays. MP4 is used only when the browser reports a compatible encoder; WebM is the supported fallback. The short-fixture Chromium E2E checks the downloaded artifact itself.

**Known limitations:** capture runs in real time, so a three-minute song takes about three minutes to export. The renderer uses a deterministic synthetic spectrum when the Web Audio analyser is unavailable. Image/video backgrounds, clip trimming, word-level forced alignment, and Android/browser compatibility checks remain outside this phase.

## Phase 5 — Transcription and word alignment

- [x] Define a provider adapter for speech/music transcription and forced alignment (`TranscriptionProvider`, Whisper API adapter, Mock demo provider).
- [x] Keep provider credentials server-side or temporary runtime-only; never put API secrets in Vite environment variables.
- [x] Request explicit user consent before sending audio to a remote service.
- [x] Preserve original lyrics and show generated results as editable, verified/estimated labeled lines in the lyrics workspace.
- [x] Add multilingual and instrumental/no-vocal handling.
- [x] Automatic client-side extraction of audio from video files before transcription using WebAssembly FFmpeg.

**Acceptance status:** Completed. The provider adapter architecture separates speech recognition, word alignment, and UI responsibilities. Whisper-compatible endpoints (local whisper.cpp/faster-whisper servers or remote proxies) and offline simulation providers generate validated line and word timestamps. Explicit consent dialog warns users before any external network transmission. Estimates and model-verified timestamps are clearly labeled and editable in the WordTimingEditor. Full Vitest unit tests and Playwright browser E2E test cover the flow end-to-end.

## Phase 6 — Android and release hardening

- [ ] Package the web app with Capacitor and test file pickers, playback, storage, and export on physical Android devices.
- [ ] Use capability adapters for browser vs. Android encoder differences.
- [ ] Add accessibility checks, mobile memory limits, error reporting without media contents, and offline behavior.
- [x] Add CI coverage for typecheck, unit tests, production build, Chromium E2E, and media artifact verification.
- [ ] Document supported codecs/devices and release process.

## Architecture principles

1. **Adapters over lock-in:** media conversion, rendering, transcription, and storage should have independent interfaces.
2. **Local-first:** media stays on device unless the user explicitly chooses a remote provider.
3. **No false capability claims:** playback is not extraction; preview is not export; line timing is not word alignment.
4. **One rendering engine:** preview and export should share the same animation logic.
5. **Test the artifact:** verify the exported media itself, not only that a download was triggered.
