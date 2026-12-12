import {
  transcribeWithNimo,
  type NimoTranscribeResult,
} from "../../../services/nimo-client";
import { isLocalEndpoint } from "./whisper-provider";
import type {
  TranscriptionProvider,
  TranscriptionProviderConfig,
  TranscriptionRequest,
  TranscriptionResponse,
} from "../types";

export class NimoTranscriptionProvider implements TranscriptionProvider {
  readonly id = "nimo";
  readonly name = "NIMO CORE Backend";
  readonly description = "Server-side AI transcription through NIMO CORE. Reuses server-configured OpenRouter / Whisper credentials without exposing API keys to the browser.";
  readonly supportsWordTimings = true;

  get isExternal(): boolean {
    const url = this.defaultEndpoint;
    return !isLocalEndpoint(url);
  }

  constructor(
    private readonly defaultEndpoint: string = import.meta.env.VITE_NIMO_API_BASE_URL || "http://localhost:8787"
  ) {}

  async transcribe(
    request: TranscriptionRequest,
    config?: TranscriptionProviderConfig
  ): Promise<TranscriptionResponse> {
    const baseUrl = config?.endpointUrl || this.defaultEndpoint;

    const nimoResult: NimoTranscribeResult = await transcribeWithNimo(request.audio, {
      baseUrl,
      fileName: request.fileName,
      language: request.language,
      prompt: request.prompt,
      signal: request.signal,
      onProgress: request.onProgress,
    });

    return {
      providerId: this.id,
      text: nimoResult.text,
      segments: nimoResult.segments,
      language: nimoResult.language,
      durationSec: nimoResult.durationSec,
      hasWordTimings: nimoResult.hasWordTimings,
    };
  }
}
