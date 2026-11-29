import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Send,
  Square,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type { VoiceNoteResponse } from '../../types/visit.types';

export type VoiceCopilotWidgetProps = {
  isSubmitting: boolean;
  lastResponse: VoiceNoteResponse | null;
  onSubmitVoiceNote: (
    audioFile: Blob | File | null,
    fallbackText?: string,
  ) => Promise<void> | void;
  isOpen?: boolean;
  onClose?: () => void;
  autoFocusText?: boolean;
};

function isMediaRecorderAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

function getProviderBadge(provider: string): {
  label: 'Gradium' | 'Fallback';
  isGradium: boolean;
} {
  const isGradium = provider.toLowerCase().includes('gradium');
  return {
    label: isGradium ? 'Gradium' : 'Fallback',
    isGradium,
  };
}

export default function VoiceCopilotWidget({
  isSubmitting,
  lastResponse,
  onSubmitVoiceNote,
  isOpen = true,
  onClose,
  autoFocusText = false,
}: VoiceCopilotWidgetProps) {
  const [fallbackText, setFallbackText] = useState('');
  const [stagedAudio, setStagedAudio] = useState<File | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recorderError, setRecorderError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const textInputRef = useRef<HTMLInputElement | null>(null);

  const canRecordAudio = isMediaRecorderAvailable();

  useEffect(() => {
    if (isOpen && autoFocusText) {
      textInputRef.current?.focus();
    }
  }, [isOpen, autoFocusText]);

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  if (!isOpen) {
    return null;
  }

  const startRecording = async () => {
    if (!canRecordAudio || isSubmitting) {
      return;
    }
    setRecorderError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const recordedBlob = new Blob(audioChunksRef.current, { type: mimeType });
        mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
        setIsRecording(false);

        if (recordedBlob.size > 0) {
          void onSubmitVoiceNote(
            recordedBlob,
            fallbackText.trim().length > 0 ? fallbackText.trim() : undefined,
          );
        }
      };

      recorder.start();
      setIsRecording(true);
    } catch {
      setRecorderError(
        'Microphone permission denied or unavailable. Upload an audio file or type a command below.',
      );
      setIsRecording(false);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleAudioFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    setRecorderError(null);
    setStagedAudio(file);
  };

  const canSubmit =
    !isSubmitting &&
    !isRecording &&
    (stagedAudio !== null || fallbackText.trim().length > 0);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }
    const trimmed = fallbackText.trim();
    const audioToSend = stagedAudio;
    await onSubmitVoiceNote(audioToSend, trimmed.length > 0 ? trimmed : undefined);
    setFallbackText('');
    setStagedAudio(null);
  };

  const providerBadge = lastResponse
    ? getProviderBadge(lastResponse.provider)
    : null;

  const audioDataUrl =
    lastResponse?.audioBase64
      ? `data:${lastResponse.audioMimeType || 'audio/wav'};base64,${lastResponse.audioBase64}`
      : null;

  return (
    <section
      aria-labelledby="voice-copilot-heading"
      className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] flex-col rounded-2xl border-[1.5px] border-[#C8E2DC] bg-white shadow-[0_8px_28px_-8px_rgba(2,132,199,0.22)] overflow-hidden"
    >
      {/* Header (Sky-Aqua Accent) */}
      <div className="shrink-0 flex items-center justify-between gap-2 bg-gradient-to-r from-[#0284C7] to-[#0D9488] px-4 py-3 text-white">
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/20">
            <Mic className="h-4 w-4 text-[#CCFBF1]" />
          </span>
          <div className="min-w-0">
            <h2
              id="voice-copilot-heading"
              className="truncate text-sm font-semibold"
            >
              Voice Copilot
            </h2>
            <p className="truncate text-[11px] text-sky-100">
              Hands-free field overrides &amp; audio gap briefings
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {providerBadge && (
            <span
              data-testid="voice-provider-badge"
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                providerBadge.isGradium
                  ? 'bg-[#CCFBF1]/25 text-[#CCFBF1] ring-1 ring-[#CCFBF1]/40'
                  : 'bg-white/15 text-sky-100'
              }`}
            >
              {providerBadge.label}
            </span>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close voice copilot"
              className="rounded-md p-1 text-sky-100 hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain space-y-4 p-4">
        {/* Push-to-Talk & Audio File Upload Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {canRecordAudio ? (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() =>
                isRecording ? stopRecording() : void startRecording()
              }
              className={`inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-3.5 py-2.5 text-xs font-semibold shadow-xs transition disabled:cursor-not-allowed disabled:opacity-50 ${
                isRecording
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-reonic-cobalt text-white hover:bg-reonic-navy'
              }`}
            >
              {isRecording ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stop &amp; Send Voice Note
                </>
              ) : (
                <>
                  <Mic className="h-4 w-4 text-reonic-pv" />
                  Push to Talk
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-xs font-medium text-slate-500 cursor-not-allowed"
            >
              <MicOff className="h-4 w-4" />
              Mic Unavailable (Use Upload or Text)
            </button>
          )}

          <label
            htmlFor="voice-audio-upload"
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5 text-reonic-cobalt" />
            Audio File
            <input
              id="voice-audio-upload"
              type="file"
              accept="audio/*"
              disabled={isSubmitting || isRecording}
              onChange={handleAudioFileChange}
              className="sr-only"
            />
          </label>
        </div>

        {stagedAudio && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-reonic-cobalt/20 bg-slate-50 px-3 py-2 text-xs text-slate-700">
            <span className="truncate font-medium">
              Staged audio: {stagedAudio.name}
            </span>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setStagedAudio(null)}
              className="shrink-0 text-xs font-semibold text-reonic-cobalt underline"
            >
              Clear
            </button>
          </div>
        )}

        {recorderError && (
          <p role="alert" className="text-xs font-medium text-red-600">
            {recorderError}
          </p>
        )}

        {/* Quick Spoken-Command Text Fallback */}
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2">
          <label
            htmlFor="voice-command-input"
            className="block text-xs font-medium text-slate-700"
          >
            Quick Spoken-Command Fallback
          </label>
          <div className="flex gap-2">
            <input
              ref={textInputRef}
              id="voice-command-input"
              type="text"
              value={fallbackText}
              onChange={(e) => setFallbackText(e.target.value)}
              disabled={isSubmitting || isRecording}
              placeholder='e.g. "Set boiler doorway to 71x198 cm"'
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-reonic-cobalt focus:outline-none focus:ring-2 focus:ring-reonic-cobalt/20 disabled:bg-slate-100"
            />
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-reonic-navy px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-reonic-cobalt disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-reonic-pv" />
                  Sending…
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5 text-reonic-pv" />
                  Send
                </>
              )}
            </button>
          </div>
        </form>

        {/* Last Voice Response Card */}
        {lastResponse && (
          <div
            data-testid="voice-response-card"
            className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5"
          >
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Transcribed Command
              </p>
              <p className="mt-1 text-xs italic text-slate-800">
                &ldquo;{lastResponse.transcriptText}&rdquo;
              </p>
            </div>

            {lastResponse.appliedUpdates.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Applied Checklist Updates
                </p>
                <ul
                  aria-label="Applied checklist updates"
                  className="mt-1.5 flex flex-wrap gap-1.5"
                >
                  {lastResponse.appliedUpdates.map((update, idx) => (
                    <li
                      key={`${update}-${idx}`}
                      className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-medium text-emerald-900"
                    >
                      <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-700" />
                      {update}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rounded-lg border border-amber-200/80 bg-reonic-callout p-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-reonic-navy">
                <Volume2 className="h-3.5 w-3.5 text-reonic-cobalt" />
                Hands-Free Gap Briefing
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-700">
                {lastResponse.briefingText}
              </p>

              {audioDataUrl && (
                <audio
                  controls
                  src={audioDataUrl}
                  aria-label="Voice copilot audio briefing"
                  className="mt-2.5 w-full h-9"
                />
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
