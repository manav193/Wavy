export interface TranscriptionWord {
  word: string;
  startMs: number;
  endMs: number;
  confidence?: number;
}

export interface TranscriptionSegment {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  words?: TranscriptionWord[];
}

export interface TranscriptionResponse {
  providerId: string;
  text: string;
  segments: TranscriptionSegment[];
  language?: string;
  durationSec?: number;
  hasWordTimings: boolean;
}

export interface TranscriptionRequest {
  audio: Blob | File;
  fileName: string;
  language?: string;
  prompt?: string;
  signal?: AbortSignal;
  onProgress?: (step: string, percent?: number) => void;
}

export interface TranscriptionProviderConfig {
  endpointUrl?: string;
  apiKey?: string;
  model?: string;
  temperature?: number;
}

export interface TranscriptionProvider {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly isExternal: boolean;
  readonly supportsWordTimings: boolean;
  transcribe(request: TranscriptionRequest, config?: TranscriptionProviderConfig): Promise<TranscriptionResponse>;
}
