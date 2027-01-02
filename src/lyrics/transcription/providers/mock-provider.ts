import type {
  TranscriptionProvider,
  TranscriptionProviderConfig,
  TranscriptionRequest,
  TranscriptionResponse,
  TranscriptionSegment,
  TranscriptionWord,
} from "../types";

export class MockTranscriptionProvider implements TranscriptionProvider {
  readonly id = "mock";
  readonly name = "Demo / Offline Transcription";
  readonly description = "Generates simulated word-level lyrics for testing and preview without external network calls.";
  readonly isExternal = false;
  readonly supportsWordTimings = true;

  async transcribe(
    request: TranscriptionRequest,
    _config?: TranscriptionProviderConfig
  ): Promise<TranscriptionResponse> {
    request.onProgress?.("Simulating audio transcription...", 25);

    // Simulate short network delay with abort support
    await new Promise<void>((resolve, reject) => {
      if (request.signal?.aborted) {
        reject(new DOMException("Transcription aborted by user.", "AbortError"));
        return;
      }
      const onAbort = () => {
        clearTimeout(timeout);
        reject(new DOMException("Transcription aborted by user.", "AbortError"));
      };
      const timeout = setTimeout(() => {
        request.signal?.removeEventListener("abort", onAbort);
        resolve();
      }, 300);
      request.signal?.addEventListener("abort", onAbort, { once: true });
    });

    request.onProgress?.("Generating word alignments...", 75);

    const baseLines = [
      { text: "Riding on the soundwaves through the night", words: ["Riding", "on", "the", "soundwaves", "through", "the", "night"], startSec: 1.0, durSec: 3.2 },
      { text: "Feel the neon pulse and blinding light", words: ["Feel", "the", "neon", "pulse", "and", "blinding", "light"], startSec: 4.5, durSec: 3.0 },
      { text: "Wavy audio systems in control", words: ["Wavy", "audio", "systems", "in", "control"], startSec: 8.0, durSec: 2.8 },
      { text: "Electric frequencies inside your soul", words: ["Electric", "frequencies", "inside", "your", "soul"], startSec: 11.2, durSec: 3.4 },
    ];

    const segments: TranscriptionSegment[] = baseLines.map((line, idx) => {
      const segStartMs = Math.round(line.startSec * 1000);
      const segEndMs = Math.round((line.startSec + line.durSec) * 1000);
      const wordCount = line.words.length;
      const wordDuration = Math.round((segEndMs - segStartMs) / wordCount);

      const words: TranscriptionWord[] = line.words.map((w, wIdx) => {
        const startMs = segStartMs + wIdx * wordDuration;
        const endMs = startMs + Math.round(wordDuration * 0.9);
        return {
          word: w,
          startMs,
          endMs,
        };
      });

      return {
        id: `mock-seg-${idx}`,
        text: line.text,
        startMs: segStartMs,
        endMs: segEndMs,
        words,
      };
    });

    request.onProgress?.("Complete!", 100);

    return {
      providerId: this.id,
      text: baseLines.map((l) => l.text).join("\n"),
      segments,
      language: "en",
      durationSec: 15,
      hasWordTimings: true,
    };
  }
}
