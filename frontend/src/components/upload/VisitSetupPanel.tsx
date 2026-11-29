import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileJson,
  FileText,
  Globe,
  ImagePlus,
  Loader2,
  Mic,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { transcribeAudio } from '../../api/client';
import CameraCaptureModal from './CameraCaptureModal';
import { isLiveCameraSupported } from '../../utils/camera';
import { INSTALLER_CHECKLIST_TEMPLATES } from '../../data/installerTemplates';
import type { Checklist } from '../../types/checklist.types';
import type {
  MeetingTranscript,
  VisitPresetSummary,
} from '../../types/visit.types';

export type CreateAndAnalyzePayload = {
  name: string;
  files: File[];
  transcript: MeetingTranscript | string | null;
  checklist?: Checklist | null;
};

export type VisitSetupPanelProps = {
  presets: VisitPresetSummary[];
  isAnalyzing: boolean;
  analysisStartedAt?: number | null;
  currentStage?: string | null;
  onSelectPreset: (presetId: string) => Promise<void> | void;
  onCreateAndAnalyze: (
    payload: CreateAndAnalyzePayload,
  ) => Promise<void> | void;
  onTranscribeAudio?: (
    audio: Blob | File,
  ) => Promise<{ transcriptText: string; provider: string }>;
};

function isMediaRecorderAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

const PIPELINE_STAGES = [
  {
    id: 'checklist_index',
    label: '1. Checklist Index',
    detail: 'Cataloging fillable items & ImagePart slots',
  },
  {
    id: 'vision_quality',
    label: '2. Stage A · Pixel Vision',
    detail: 'Sorting photos, inspecting quality & hazards',
  },
  {
    id: 'transcript_extraction',
    label: '3. Stage B · Transcript',
    detail: 'Extracting claims & chronological revisions',
  },
  {
    id: 'cross_modal_synthesis',
    label: '4. Stage C · Synthesis',
    detail: 'Reconciling conflicts & regulatory grounding',
  },
] as const;

async function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}`));
    reader.readAsText(file);
  });
}

function isMeetingTranscript(value: unknown): value is MeetingTranscript {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Partial<MeetingTranscript>;
  return (
    typeof record.meetingName === 'string' &&
    Array.isArray(record.segments) &&
    record.segments.every(
      (seg) =>
        seg !== null &&
        typeof seg === 'object' &&
        typeof seg.timeSeconds === 'number' &&
        typeof seg.speaker === 'string' &&
        typeof seg.text === 'string',
    )
  );
}

function isChecklist(value: unknown): value is Checklist {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Partial<Checklist>;
  return typeof record.type === 'string' && Array.isArray(record.blocks);
}

function resolveBackendStageIndices(currentStage?: string | null): number[] | null {
  switch (currentStage) {
    case 'checklist_index':
      return [0];
    case 'vision_and_transcript':
      return [1, 2];
    case 'vision_quality':
      return [1];
    case 'transcript_extraction':
      return [2];
    case 'cross_modal_synthesis':
    case 'regulatory_grounding':
      return [3];
    default:
      return null;
  }
}

export default function VisitSetupPanel({
  presets,
  isAnalyzing,
  analysisStartedAt = null,
  currentStage = null,
  onSelectPreset,
  onCreateAndAnalyze,
  onTranscribeAudio,
}: VisitSetupPanelProps) {
  const [isPresetsExpanded, setIsPresetsExpanded] = useState(true);
  const [visitName, setVisitName] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [transcriptText, setTranscriptText] = useState('');
  const [parsedTranscript, setParsedTranscript] =
    useState<MeetingTranscript | null>(null);
  const [transcriptFileName, setTranscriptFileName] = useState<string | null>(
    null,
  );
  const [transcriptError, setTranscriptError] = useState<string | null>(null);
  const [isDictating, setIsDictating] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [dictationStatus, setDictationStatus] = useState<string | null>(null);
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);

  const [customChecklist, setCustomChecklist] = useState<Checklist | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(
    null,
  );
  const [checklistFileName, setChecklistFileName] = useState<string | null>(
    null,
  );
  const [checklistError, setChecklistError] = useState<string | null>(null);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const transcriptInputRef = useRef<HTMLInputElement | null>(null);
  const checklistInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const handleToggleDictation = async () => {
    if (isAnalyzing || isTranscribing) {
      return;
    }

    if (isDictating) {
      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    setTranscriptError(null);
    setDictationStatus(null);

    if (!isMediaRecorderAvailable()) {
      setTranscriptError(
        'Microphone dictation is not supported in this browser. Paste notes or upload a transcript JSON instead.',
      );
      return;
    }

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
        setIsDictating(false);

        if (recordedBlob.size === 0) {
          setTranscriptError('No audio was captured. Please try dictating again.');
          return;
        }

        const transcribeFn = onTranscribeAudio ?? transcribeAudio;
        setIsTranscribing(true);
        void transcribeFn(recordedBlob)
          .then((result) => {
            const spoken = result.transcriptText.trim();
            if (!spoken) {
              setTranscriptError(
                'Transcription returned empty text. Please try speaking again.',
              );
              return;
            }
            setParsedTranscript(null);
            setTranscriptFileName(null);
            setTranscriptText((prev) =>
              prev.trim().length > 0 ? `${prev.trim()}\n${spoken}` : spoken,
            );
            setDictationStatus(
              result.provider.toLowerCase().includes('gradium')
                ? 'Transcribed via Gradium'
                : 'Transcribed via Fallback',
            );
          })
          .catch((err: unknown) => {
            const msg =
              err instanceof Error && err.message.trim().length > 0
                ? err.message
                : 'Failed to transcribe dictation audio.';
            setTranscriptError(msg);
          })
          .finally(() => {
            setIsTranscribing(false);
          });
      };

      recorder.start();
      setIsDictating(true);
    } catch {
      setTranscriptError(
        'Microphone permission denied or unavailable. Paste notes or upload a transcript JSON instead.',
      );
      setIsDictating(false);
    }
  };

  const appendPhotoFiles = (selected: File[]) => {
    if (selected.length === 0) {
      return;
    }
    setFiles((prev) => {
      const existingKeys = new Set(prev.map((f) => `${f.name}:${f.size}`));
      const uniqueNew = selected.filter(
        (f) => !existingKeys.has(`${f.name}:${f.size}`),
      );
      return [...prev, ...uniqueNew];
    });
  };

  const handlePhotoChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files ? Array.from(event.target.files) : [];
    appendPhotoFiles(selected);
    event.target.value = '';
  };

  const handleOpenCamera = () => {
    if (isAnalyzing) {
      return;
    }
    if (isLiveCameraSupported()) {
      setIsCameraModalOpen(true);
      return;
    }
    cameraInputRef.current?.click();
  };

  const handleRemovePhoto = (indexToRemove: number) => {
    setFiles((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleTranscriptFileChange = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    setTranscriptError(null);
    try {
      const raw = await readFileAsText(file);
      const trimmed = raw.trim();
      if (file.name.toLowerCase().endsWith('.json') || trimmed.startsWith('{')) {
        try {
          const parsed = JSON.parse(trimmed) as unknown;
          if (isMeetingTranscript(parsed)) {
            setParsedTranscript(parsed);
            setTranscriptFileName(file.name);
            setTranscriptText('');
            return;
          }
          if (file.name.toLowerCase().endsWith('.json')) {
            setTranscriptError(
              'Transcript JSON must include meetingName and a segments array.',
            );
            return;
          }
        } catch {
          if (file.name.toLowerCase().endsWith('.json')) {
            setTranscriptError('Invalid JSON file. Please upload a valid transcript JSON.');
            return;
          }
        }
      }
      setParsedTranscript(null);
      setTranscriptFileName(file.name);
      setTranscriptText(trimmed);
    } catch {
      setTranscriptError(`Failed to read ${file.name}.`);
    }
  };

  const handleChecklistFileChange = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    setChecklistError(null);
    try {
      const raw = await readFileAsText(file);
      const parsed = JSON.parse(raw) as unknown;
      if (!isChecklist(parsed)) {
        setChecklistError(
          'Checklist JSON must contain valid "type" and "blocks" fields.',
        );
        return;
      }
      setCustomChecklist(parsed);
      setSelectedTemplateId(null);
      setChecklistFileName(file.name);
    } catch {
      setChecklistError('Invalid JSON file. Could not parse Reonic checklist.');
    }
  };

  const handleSelectDefaultTemplate = () => {
    setCustomChecklist(null);
    setSelectedTemplateId(null);
    setChecklistFileName(null);
    setChecklistError(null);
  };

  const handleSelectGlobalTemplate = (templateId: string) => {
    const template = INSTALLER_CHECKLIST_TEMPLATES.find(
      (item) => item.id === templateId,
    );
    if (!template) {
      return;
    }
    setCustomChecklist(template.checklist);
    setSelectedTemplateId(template.id);
    setChecklistFileName(null);
    setChecklistError(null);
  };

  const resolvedTranscript: MeetingTranscript | string | null =
    parsedTranscript ?? (transcriptText.trim().length > 0 ? transcriptText.trim() : null);

  const canSubmitCustom =
    !isAnalyzing && (files.length > 0 || resolvedTranscript !== null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmitCustom) {
      return;
    }
    await onCreateAndAnalyze({
      name: visitName.trim() || 'Custom Site Visit',
      files,
      transcript: resolvedTranscript,
      checklist: customChecklist,
    });
  };

  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    if (!isAnalyzing) {
      setActiveStageIdx(0);
      setElapsedSeconds(0);
      return;
    }

    const startTime = analysisStartedAt ?? Date.now();
    const syncProgress = () => {
      const elapsed = Math.max(0, Math.floor((Date.now() - startTime) / 1000));
      setElapsedSeconds(elapsed);
      if (elapsed < 2) {
        setActiveStageIdx(0);
      } else if (elapsed < 8) {
        setActiveStageIdx(1);
      } else if (elapsed < 15) {
        setActiveStageIdx(2);
      } else {
        setActiveStageIdx(3);
      }
    };

    syncProgress();
    const intervalId = setInterval(syncProgress, 500);

    return () => clearInterval(intervalId);
  }, [isAnalyzing, analysisStartedAt]);

  return (
    <section
      aria-labelledby="visit-setup-heading"
      className="space-y-5"
    >
      {/* Animated 4-Stage Pipeline Progress Banner */}
      {isAnalyzing && (
        <div
          role="status"
          aria-live="polite"
          data-testid="pipeline-progress-banner"
          className="rounded-2xl border-2 border-[#5EEAD4]/40 bg-gradient-to-r from-[#0B2545] via-[#0F766E] to-[#0284C7] p-4 text-white shadow-[0_8px_24px_-6px_rgba(13,148,136,0.4)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <Loader2 className="h-5 w-5 shrink-0 animate-spin text-teal-200" />
              <div>
                <p className="text-sm font-semibold text-white">
                  Analyzing Site Visit Across Multimodal Pipeline…
                </p>
                <p className="text-xs text-teal-100">
                  Running pixel-only vision inspection, chronological transcript
                  extraction, and regulatory synthesis.
                </p>
              </div>
            </div>
            <span className="rounded-full border border-white/25 bg-black/25 px-3 py-1 text-xs font-semibold tabular-nums text-teal-200">
              {elapsedSeconds}s elapsed
            </span>
          </div>

          <ol className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {PIPELINE_STAGES.map((stage, idx) => {
              const backendStageIndices = resolveBackendStageIndices(currentStage);
              const activeIndices = backendStageIndices ?? [activeStageIdx];
              const minActiveIdx = activeIndices[0] ?? 0;
              const isCompleted = idx < minActiveIdx;
              const isCurrent = activeIndices.includes(idx);
              return (
                <li
                  key={stage.id}
                  data-stage-state={
                    isCompleted ? 'completed' : isCurrent ? 'active' : 'pending'
                  }
                  className={`rounded-xl border px-3 py-2.5 transition-all duration-300 ${
                    isCurrent
                      ? 'border-teal-300 bg-black/35 shadow-[0_0_16px_-2px_rgba(94,234,212,0.45)] ring-2 ring-teal-300/40'
                      : isCompleted
                        ? 'border-emerald-400/50 bg-black/25'
                        : 'border-white/15 bg-black/20 opacity-65'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {isCompleted ? (
                        <CheckCircle2
                          className="h-3.5 w-3.5 shrink-0 text-emerald-300"
                          aria-hidden="true"
                        />
                      ) : isCurrent ? (
                        <span className="relative flex h-3 w-3 shrink-0" aria-hidden="true">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-300 opacity-85" />
                          <span className="relative inline-flex h-3 w-3 rounded-full bg-teal-300 shadow-[0_0_8px_#5eead4]" />
                        </span>
                      ) : (
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/40 bg-white/15"
                          aria-hidden="true"
                        />
                      )}
                      <span className="truncate text-xs font-semibold text-white">
                        {stage.label}
                      </span>
                    </div>
                    {isCurrent && (
                      <span className="shrink-0 rounded-full bg-teal-400/25 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-teal-200">
                        Live
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-slate-200">
                    {stage.detail}
                  </p>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {/* 1-Click Demo Scenario Presets */}
      <div className="overflow-hidden rounded-2xl border-[1.5px] border-[#C8E2DC] border-t-4 border-t-[#0D9488] bg-white shadow-[0_2px_10px_-3px_rgba(13,148,136,0.08)]">
        <div
          className={`flex flex-wrap items-center justify-between gap-2 bg-[#F4FBF9]/90 px-4 py-3.5 sm:px-5 ${
            isPresetsExpanded ? 'border-b border-[#D8EAE6]' : ''
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#CCFBF1] text-[#0D9488]">
              <Sparkles className="h-4 w-4" />
            </span>
            <h2
              id="visit-setup-heading"
              className="text-sm font-semibold text-[#0F172A]"
            >
              1-Click Demo Scenario Presets
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-[#0D9488]/25 bg-[#CCFBF1]/70 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F766E]">
              Instant Ground-Truth Visits
            </span>
            <button
              type="button"
              data-testid="toggle-demo-presets-btn"
              aria-expanded={isPresetsExpanded}
              aria-label={
                isPresetsExpanded
                  ? 'Collapse 1-Click Demo Scenario Presets'
                  : 'Expand 1-Click Demo Scenario Presets'
              }
              title={
                isPresetsExpanded ? 'Collapse demo presets' : 'Expand demo presets'
              }
              onClick={() => setIsPresetsExpanded((prev) => !prev)}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#C8E2DC] bg-white text-[#475569] transition hover:border-[#0D9488] hover:text-[#0F766E]"
            >
              {isPresetsExpanded ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {isPresetsExpanded && (
        <div className="p-4 sm:p-5">
          {presets.length === 0 ? (
            <p className="text-xs text-[#475569]">
              No demo presets available. Upload photos and a transcript below to
              start a custom site visit.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {presets.map((preset) => (
                <button
                  key={preset.presetId}
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => void onSelectPreset(preset.presetId)}
                  className="group flex flex-col justify-between rounded-xl border-[1.5px] border-[#D8EAE6] bg-[#F4FBF9]/60 p-3.5 text-left transition hover:border-[#0D9488] hover:bg-white hover:shadow-[0_4px_14px_-4px_rgba(13,148,136,0.18)] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/40 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="rounded-md border border-[#0D9488]/20 bg-[#CCFBF1]/80 px-2 py-0.5 text-[11px] font-semibold text-[#0F766E]">
                        {preset.scenarioTag}
                      </span>
                      <div className="flex items-center gap-1.5 text-[11px] font-medium tabular-nums text-[#475569]">
                        <span className="rounded-full bg-white px-2 py-0.5 ring-1 ring-[#D8EAE6]">
                          {preset.photoCount}{' '}
                          {preset.photoCount === 1 ? 'photo' : 'photos'}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 ${
                            preset.hasTranscript
                              ? 'bg-sky-100 text-[#0284C7]'
                              : 'bg-slate-200/70 text-[#475569]'
                          }`}
                        >
                          {preset.hasTranscript ? 'Transcript' : 'Photos only'}
                        </span>
                      </div>
                    </div>
                    <h3 className="mt-2 text-sm font-semibold text-[#0F172A] group-hover:text-[#0F766E]">
                      {preset.name}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                      {preset.description}
                    </p>
                  </div>

                  <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#0D9488] group-hover:text-[#0F766E]">
                    Load &amp; Analyze Scenario &rarr;
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        )}
      </div>

      {/* Custom Site Visit Upload & Staging Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="overflow-hidden rounded-2xl border-[1.5px] border-[#C8E2DC] border-t-4 border-t-[#D97706] bg-white shadow-[0_2px_10px_-3px_rgba(13,148,136,0.08)]"
      >
        <div className="flex items-start gap-2.5 border-b border-amber-200/70 bg-amber-50/45 px-4 py-3.5 sm:px-5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-[#D97706]">
            <Upload className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A]">
              Custom Site Visit Upload
            </h3>
            <p className="mt-0.5 text-xs text-[#475569]">
              Capture or drop unsorted site photos, attach a consultation
              transcript, and optionally load a custom Reonic checklist template.
            </p>
          </div>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          {/* Visit Name */}
          <div>
            <label
              htmlFor="visit-name-input"
              className="block text-xs font-semibold text-[#0F172A]"
            >
              Visit Name
            </label>
            <input
              id="visit-name-input"
              type="text"
              value={visitName}
              onChange={(e) => setVisitName(e.target.value)}
              disabled={isAnalyzing}
              placeholder="e.g. Müller Residence — PV + Heat Pump"
              className="mt-1 w-full rounded-lg border-[1.5px] border-[#C8E2DC] bg-white px-3 py-2 text-sm text-[#0F172A] placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 disabled:bg-slate-100"
            />
          </div>

          {/* Camera / Multi-Photo Picker */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="visit-photos-input"
                className="text-xs font-semibold text-[#0F172A]"
              >
                Site Photos (Unsorted)
              </label>
              <span className="text-[11px] font-medium tabular-nums text-[#475569]">
                {files.length} {files.length === 1 ? 'file' : 'files'} staged
              </span>
            </div>

            <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#C8E2DC] bg-[#F4FBF9]/80 p-4 text-center">
              <div className="flex items-center gap-2 text-[#0284C7]">
                <Camera className="h-5 w-5" />
                <ImagePlus className="h-5 w-5" />
              </div>
              <p className="mt-1.5 text-xs font-semibold text-[#0F172A]">
                Tap to snap photos or select multiple images
              </p>
              <p className="text-[11px] text-[#475569]">
                JPEG, PNG, or WEBP — filenames are ignored during pixel-only
                classification
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5">
                <input
                  ref={cameraInputRef}
                  id="visit-camera-input"
                  data-testid="visit-camera-input"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  disabled={isAnalyzing}
                  onChange={handlePhotoChange}
                  className="sr-only"
                />
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={handleOpenCamera}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0F766E] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Camera className="h-3.5 w-3.5 text-[#CCFBF1]" aria-hidden="true" />
                  Take Photo (Camera)
                </button>
                <input
                  ref={photoInputRef}
                  id="visit-photos-input"
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={isAnalyzing}
                  onChange={handlePhotoChange}
                  className="block w-full max-w-xs cursor-pointer text-xs text-[#475569] file:mr-3 file:rounded-lg file:border-0 file:bg-[#0284C7] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
            </div>

            {files.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label="Staged site photos">
                {files.map((file, idx) => (
                  <li
                    key={`${file.name}-${file.size}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#C8E2DC] bg-[#F4FBF9] px-2.5 py-1 text-xs text-[#0F172A]"
                  >
                    <span className="max-w-[160px] truncate font-medium">
                      {file.name}
                    </span>
                    <button
                      type="button"
                      disabled={isAnalyzing}
                      onClick={() => handleRemovePhoto(idx)}
                      aria-label={`Remove ${file.name}`}
                      className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Consultation Transcript (JSON Upload or Raw Text) */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="visit-transcript-textarea"
                className="text-xs font-semibold text-[#0F172A]"
              >
                Consultation Transcript (JSON Upload or Raw Text)
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="dictate-transcript-btn"
                  disabled={isAnalyzing || isTranscribing}
                  onClick={() => void handleToggleDictation()}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                    isDictating
                      ? 'border-red-300 bg-red-600 text-white shadow-xs hover:bg-red-700'
                      : 'border-[#0D9488]/30 bg-[#CCFBF1]/60 text-[#0F766E] hover:border-[#0D9488] hover:bg-[#CCFBF1]'
                  }`}
                >
                  {isDictating ? (
                    <>
                      <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-85" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-white" />
                      </span>
                      <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                      Stop Dictation
                    </>
                  ) : isTranscribing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Transcribing…
                    </>
                  ) : (
                    <>
                      <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                      Dictate
                    </>
                  )}
                </button>
                <label
                  htmlFor="visit-transcript-file"
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#C8E2DC] bg-[#F4FBF9] px-2.5 py-1 text-[11px] font-semibold text-[#0284C7] hover:border-[#0284C7] hover:bg-sky-50 transition"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Upload Transcript JSON
                  <input
                    ref={transcriptInputRef}
                    id="visit-transcript-file"
                    type="file"
                    accept=".json,application/json,.txt,text/plain"
                    disabled={isAnalyzing}
                    onChange={(e) => void handleTranscriptFileChange(e)}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            {parsedTranscript && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#0D9488]/30 bg-[#CCFBF1]/50 px-3 py-2 text-xs text-[#0F766E]">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0D9488]" />
                  <span className="truncate font-medium tabular-nums">
                    {transcriptFileName ?? parsedTranscript.meetingName} (
                    {parsedTranscript.segments.length} segments)
                  </span>
                </div>
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => {
                    setParsedTranscript(null);
                    setTranscriptFileName(null);
                  }}
                  className="shrink-0 text-xs font-semibold text-[#0F766E] underline hover:text-[#0F172A]"
                >
                  Clear
                </button>
              </div>
            )}

            <textarea
              id="visit-transcript-textarea"
              rows={3}
              value={transcriptText}
              onChange={(e) => {
                setTranscriptText(e.target.value);
                if (parsedTranscript) {
                  setParsedTranscript(null);
                  setTranscriptFileName(null);
                }
                setTranscriptError(null);
              }}
              disabled={isAnalyzing}
              placeholder="Paste consultation transcript notes or upload a structured transcript JSON above…"
              className="w-full rounded-lg border-[1.5px] border-[#C8E2DC] bg-white px-3 py-2 text-xs leading-relaxed text-[#0F172A] placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20 disabled:bg-slate-100"
            />

            {dictationStatus && (
              <p
                role="status"
                data-testid="dictation-status-notice"
                className="text-[11px] font-medium text-[#0F766E]"
              >
                {dictationStatus}
              </p>
            )}

            {transcriptError && (
              <p role="alert" className="text-xs font-medium text-[#DC2626]">
                {transcriptError}
              </p>
            )}
          </div>

          {/* Global Installer Templates & Optional Custom Reonic Checklist JSON */}
          <div className="space-y-3 rounded-xl border border-[#D8EAE6] bg-[#F4FBF9]/80 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileJson className="h-4 w-4 text-[#0D9488]" />
                <span className="text-xs font-semibold text-[#0F172A]">
                  Checklist Template &amp; Global Presets
                </span>
              </div>
              <label
                htmlFor="custom-checklist-file"
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#C8E2DC] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] hover:border-[#0D9488] hover:text-[#0F766E] transition"
              >
                <Upload className="h-3 w-3 text-[#0D9488]" />
                Upload Checklist JSON
                <input
                  ref={checklistInputRef}
                  id="custom-checklist-file"
                  type="file"
                  accept=".json,application/json"
                  disabled={isAnalyzing}
                  onChange={(e) => void handleChecklistFileChange(e)}
                  className="sr-only"
                />
              </label>
            </div>

            {/* 1-Click Global Installer Template Switcher */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#475569]">
                <Globe className="h-3.5 w-3.5 text-[#0284C7]" aria-hidden="true" />
                <span>Global Installer Templates</span>
              </div>
              <div
                role="group"
                aria-label="Global Installer Templates"
                className="flex flex-wrap gap-1.5"
              >
                <button
                  type="button"
                  data-testid="template-pill-default"
                  disabled={isAnalyzing}
                  aria-pressed={customChecklist === null}
                  onClick={handleSelectDefaultTemplate}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    customChecklist === null
                      ? 'border-[#0D9488] bg-[#0D9488] text-white shadow-xs'
                      : 'border-[#C8E2DC] bg-white text-[#0F172A] hover:border-[#0D9488] hover:text-[#0F766E]'
                  }`}
                >
                  <span>Default DACH Checklist</span>
                </button>

                {INSTALLER_CHECKLIST_TEMPLATES.map((template) => {
                  const isActive = selectedTemplateId === template.id;
                  return (
                    <button
                      key={template.id}
                      type="button"
                      data-testid={`template-pill-${template.id}`}
                      disabled={isAnalyzing}
                      aria-pressed={isActive}
                      title={template.description}
                      onClick={() => handleSelectGlobalTemplate(template.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                        isActive
                          ? 'border-[#0D9488] bg-[#0D9488] text-white shadow-xs'
                          : 'border-[#C8E2DC] bg-white text-[#0F172A] hover:border-[#0D9488] hover:text-[#0F766E]'
                      }`}
                    >
                      <span>{template.shortLabel}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                          isActive
                            ? 'bg-white/20 text-[#CCFBF1]'
                            : 'bg-[#EBF8F5] text-[#0F766E]'
                        }`}
                      >
                        {template.marketBadge}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {customChecklist && (
              <div
                data-testid="loaded-checklist-chip"
                className="flex items-center justify-between gap-2 rounded-md border border-[#0D9488]/30 bg-[#CCFBF1]/50 px-2.5 py-1.5 text-xs text-[#0F766E]"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <CheckCircle2
                    className="h-3.5 w-3.5 shrink-0 text-[#0D9488]"
                    aria-hidden="true"
                  />
                  <span className="truncate tabular-nums">
                    Loaded: <strong>{customChecklist.name ?? checklistFileName}</strong>{' '}
                    ({customChecklist.blocks.length}{' '}
                    {customChecklist.blocks.length === 1 ? 'block' : 'blocks'} ·{' '}
                    {customChecklist.type})
                  </span>
                </div>
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={handleSelectDefaultTemplate}
                  className="shrink-0 font-semibold underline"
                >
                  Remove
                </button>
              </div>
            )}

            {checklistError && (
              <p role="alert" className="text-xs font-medium text-[#DC2626]">
                {checklistError}
              </p>
            )}
          </div>

          {/* Submit Action */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11px] text-[#475569]">
              Add at least one photo or transcript to run automated analysis.
            </p>
            <button
              type="submit"
              disabled={!canSubmitCustom}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0D9488] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0D9488] focus:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-[#CCFBF1]" />
                  Analyzing Visit…
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4 text-[#CCFBF1]" />
                  Create &amp; Analyze Site Visit
                </>
              )}
            </button>
          </div>
        </div>
      </form>

      <CameraCaptureModal
        isOpen={isCameraModalOpen}
        title="Take Site Photo"
        onClose={() => setIsCameraModalOpen(false)}
        onCapture={(file) => appendPhotoFiles([file])}
        onFallbackFilePicker={() => cameraInputRef.current?.click()}
      />
    </section>
  );
}
