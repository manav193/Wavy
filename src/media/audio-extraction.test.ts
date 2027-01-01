import { describe, expect, it } from "vitest";
import {
  formatBytes,
  getErrorMessage,
  getExtractionInputName,
  getExtractionMimeType,
  getExtractionOutputName,
  getFileExtension,
  isSupportedVideoFile,
  MAX_EXTRACTION_BYTES,
  prepareAudioForTranscription,
} from "./audio-extraction";

describe("media file helpers", () => {
  it("normalizes file extensions and handles extensionless names", () => {
    expect(getFileExtension("CLIP.MP4")).toBe("mp4");
    expect(getFileExtension("audio")).toBe("");
  });

  it("recognizes video files by MIME type or supported extension", () => {
    expect(isSupportedVideoFile({ name: "clip.mp4", type: "" })).toBe(true);
    expect(isSupportedVideoFile({ name: "clip.unknown", type: "video/example" })).toBe(true);
    expect(isSupportedVideoFile({ name: "song.mp3", type: "audio/mpeg" })).toBe(false);
  });

  it("uses a safe deterministic input name for FFmpeg", () => {
    expect(getExtractionInputName("../../my clip.MOV")).toBe("source.mov");
    expect(getExtractionInputName("odd-name.unknown")).toBe("source.media");
  });

  it("creates matching download names and MIME types for both formats", () => {
    expect(getExtractionOutputName("concert.final.mp4", "wav")).toBe("concert.final.wav");
    expect(getExtractionOutputName("concert.final.mp4", "mp3")).toBe("concert.final.mp3");
    expect(getExtractionOutputName(".mp4", "wav")).toBe("wavy-extracted-audio.wav");
    expect(getExtractionMimeType("wav")).toBe("audio/wav");
    expect(getExtractionMimeType("mp3")).toBe("audio/mpeg");
  });

  it("preserves native, string, and serialized FFmpeg errors", () => {
    expect(getErrorMessage(new Error("decoder failed"))).toBe("decoder failed");
    expect(getErrorMessage("worker failed")).toBe("worker failed");
    expect(getErrorMessage({ message: "missing audio stream" })).toBe("missing audio stream");
    expect(getErrorMessage({ code: 7 })).toBe('{"code":7}');
    expect(getErrorMessage(null)).toBe("Unexpected conversion error.");
  });

  it("formats sizes and defines a 200 MB safety cap", () => {
    expect(formatBytes(1024)).toBe("1 KB");
    expect(formatBytes(2 * 1024 * 1024)).toBe("2.0 MB");
    expect(MAX_EXTRACTION_BYTES).toBe(200 * 1024 * 1024);
    expect(formatBytes(Number.NaN)).toBe("Unknown size");
  });

  it("passes audio-only files through without invoking FFmpeg", async () => {
    const audioFile = new File(["dummy-mp3"], "track.mp3", { type: "audio/mpeg" });
    const result = await prepareAudioForTranscription(audioFile);
    expect(result.audioBlob).toBe(audioFile);
    expect(result.fileName).toBe("track.mp3");
  });

  it("rejects oversized video files before loading FFmpeg", async () => {
    const oversizedVideo = {
      name: "huge.mp4",
      type: "video/mp4",
      size: MAX_EXTRACTION_BYTES + 1,
    } as File;
    await expect(prepareAudioForTranscription(oversizedVideo)).rejects.toThrow(/extraction limit/i);
  });

  it("honors an already-aborted signal before loading FFmpeg", async () => {
    const videoFile = new File(["dummy"], "clip.mp4", { type: "video/mp4" });
    const controller = new AbortController();
    controller.abort();
    await expect(prepareAudioForTranscription(videoFile, { signal: controller.signal })).rejects.toThrow(/cancelled/i);
  });
});
