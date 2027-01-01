import { useState, useRef, useEffect, useCallback } from "react";
import {
  AlertTriangle, CheckCircle2, LoaderCircle,
  Shield, Sparkles, WandSparkles, X
} from "lucide-react";
import { listTranscriptionProviders, getTranscriptionProvider } from "./transcription/registry";
import { isLocalEndpoint, TranscriptionError } from "./transcription/providers/whisper-provider";
import { alignTranscriptionToLyricLines } from "./transcription/alignment";
import { isSupportedVideoFile, prepareAudioForTranscription } from "../media/audio-extraction";
import type { LyricLine } from "./lrc";

interface GenerateLyricsModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceFile: File | null;
  trackUrl: string;
  trackName: string;
  duration: number;
  onApplyLyrics: (lines: LyricLine[]) => void;
}

export default function GenerateLyricsModal({
  isOpen,
  onClose,
  sourceFile,
  trackUrl,
  trackName,
  duration,
  onApplyLyrics,
}: GenerateLyricsModalProps) {
  const providers = listTranscriptionProviders();

  const [providerId, setProviderId] = useState<string>("nimo");
  const [nimoBaseUrl, setNimoBaseUrl] = useState<string>(
    import.meta.env.VITE_NIMO_API_BASE_URL || "http://localhost:8787"
  );
  const [customEndpoint, setCustomEndpoint] = useState<string>("http://localhost:8080/v1/audio/transcriptions");
  const [apiKey, setApiKey] = useState<string>("");
  const [language, setLanguage] = useState<string>("");
  const [consentGiven, setConsentGiven] = useState<boolean>(false);

  const [busy, setBusy] = useState<boolean>(false);
  const [progressStep, setProgressStep] = useState<string>("");
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [error, setError] = useState<string>("");
  const [generatedLines, setGeneratedLines] = useState<LyricLine[] | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);

  const activeDestination = providerId === "nimo"
    ? `${nimoBaseUrl.replace(/\/$/, "")}/api/nimo/transcribe`
    : customEndpoint;
  const isExternal = providerId === "nimo"
    ? !isLocalEndpoint(nimoBaseUrl)
    : providerId === "whisper"
    ? !isLocalEndpoint(customEndpoint)
    : false;

  // Reset state when modal opens
  useEffect(() => {
    if (isOpen) {
      setError("");
      setGeneratedLines(null);
      setBusy(false);
      setProgressStep("");
      setProgressPercent(0);
    }
  }, [isOpen]);

  // Require fresh consent whenever the target destination changes
  useEffect(() => {
    setConsentGiven(false);
  }, [activeDestination]);

  const cancel = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setBusy(false);
    setProgressStep("");
    setError("Transcription cancelled by user.");
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (busy) cancel();
        else onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, busy, cancel, onClose]);

  const handleStart = async () => {
    setError("");
    setGeneratedLines(null);

    if (isExternal && !consentGiven) {
      setError("Please confirm consent before sending audio to an external endpoint.");
      return;
    }

    const provider = getTranscriptionProvider(providerId);
    if (!provider) {
      setError(`Transcription provider "${providerId}" is not available.`);
      return;
    }

    let audioBlob: Blob;
    let fileName = `${trackName || "audio"}.wav`;

    setBusy(true);
    setProgressPercent(10);
    setProgressStep("Preparing audio source…");

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      if (sourceFile) {
        if (isSupportedVideoFile(sourceFile)) {
          setProgressStep("Extracting audio from video with WebAssembly…");
          const extracted = await prepareAudioForTranscription(sourceFile, {
            onProgress: (ratio, status) => {
              setProgressPercent(Math.round(10 + ratio * 30));
              setProgressStep(status);
            },
            signal: controller.signal,
          });
          audioBlob = extracted.audioBlob;
          fileName = extracted.fileName;
        } else {
          audioBlob = sourceFile;
          fileName = sourceFile.name;
        }
      } else if (trackUrl) {
        setProgressStep("Fetching loaded audio buffer…");
        const res = await fetch(trackUrl, { signal: controller.signal });
        audioBlob = await res.blob();
      } else {
        throw new Error("No audio or video track is loaded in Wavy. Import a media track first.");
      }

      setProgressPercent(40);
      setProgressStep(`Sending to ${provider.name}…`);

      const transcriptionResponse = await provider.transcribe(
        {
          audio: audioBlob,
          fileName,
          language: language.trim() || undefined,
          signal: controller.signal,
          onProgress: (step, percent) => {
            setProgressStep(step);
            if (percent !== undefined) {
              setProgressPercent(40 + Math.round(percent * 0.5));
            }
          },
        },
        providerId === "nimo"
          ? {
              endpointUrl: nimoBaseUrl.trim(),
            }
          : providerId === "whisper"
          ? {
              endpointUrl: customEndpoint.trim(),
              apiKey: apiKey.trim() || undefined,
            }
          : undefined
      );

      setProgressPercent(95);
      setProgressStep("Aligning timestamps and word timings…");

      const aligned = alignTranscriptionToLyricLines(transcriptionResponse);

      if (aligned.length === 0) {
        throw new Error("The transcription service did not detect any words or lyrics in this audio.");
      }

      setGeneratedLines(aligned);
      setProgressPercent(100);
      setProgressStep("Generation complete!");
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError("Transcription cancelled.");
      } else if (err instanceof TranscriptionError) {
        setError(err.message);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("An unexpected error occurred during transcription.");
      }
    } finally {
      setBusy(false);
      abortControllerRef.current = null;
    }
  };

  const handleApply = () => {
    if (generatedLines && generatedLines.length > 0) {
      onApplyLyrics(generatedLines);
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="wavy-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div className="wavy-modal-container">
        <header className="wavy-modal-header">
          <div className="wavy-modal-title">
            <span className="brand-mark-mini"><WandSparkles size={16} /></span>
            <span id="modal-title">AUTOMATIC LYRICS GENERATION</span>
          </div>
          <button className="wavy-modal-close" onClick={busy ? cancel : onClose} aria-label="Close dialog">
            <X size={18} />
          </button>
        </header>

        <div className="wavy-modal-body">
          {/* Track Summary */}
          <div className="track-summary-card">
            <div className="track-summary-label">ACTIVE MEDIA TRACK</div>
            <div className="track-summary-name">{trackName || "Untitled Track"}</div>
            <div className="track-summary-meta">
              {sourceFile ? (
                <>
                  <span>{isSupportedVideoFile(sourceFile) ? "Video File (Audio track will be extracted)" : "Audio File"}</span>
                  <span>•</span>
                  <span>{(sourceFile.size / (1024 * 1024)).toFixed(2)} MB</span>
                </>
              ) : trackUrl ? (
                <span>Loaded via media stream</span>
              ) : (
                <span className="warning-text">No track loaded! Please import an audio track first.</span>
              )}
              {duration > 0 && (
                <>
                  <span>•</span>
                  <span>Duration: {Math.floor(duration / 60)}:{String(Math.floor(duration % 60)).padStart(2, "0")}</span>
                </>
              )}
            </div>
          </div>

          {!generatedLines && (
            <>
              {/* Provider Selection */}
              <div className="modal-form-group">
                <label className="form-label" htmlFor="provider-select">SPEECH RECOGNITION ENGINE</label>
                <select
                  id="provider-select"
                  className="modal-select"
                  value={providerId}
                  onChange={(e) => setProviderId(e.target.value)}
                  disabled={busy}
                >
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.id === "mock" ? "(Offline preview)" : ""}
                    </option>
                  ))}
                </select>
                <p className="form-hint">
                  {getTranscriptionProvider(providerId)?.description}
                </p>
              </div>

              {/* NIMO CORE Backend Config */}
              {providerId === "nimo" && (
                <div className="modal-form-group">
                  <label className="form-label" htmlFor="nimo-url-input">NIMO CORE BACKEND URL</label>
                  <input
                    id="nimo-url-input"
                    type="url"
                    className="modal-input"
                    value={nimoBaseUrl}
                    onChange={(e) => setNimoBaseUrl(e.target.value)}
                    placeholder="http://localhost:8787"
                    disabled={busy}
                  />
                  <div className="endpoint-security-tag">
                    {isLocalEndpoint(nimoBaseUrl) ? (
                      <span className="security-local"><Shield size={12} /> Local NIMO Server (Reuses server OpenRouter credentials securely)</span>
                    ) : (
                      <span className="security-external"><AlertTriangle size={12} /> Remote NIMO Backend ({nimoBaseUrl})</span>
                    )}
                  </div>
                  <p className="form-hint">
                    NIMO CORE manages the OpenRouter / Whisper API key on the backend. No API keys are required in Wavy.
                  </p>
                </div>
              )}

              {/* Endpoint Config (for standalone Whisper) */}
              {providerId === "whisper" && (
                <>
                  <div className="modal-form-group">
                    <label className="form-label" htmlFor="endpoint-input">ENDPOINT URL</label>
                    <input
                      id="endpoint-input"
                      type="url"
                      className="modal-input"
                      value={customEndpoint}
                      onChange={(e) => setCustomEndpoint(e.target.value)}
                      placeholder="http://localhost:8080/v1/audio/transcriptions"
                      disabled={busy}
                    />
                    <div className="endpoint-security-tag">
                      {isLocalEndpoint(customEndpoint) ? (
                        <span className="security-local"><Shield size={12} /> Local / On-Device (No external network traffic)</span>
                      ) : (
                        <span className="security-external"><AlertTriangle size={12} /> External Service (Audio will be sent over network)</span>
                      )}
                    </div>
                  </div>

                  {isExternal && (
                    <div className="modal-form-group">
                      <label className="form-label" htmlFor="apikey-input">API KEY (OPTIONAL / RUNTIME ONLY)</label>
                      <input
                        id="apikey-input"
                        type="password"
                        className="modal-input"
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        placeholder="sk-..."
                        disabled={busy}
                      />
                      <p className="form-hint">
                        API keys are stored in temporary browser memory only and never bundled or persisted.
                      </p>
                    </div>
                  )}
                </>
              )}

              {/* Optional Language */}
              <div className="modal-form-group">
                <label className="form-label" htmlFor="language-input">LANGUAGE CODE (OPTIONAL)</label>
                <input
                  id="language-input"
                  type="text"
                  className="modal-input"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  placeholder="e.g. en, es, ja, fr (leave blank for auto-detect)"
                  disabled={busy}
                />
              </div>

              {/* External Transmission Consent */}
              {isExternal && (
                <div className="consent-box">
                  <div className="consent-header">
                    <AlertTriangle size={15} />
                    <span>External Transmission Consent Required</span>
                  </div>
                  <p className="consent-text">
                    Audio from your file will be transmitted to <code>{activeDestination}</code> for speech-to-text processing.
                    Do not transmit sensitive or copyrighted audio without authorization.
                  </p>
                  <label className="consent-checkbox-label">
                    <input
                      type="checkbox"
                      checked={consentGiven}
                      onChange={(e) => setConsentGiven(e.target.checked)}
                      disabled={busy}
                    />
                    <span>I consent to sending this audio file to the configured destination.</span>
                  </label>
                </div>
              )}
            </>
          )}

          {/* Progress / Status Display */}
          {busy && (
            <div className="modal-progress-section">
              <div className="progress-header">
                <LoaderCircle size={15} className="spin-icon" />
                <span>{progressStep}</span>
              </div>
              <div className="progress-bar-track">
                <div className="progress-bar-fill" style={{ width: `${progressPercent}%` }} />
              </div>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="modal-error-alert" role="alert">
              <AlertTriangle size={15} />
              <span>{error}</span>
            </div>
          )}

          {/* Generated Result Review */}
          {generatedLines && (
            <div className="modal-result-preview">
              <div className="result-header">
                <CheckCircle2 size={16} className="success-icon" />
                <span>Recognition Successful: {generatedLines.length} lines detected</span>
              </div>
              <div className="result-lines-list">
                {generatedLines.slice(0, 6).map((line, idx) => (
                  <div key={line.id || idx} className="result-line-item">
                    <span className="result-line-time">
                      {Math.floor(line.startMs / 60000)}:{String(Math.floor((line.startMs % 60000) / 1000)).padStart(2, "0")}
                    </span>
                    <span className="result-line-text">{line.text}</span>
                    <span className={line.words && line.words.length > 0 ? "word-badge verified" : "word-badge estimate"}>
                      {line.words && line.words.length > 0 ? `${line.words.length} words` : "Line-only"}
                    </span>
                  </div>
                ))}
                {generatedLines.length > 6 && (
                  <div className="result-more-hint">
                    + {generatedLines.length - 6} more lines ready to review in workspace
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <footer className="wavy-modal-footer">
          {generatedLines ? (
            <>
              <button className="secondary-action" onClick={() => setGeneratedLines(null)}>
                Back to Settings
              </button>
              <button className="primary-action" onClick={handleApply}>
                <Sparkles size={14} /> Apply to Lyrics Workspace
              </button>
            </>
          ) : (
            <>
              <button className="secondary-action" onClick={onClose} disabled={busy}>
                Cancel
              </button>
              {busy ? (
                <button className="secondary-action abort-action" onClick={cancel}>
                  Stop Recognition
                </button>
              ) : (
                <button
                  className="primary-action"
                  onClick={() => void handleStart()}
                  disabled={busy || (!sourceFile && !trackUrl) || (isExternal && !consentGiven)}
                >
                  <WandSparkles size={14} /> Generate Lyrics
                </button>
              )}
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
