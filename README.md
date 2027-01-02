# Wavy

Wavy is a local-first music player, audio-reactive visualizer, and lyric-video studio built with React, TypeScript, and Vite.

## What's included

- **Local audio & video playback:** Import MP3, WAV, OGG, M4A, AAC, FLAC, OPUS, or browser-supported MP4/WebM/MOV/M4V files; media audio is routed through the Web Audio API analyser locally without uploading.
- **Five Canvas 2D visualizers:** Oscilloscope, Spectrum, Stepped, Sawtooth, and Decay.
- **In-browser audio extraction (WAV / MP3):** Extract the first audio stream from video containers to 44.1 kHz stereo PCM WAV or MP3 using FFmpeg WebAssembly, with progress, cancellation, codec error reporting, and a 200 MB source-size guard.
- **Lyrics & word-level karaoke engine:**
  - LRC import/export with multi-timestamp, metadata, and `[offset:]` support.
  - Playback-synchronized lyric highlighting, line seek, manual timestamp editor, and temporary preview offset.
  - Five karaoke animation presets (**Word Pop + Highlight**, **Bounce**, **Progressive Color Fill**, **Blur/Fade Reveal**, **Slide/Stagger Reveal**) synchronized across the Lyrics workspace, Studio preview, and Video Export, with `prefers-reduced-motion` support.
  - Manual word-timing editor with tap-to-time, overlap/order validation, and estimated-timing fallback.
- **Automatic lyrics generation (optional):** Provider adapter supporting a local/remote NIMO-CORE backend (`POST /api/nimo/transcribe`), OpenAI Whisper-compatible endpoints, and an offline Demo provider, with explicit external-transmission consent and automatic client-side video audio extraction.
- **Studio timeline & local video export:**
  - 16:9, 9:16, and 1:1 aspect ratios, 720p/1080p presets, 24/30/60 FPS, and four background themes.
  - Multi-track timeline (Audio, Visualizer, Lyrics, Overlays) with live playhead, click-to-seek, 250 ms snapping, draggable/resizable clips, local autosave, and versioned `.wavy.json` project import/export.
  - Real-time Canvas video export combining background, visualizer, animated karaoke lyrics, text overlays, and captured source audio (MP4 when supported, WebM fallback).
- **Optional NIMO-CORE text-formatting assist:** Explicit user-triggered lyric formatting via `POST /api/nimo/chat` with review/apply workflow.

## Requirements

- **Node.js** >= 20.19.0
- **npm** 10+ (or compatible package manager)
- **Optional (for full media E2E tests):** `ffmpeg` / `ffprobe` and Playwright Chromium

## Setup

1. Clone the repository and install dependencies:

```bash
git clone https://github.com/manav193/Wavy.git
cd Wavy
npm ci
```

2. (Optional) Configure NIMO-CORE integration by copying `.env.example` to `.env`:

```bash
cp .env.example .env
```

Set `VITE_NIMO_API_BASE_URL` in `.env` to your NIMO-CORE base URL (for example `http://localhost:8787`). Never store API keys or secrets in `VITE_*` variables. All core playback, visualization, lyrics editing, and video export features work locally without `.env` or a backend (in-browser FFmpeg audio extraction fetches `@ffmpeg/core` WebAssembly assets from jsDelivr on first use while keeping your media files on-device).

## Run locally

```bash
# Start the Vite development server (http://localhost:5173)
npm run dev

# Build for production
npm run build

# Preview the production build locally (http://localhost:4173)
npm run preview
```

## Testing & quality checks

```bash
# TypeScript typecheck
npm run typecheck

# Unit tests (Vitest)
npm test

# Production build
npm run build

# Browser E2E tests (Playwright Chromium)
npx playwright install chromium
npm run test:e2e
```

Media-fixture E2E tests (WAV/MP3 extraction and video export artifact inspection) run automatically when `tests/fixtures/sample.mp4` and `tests/fixtures/sample-silent.mp4` exist (and are skipped otherwise). The GitHub Actions workflow generates these fixtures with FFmpeg, runs the full Playwright suite, and validates output codec, duration, dimensions, frame rate, and audible signal with `ffprobe`/`ffmpeg`.

## Roadmap

1. [x] Word-level karaoke animation engine with typed preset registry and manual timing editor.
2. [x] Media engine and client-side audio extraction (WAV/MP3).
3. [x] Studio multi-track timeline and local browser video rendering/export.
4. [x] Optional NIMO-CORE lyric formatting adapter and provider-based transcription/word-alignment pipeline.
5. [ ] Package for Android with Capacitor and validate encoders/storage on physical devices.

See [docs/ROADMAP.md](docs/ROADMAP.md), [docs/LYRICS_PIPELINE.md](docs/LYRICS_PIPELINE.md), and [docs/QA_AUDIT.md](docs/QA_AUDIT.md) for architecture details and QA verification history.
