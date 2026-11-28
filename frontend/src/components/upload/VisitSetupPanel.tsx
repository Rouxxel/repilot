import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  CheckCircle2,
  FileJson,
  FileText,
  ImagePlus,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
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
  onSelectPreset: (presetId: string) => Promise<void> | void;
  onCreateAndAnalyze: (
    payload: CreateAndAnalyzePayload,
  ) => Promise<void> | void;
};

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

export default function VisitSetupPanel({
  presets,
  isAnalyzing,
  onSelectPreset,
  onCreateAndAnalyze,
}: VisitSetupPanelProps) {
  const [visitName, setVisitName] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [transcriptText, setTranscriptText] = useState('');
  const [parsedTranscript, setParsedTranscript] =
    useState<MeetingTranscript | null>(null);
  const [transcriptFileName, setTranscriptFileName] = useState<string | null>(
    null,
  );
  const [transcriptError, setTranscriptError] = useState<string | null>(null);

  const [customChecklist, setCustomChecklist] = useState<Checklist | null>(null);
  const [checklistFileName, setChecklistFileName] = useState<string | null>(
    null,
  );
  const [checklistError, setChecklistError] = useState<string | null>(null);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const transcriptInputRef = useRef<HTMLInputElement | null>(null);
  const checklistInputRef = useRef<HTMLInputElement | null>(null);

  const handlePhotoChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files ? Array.from(event.target.files) : [];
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
    event.target.value = '';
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
      setChecklistFileName(file.name);
    } catch {
      setChecklistError('Invalid JSON file. Could not parse Reonic checklist.');
    }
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
          className="rounded-xl border border-reonic-cobalt/30 bg-reonic-navy p-4 text-white shadow-md"
        >
          <div className="flex items-center gap-2.5">
            <Loader2 className="h-5 w-5 shrink-0 animate-spin text-reonic-pv" />
            <div>
              <p className="text-sm font-semibold">
                Analyzing Site Visit Across Multimodal Pipeline…
              </p>
              <p className="text-xs text-slate-300">
                Running pixel-only vision inspection, chronological transcript
                extraction, and regulatory synthesis.
              </p>
            </div>
          </div>

          <ol className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {PIPELINE_STAGES.map((stage) => (
              <li
                key={stage.id}
                className="rounded-lg border border-white/15 bg-reonic-cobalt/60 px-3 py-2"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-reonic-pv"
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold text-white">
                    {stage.label}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-slate-200">
                  {stage.detail}
                </p>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* 1-Click Demo Scenario Presets */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-reonic-cobalt" />
            <h2
              id="visit-setup-heading"
              className="text-sm font-semibold text-reonic-navy"
            >
              1-Click Demo Scenario Presets
            </h2>
          </div>
          <span className="rounded-full bg-reonic-callout px-2.5 py-0.5 text-[11px] font-medium text-reonic-navy">
            Instant Ground-Truth Visits
          </span>
        </div>

        {presets.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            No demo presets available. Upload photos and a transcript below to
            start a custom site visit.
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {presets.map((preset) => (
              <button
                key={preset.presetId}
                type="button"
                disabled={isAnalyzing}
                onClick={() => void onSelectPreset(preset.presetId)}
                className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-left transition hover:border-reonic-cobalt hover:bg-white hover:shadow-xs focus:outline-none focus:ring-2 focus:ring-reonic-cobalt disabled:cursor-not-allowed disabled:opacity-60"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="rounded-md bg-reonic-navy/10 px-2 py-0.5 text-[11px] font-semibold text-reonic-navy">
                      {preset.scenarioTag}
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
                      <span className="rounded-full bg-white px-2 py-0.5 ring-1 ring-slate-200">
                        {preset.photoCount}{' '}
                        {preset.photoCount === 1 ? 'photo' : 'photos'}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 ${
                          preset.hasTranscript
                            ? 'bg-reonic-pv/20 text-reonic-navy'
                            : 'bg-slate-200/70 text-slate-600'
                        }`}
                      >
                        {preset.hasTranscript ? 'Transcript' : 'Photos only'}
                      </span>
                    </div>
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-slate-900 group-hover:text-reonic-cobalt">
                    {preset.name}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {preset.description}
                  </p>
                </div>

                <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-reonic-cobalt">
                  Load &amp; Analyze Scenario &rarr;
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Custom Site Visit Upload & Staging Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 space-y-4"
      >
        <div className="border-b border-slate-100 pb-3">
          <h3 className="text-sm font-semibold text-reonic-navy">
            Custom Site Visit Upload
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Capture or drop unsorted site photos, attach a consultation
            transcript, and optionally load a custom Reonic checklist template.
          </p>
        </div>

        {/* Visit Name */}
        <div>
          <label
            htmlFor="visit-name-input"
            className="block text-xs font-medium text-slate-700"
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
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-reonic-cobalt focus:outline-none focus:ring-2 focus:ring-reonic-cobalt/20 disabled:bg-slate-100"
          />
        </div>

        {/* Camera / Multi-Photo Picker */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="visit-photos-input"
              className="text-xs font-medium text-slate-700"
            >
              Site Photos (Unsorted)
            </label>
            <span className="text-[11px] text-slate-500">
              {files.length} {files.length === 1 ? 'file' : 'files'} staged
            </span>
          </div>

          <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-4 text-center">
            <div className="flex items-center gap-2 text-reonic-cobalt">
              <Camera className="h-5 w-5" />
              <ImagePlus className="h-5 w-5" />
            </div>
            <p className="mt-1.5 text-xs font-medium text-slate-700">
              Tap to snap photos or select multiple images
            </p>
            <p className="text-[11px] text-slate-500">
              JPEG, PNG, or WEBP — filenames are ignored during pixel-only
              classification
            </p>
            <input
              ref={photoInputRef}
              id="visit-photos-input"
              type="file"
              accept="image/*"
              multiple
              disabled={isAnalyzing}
              onChange={handlePhotoChange}
              className="mt-3 block w-full max-w-xs cursor-pointer text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-reonic-navy file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-reonic-cobalt disabled:cursor-not-allowed disabled:opacity-60"
            />
          </div>

          {files.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Staged site photos">
              {files.map((file, idx) => (
                <li
                  key={`${file.name}-${file.size}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700"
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
              className="text-xs font-medium text-slate-700"
            >
              Consultation Transcript (JSON Upload or Raw Text)
            </label>
            <label
              htmlFor="visit-transcript-file"
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-reonic-cobalt hover:bg-slate-100"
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

          {parsedTranscript && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span className="truncate font-medium">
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
                className="shrink-0 text-xs font-semibold text-emerald-800 underline hover:text-emerald-950"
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
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-reonic-cobalt focus:outline-none focus:ring-2 focus:ring-reonic-cobalt/20 disabled:bg-slate-100"
          />

          {transcriptError && (
            <p role="alert" className="text-xs font-medium text-red-600">
              {transcriptError}
            </p>
          )}
        </div>

        {/* Optional Custom Reonic Checklist JSON */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileJson className="h-4 w-4 text-reonic-slate" />
              <span className="text-xs font-medium text-slate-700">
                Optional Custom Reonic Checklist JSON
              </span>
            </div>
            <label
              htmlFor="custom-checklist-file"
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Upload className="h-3 w-3" />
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

          {customChecklist && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-900">
              <span className="truncate">
                Loaded <strong>{customChecklist.name ?? checklistFileName}</strong>{' '}
                ({customChecklist.type} · {customChecklist.blocks.length} blocks)
              </span>
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={() => {
                  setCustomChecklist(null);
                  setChecklistFileName(null);
                }}
                className="shrink-0 font-semibold underline"
              >
                Remove
              </button>
            </div>
          )}

          {checklistError && (
            <p role="alert" className="mt-2 text-xs font-medium text-red-600">
              {checklistError}
            </p>
          )}
        </div>

        {/* Submit Action */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[11px] text-slate-500">
            Add at least one photo or transcript to run automated analysis.
          </p>
          <button
            type="submit"
            disabled={!canSubmitCustom}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-reonic-navy px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-reonic-cobalt focus:outline-none focus:ring-2 focus:ring-reonic-cobalt focus:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isAnalyzing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-reonic-pv" />
                Analyzing Visit…
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4 text-reonic-pv" />
                Create &amp; Analyze Site Visit
              </>
            )}
          </button>
        </div>
      </form>
    </section>
  );
}
