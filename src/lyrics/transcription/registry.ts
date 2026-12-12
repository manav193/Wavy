import { NimoTranscriptionProvider } from "./providers/nimo-provider";
import { WhisperTranscriptionProvider } from "./providers/whisper-provider";
import { MockTranscriptionProvider } from "./providers/mock-provider";
import type { TranscriptionProvider } from "./types";

const registry = new Map<string, TranscriptionProvider>();

// Register standard built-in providers with NIMO CORE as primary
const nimoProvider = new NimoTranscriptionProvider();
const whisperProvider = new WhisperTranscriptionProvider();
const mockProvider = new MockTranscriptionProvider();

registry.set(nimoProvider.id, nimoProvider);
registry.set(whisperProvider.id, whisperProvider);
registry.set(mockProvider.id, mockProvider);

export function listTranscriptionProviders(): TranscriptionProvider[] {
  return Array.from(registry.values());
}

export function getTranscriptionProvider(id: string): TranscriptionProvider | undefined {
  return registry.get(id);
}

export function registerTranscriptionProvider(provider: TranscriptionProvider): void {
  registry.set(provider.id, provider);
}
