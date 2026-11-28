import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  FolderPlus,
  Loader2,
  Mail,
  Mic,
  RefreshCw,
  ShieldAlert,
  WifiOff,
  X,
} from 'lucide-react';
import {
  API_BASE_URL,
  analyzeVisit,
  createVisit,
  fetchHealth,
  fetchPresets,
  generateFollowupDraft,
  ingestFollowupMessage,
  patchVisitItem,
  submitVoiceNote,
  uploadPhotos,
  uploadTranscript,
} from './api/client';
import ChecklistTreeView from './components/checklist/ChecklistTreeView';
import type { ImageSlotTarget } from './components/checklist/ImageSlotDropzone';
import type { ItemUpdateOptions } from './components/checklist/ItemCard';
import FollowupDrawer from './components/followup/FollowupDrawer';
import EvidenceModal from './components/inspector/EvidenceModal';
import FlagsAndEvidenceSidebar from './components/inspector/FlagsAndEvidenceSidebar';
import PipelineTracePanel from './components/inspector/PipelineTracePanel';
import VisitSetupPanel, {
  type CreateAndAnalyzePayload,
} from './components/upload/VisitSetupPanel';
import VoiceCopilotWidget from './components/voice/VoiceCopilotWidget';
import type { ChecklistParentType } from './types/checklist.types';
import type {
  EvidenceRef,
  FollowupDraftResponse,
  HealthStatusResponse,
  ItemValue,
  PhotoAsset,
  VisitPresetSummary,
  VisitSession,
  VoiceNoteResponse,
} from './types/visit.types';

type WorkspaceTab = 'visit' | 'trace' | 'evals';

const SUPPORTED_STAGE_TYPES: readonly ChecklistParentType[] = [
  'h360Request',
  'h360Offer',
  'h360Installation',
  'electricalOffer',
];

function formatError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return fallback;
}

function resolvePhotoUrl(photo: PhotoAsset): string {
  if (
    photo.url.startsWith('http://') ||
    photo.url.startsWith('https://') ||
    photo.url.startsWith('data:') ||
    photo.url.startsWith('blob:')
  ) {
    return photo.url;
  }
  const normalized = photo.url.startsWith('/') ? photo.url : `/${photo.url}`;
  return `${API_BASE_URL}${normalized}`;
}

function getIntegrationFlag(
  integrations: Record<string, boolean> | undefined,
  keys: string[],
): boolean {
  if (!integrations) {
    return false;
  }
  const lowered = new Map<string, boolean>();
  for (const [k, v] of Object.entries(integrations)) {
    lowered.set(k.toLowerCase(), Boolean(v));
  }
  return keys.some((key) => lowered.get(key.toLowerCase()) === true);
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('visit');

  // Health & preset bootstrap state
  const [health, setHealth] = useState<HealthStatusResponse | null>(null);
  const [backendOffline, setBackendOffline] = useState(false);
  const [presets, setPresets] = useState<VisitPresetSummary[]>([]);

  // Active visit & setup flow state
  const [visit, setVisit] = useState<VisitSession | null>(null);
  const [showSetup, setShowSetup] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isUploadingQuickPhoto, setIsUploadingQuickPhoto] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Interactive panels & modals state
  const [highlightedItemId, setHighlightedItemId] = useState<string | null>(null);
  const [activeEvidence, setActiveEvidence] = useState<EvidenceRef | null>(null);
  const [isFlagsMobileOpen, setIsFlagsMobileOpen] = useState(false);
  const [isVoiceOpen, setIsVoiceOpen] = useState(false);
  const [isSubmittingVoice, setIsSubmittingVoice] = useState(false);
  const [lastVoiceResponse, setLastVoiceResponse] =
    useState<VoiceNoteResponse | null>(null);

  const [isFollowupOpen, setIsFollowupOpen] = useState(false);
  const [followupDraft, setFollowupDraft] =
    useState<FollowupDraftResponse | null>(null);
  const [isGeneratingFollowup, setIsGeneratingFollowup] = useState(false);
  const [isIngestingFollowup, setIsIngestingFollowup] = useState(false);

  const quickPhotoInputRef = useRef<HTMLInputElement | null>(null);

  // Bootstrap health & presets gracefully on mount
  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      const [healthResult, presetsResult] = await Promise.allSettled([
        fetchHealth(),
        fetchPresets(),
      ]);

      if (cancelled) {
        return;
      }

      if (healthResult.status === 'fulfilled') {
        setHealth(healthResult.value);
        setBackendOffline(false);
      } else {
        setHealth(null);
        setBackendOffline(true);
      }

      if (presetsResult.status === 'fulfilled') {
        setPresets(presetsResult.value);
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  // Compute live checklist & flag summary counts
  const visitMetrics = useMemo(() => {
    if (!visit) {
      return {
        filled: 0,
        total: 0,
        conflicts: 0,
        missing: 0,
        unresolvedFlags: 0,
      };
    }

    const itemResults = Object.values(visit.items);
    let filled = 0;
    let conflicts = 0;
    let missing = 0;
    let total = 0;

    for (const item of itemResults) {
      if (item.status === 'hidden') {
        continue;
      }
      total += 1;
      if (item.status === 'filled') {
        filled += 1;
      } else if (item.status === 'conflict') {
        conflicts += 1;
      } else if (item.status === 'missing') {
        missing += 1;
      }
    }

    const unresolvedFlags = visit.flags.filter((f) => !f.resolved).length;
    return { filled, total, conflicts, missing, unresolvedFlags };
  }, [visit]);

  const partnerPills = useMemo(() => {
    const integrations = health?.integrations;
    return [
      {
        id: 'vision-llm',
        label: 'Gemini / Nebius',
        active: getIntegrationFlag(integrations, [
          'gemini',
          'nebius',
          'google_gemini',
          'llm',
        ]),
      },
      {
        id: 'gradium',
        label: 'Gradium',
        active: getIntegrationFlag(integrations, ['gradium', 'voice']),
      },
      {
        id: 'tavily',
        label: 'Tavily',
        active: getIntegrationFlag(integrations, ['tavily', 'regulatory']),
      },
      {
        id: 'clickhouse',
        label: 'ClickHouse',
        active: getIntegrationFlag(integrations, ['clickhouse', 'telemetry']),
      },
    ];
  }, [health]);

  const resetVisitOverlays = useCallback(() => {
    setHighlightedItemId(null);
    setActiveEvidence(null);
    setLastVoiceResponse(null);
    setFollowupDraft(null);
    setIsFlagsMobileOpen(false);
  }, []);

  const handleSelectPreset = useCallback(
    async (presetId: string) => {
      setErrorMessage(null);
      setIsAnalyzing(true);
      try {
        const created = await createVisit({ presetId });
        const analyzed = await analyzeVisit(created.visitId);
        setVisit(analyzed);
        setShowSetup(false);
        setActiveTab('visit');
        resetVisitOverlays();
      } catch (err) {
        setErrorMessage(
          formatError(err, 'Failed to load and analyze the selected preset.'),
        );
      } finally {
        setIsAnalyzing(false);
      }
    },
    [resetVisitOverlays],
  );

  const handleCreateAndAnalyze = useCallback(
    async (payload: CreateAndAnalyzePayload) => {
      setErrorMessage(null);
      setIsAnalyzing(true);
      try {
        let current = await createVisit({
          name: payload.name,
          checklist: payload.checklist ?? undefined,
        });
        if (payload.files.length > 0) {
          current = await uploadPhotos(current.visitId, payload.files);
        }
        if (payload.transcript !== null) {
          current = await uploadTranscript(current.visitId, payload.transcript);
        }
        const analyzed = await analyzeVisit(current.visitId);
        setVisit(analyzed);
        setShowSetup(false);
        setActiveTab('visit');
        resetVisitOverlays();
      } catch (err) {
        setErrorMessage(
          formatError(err, 'Failed to create and analyze the custom site visit.'),
        );
      } finally {
        setIsAnalyzing(false);
      }
    },
    [resetVisitOverlays],
  );

  const handleReanalyzeVisit = useCallback(async () => {
    if (!visit || isAnalyzing) {
      return;
    }
    setErrorMessage(null);
    setIsAnalyzing(true);
    try {
      const analyzed = await analyzeVisit(visit.visitId);
      setVisit(analyzed);
    } catch (err) {
      setErrorMessage(formatError(err, 'Failed to re-run site visit analysis.'));
    } finally {
      setIsAnalyzing(false);
    }
  }, [visit, isAnalyzing]);

  const handleUpdateItem = useCallback(
    async (itemId: string, value: ItemValue, options?: ItemUpdateOptions) => {
      if (!visit) {
        return;
      }
      setErrorMessage(null);
      try {
        const updated = await patchVisitItem(visit.visitId, itemId, {
          value,
          status: options?.status ?? 'filled',
          note: options?.note,
          resolveRelatedFlags: options?.resolveConflict ?? false,
        });
        setVisit(updated);
      } catch (err) {
        setErrorMessage(formatError(err, `Failed to update item ${itemId}.`));
      }
    },
    [visit],
  );

  const handleResolveConflict = useCallback(
    async (itemId: string, value: ItemValue, resolveConflict: boolean) => {
      if (!visit) {
        return;
      }
      setErrorMessage(null);
      try {
        const updated = await patchVisitItem(visit.visitId, itemId, {
          value,
          status: 'filled',
          resolveRelatedFlags: resolveConflict,
        });
        setVisit(updated);
      } catch (err) {
        setErrorMessage(
          formatError(err, `Failed to resolve conflict for item ${itemId}.`),
        );
      }
    },
    [visit],
  );

  const handleUploadPhotoToSlot = useCallback(
    async (files: File[], target: ImageSlotTarget) => {
      if (!visit || files.length === 0) {
        return;
      }
      setErrorMessage(null);
      try {
        const existingIds = new Set(visit.photos.map((p) => p.photoId));
        const afterUpload = await uploadPhotos(visit.visitId, files);
        const addedPhotoIds = afterUpload.photos
          .filter((p) => !existingIds.has(p.photoId))
          .map((p) => p.photoId);

        if (addedPhotoIds.length === 0) {
          setVisit(afterUpload);
          return;
        }

        const existingItemValue = afterUpload.items[target.itemId]?.value;
        const currentSlotMap: Record<string, string[]> =
          existingItemValue !== null &&
          typeof existingItemValue === 'object' &&
          !Array.isArray(existingItemValue)
            ? { ...existingItemValue }
            : {};

        const prevPartIds = currentSlotMap[target.partId] ?? [];
        currentSlotMap[target.partId] = Array.from(
          new Set([...prevPartIds, ...addedPhotoIds]),
        );

        const patched = await patchVisitItem(visit.visitId, target.itemId, {
          value: currentSlotMap,
          status: 'filled',
        });
        setVisit(patched);
      } catch (err) {
        setErrorMessage(
          formatError(err, 'Failed to upload photo to checklist slot.'),
        );
      }
    },
    [visit],
  );

  const handleQuickPhotoChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const selected = event.target.files ? Array.from(event.target.files) : [];
      event.target.value = '';
      if (!visit || selected.length === 0) {
        return;
      }
      setErrorMessage(null);
      setIsUploadingQuickPhoto(true);
      try {
        const updated = await uploadPhotos(visit.visitId, selected);
        setVisit(updated);
      } catch (err) {
        setErrorMessage(formatError(err, 'Failed to upload site photo.'));
      } finally {
        setIsUploadingQuickPhoto(false);
      }
    },
    [visit],
  );

  const triggerQuickAddPhoto = useCallback(() => {
    if (!visit) {
      setActiveTab('visit');
      setShowSetup(true);
      return;
    }
    quickPhotoInputRef.current?.click();
  }, [visit]);

  const handleInspectEvidence = useCallback((evidence: EvidenceRef) => {
    if (evidence.type === 'photo') {
      setActiveEvidence({
        ...evidence,
        url: resolvePhotoUrl({
          photoId: evidence.photoId,
          fileName: evidence.fileName,
          url: evidence.url,
          caption: evidence.visualSummary,
          detectedCategory: '',
          extractedFacts: {},
          quality: {
            noReflections: true,
            correctBrightness: true,
            noFingersOrObstructions: true,
            issues: [],
          },
          assignedSlots: [],
        }),
      });
      return;
    }
    setActiveEvidence(evidence);
  }, []);

  const handleInspectPhoto = useCallback((photo: PhotoAsset) => {
    setActiveEvidence({
      type: 'photo',
      photoId: photo.photoId,
      fileName: photo.fileName,
      url: resolvePhotoUrl(photo),
      visualSummary: photo.caption,
    });
  }, []);

  const handleJumpToItem = useCallback((itemId: string) => {
    setActiveTab('visit');
    setShowSetup(false);
    setIsFlagsMobileOpen(false);
    setHighlightedItemId(itemId);
  }, []);

  const handleSubmitVoiceNote = useCallback(
    async (audioFile: Blob | File | null, fallbackText?: string) => {
      if (!visit) {
        return;
      }
      setErrorMessage(null);
      setIsSubmittingVoice(true);
      try {
        const response = await submitVoiceNote(
          visit.visitId,
          audioFile,
          fallbackText,
        );
        setLastVoiceResponse(response);
        setVisit(response.visit);
      } catch (err) {
        setErrorMessage(formatError(err, 'Failed to process voice note.'));
      } finally {
        setIsSubmittingVoice(false);
      }
    },
    [visit],
  );

  const handleGenerateFollowupDraft = useCallback(async () => {
    if (!visit) {
      return;
    }
    setErrorMessage(null);
    setIsGeneratingFollowup(true);
    try {
      const draft = await generateFollowupDraft(visit.visitId);
      setFollowupDraft(draft);
    } catch (err) {
      setErrorMessage(
        formatError(err, 'Failed to generate homeowner follow-up draft.'),
      );
    } finally {
      setIsGeneratingFollowup(false);
    }
  }, [visit]);

  const handleIngestFollowupMessage = useCallback(
    async (sender: string, messageText: string) => {
      if (!visit) {
        return;
      }
      setErrorMessage(null);
      setIsIngestingFollowup(true);
      try {
        const updated = await ingestFollowupMessage(visit.visitId, {
          sender,
          messageText,
        });
        setVisit(updated);
      } catch (err) {
        setErrorMessage(
          formatError(err, 'Failed to ingest homeowner follow-up message.'),
        );
      } finally {
        setIsIngestingFollowup(false);
      }
    },
    [visit],
  );

  const photosWithResolvedUrls = useMemo(
    () =>
      (visit?.photos ?? []).map((photo) => ({
        ...photo,
        url: resolvePhotoUrl(photo),
      })),
    [visit],
  );

  const isShowingSetup = !visit || showSetup;

  return (
    <div className="min-h-dvh flex flex-col bg-slate-50 text-slate-900">
      {/* Hidden Quick Photo Input for Mobile & Desktop "Add Photo" */}
      <input
        ref={quickPhotoInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => void handleQuickPhotoChange(e)}
        aria-label="Quick add site photos"
        className="sr-only"
      />

      {/* Top Brand, Integration Health & Readiness Header */}
      <header className="sticky top-0 z-30 bg-reonic-navy text-white shadow-md pt-safe">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-reonic-cobalt ring-1 ring-white/15"
              aria-hidden="true"
            >
              <ClipboardCheck className="h-5 w-5 text-reonic-pv" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-base font-semibold tracking-tight sm:text-lg">
                  Repilot
                </h1>
                <span className="rounded-full bg-reonic-pv/20 px-2 py-0.5 text-xs font-medium text-reonic-pv">
                  Site Visit Copilot
                </span>
              </div>
              <p className="truncate text-xs text-slate-300">
                PV, Battery &amp; Heat Pump Multimodal Checklist Engine
              </p>
            </div>
          </div>

          {/* Partner Integration Health Pills */}
          <div
            aria-label="Partner integration status"
            className="hidden xl:flex items-center gap-1.5"
          >
            {backendOffline ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-medium text-amber-200 ring-1 ring-amber-400/30">
                <WifiOff className="h-3 w-3" aria-hidden="true" />
                Backend Offline
              </span>
            ) : (
              partnerPills.map((pill) => (
                <span
                  key={pill.id}
                  data-testid={`health-pill-${pill.id}`}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${
                    pill.active
                      ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/30'
                      : 'bg-white/10 text-slate-300 ring-white/15'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      pill.active ? 'bg-reonic-pv' : 'bg-slate-400'
                    }`}
                    aria-hidden="true"
                  />
                  {pill.label}
                </span>
              ))
            )}
          </div>

          {/* Desktop Workspace Mode Switcher */}
          <nav
            aria-label="Primary workspace views"
            className="hidden md:flex items-center gap-1 rounded-lg bg-reonic-cobalt/70 p-1"
          >
            <button
              type="button"
              onClick={() => setActiveTab('visit')}
              aria-current={activeTab === 'visit' ? 'page' : undefined}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                activeTab === 'visit'
                  ? 'bg-white text-reonic-navy shadow-xs'
                  : 'text-slate-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              Visit Workspace
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('trace')}
              aria-current={activeTab === 'trace' ? 'page' : undefined}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                activeTab === 'trace'
                  ? 'bg-white text-reonic-navy shadow-xs'
                  : 'text-slate-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Pipeline Trace
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('evals')}
              aria-current={activeTab === 'evals' ? 'page' : undefined}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                activeTab === 'evals'
                  ? 'bg-white text-reonic-navy shadow-xs'
                  : 'text-slate-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Evals &amp; Telemetry
            </button>
          </nav>
        </div>

        {/* Active Visit Status & Quick Actions Sub-Header */}
        {visit && (
          <div className="border-t border-white/10 bg-reonic-cobalt/75">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="truncate text-xs font-semibold text-white">
                  {visit.name}
                </span>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span
                    data-testid="summary-filled-chip"
                    className="rounded-full bg-emerald-500/20 px-2 py-0.5 font-medium text-emerald-100"
                  >
                    {visitMetrics.filled}/{visitMetrics.total} Filled
                  </span>
                  {visitMetrics.conflicts > 0 && (
                    <span
                      data-testid="summary-conflict-chip"
                      className="rounded-full bg-red-500/25 px-2 py-0.5 font-semibold text-red-100"
                    >
                      {visitMetrics.conflicts} Conflict
                      {visitMetrics.conflicts > 1 ? 's' : ''}
                    </span>
                  )}
                  <span
                    data-testid="summary-missing-chip"
                    className="rounded-full bg-white/15 px-2 py-0.5 font-medium text-slate-200"
                  >
                    {visitMetrics.missing} Missing
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('visit');
                    setShowSetup((prev) => !prev);
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/20 transition"
                >
                  {showSetup ? (
                    <>
                      <ArrowLeft className="h-3 w-3" />
                      Back to Visit
                    </>
                  ) : (
                    <>
                      <FolderPlus className="h-3 w-3 text-reonic-pv" />
                      New Visit / Presets
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => void handleReanalyzeVisit()}
                  className="hidden sm:inline-flex items-center gap-1 rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/20 disabled:opacity-50 transition"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${isAnalyzing ? 'animate-spin' : ''}`}
                  />
                  Re-Analyze
                </button>

                <button
                  type="button"
                  onClick={() => setIsVoiceOpen(true)}
                  className="hidden lg:inline-flex items-center gap-1 rounded-md bg-reonic-navy px-2.5 py-1 text-[11px] font-semibold text-white ring-1 ring-white/15 hover:bg-reonic-navy/80 transition"
                >
                  <Mic className="h-3 w-3 text-reonic-pv" />
                  Voice Copilot
                </button>

                <button
                  type="button"
                  onClick={() => setIsFollowupOpen(true)}
                  className="hidden lg:inline-flex items-center gap-1 rounded-md bg-reonic-navy px-2.5 py-1 text-[11px] font-semibold text-white ring-1 ring-white/15 hover:bg-reonic-navy/80 transition"
                >
                  <Mail className="h-3 w-3 text-reonic-pv" />
                  Follow-Up
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Main Responsive Container (Mobile Stack -> Desktop Split-Pane) */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-4 sm:px-6 lg:py-6 mb-safe-nav lg:pb-6">
        {/* Global Error Banner */}
        {errorMessage && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 shadow-xs"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle
                className="h-4 w-4 shrink-0 text-red-600"
                aria-hidden="true"
              />
              <span className="font-medium">{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              aria-label="Dismiss error"
              className="rounded-md p-1 text-red-700 hover:bg-red-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {activeTab === 'visit' && (
          <div
            data-testid="visit-split-pane"
            className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6"
          >
            {/* Primary Checklist & Upload Column */}
            <section
              aria-labelledby="checklist-workspace-heading"
              className="space-y-4 lg:col-span-8"
            >
              {/* Workspace Canvas Header */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2
                      className="h-5 w-5 shrink-0 text-reonic-cobalt"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <h2
                        id="checklist-workspace-heading"
                        className="truncate text-sm font-semibold text-reonic-navy"
                      >
                        Reonic Checklist Canvas
                      </h2>
                      <p className="truncate text-xs text-slate-500">
                        {visit && !showSetup
                          ? `${visit.checklist.name || visit.name} · ${visit.checklist.type}`
                          : `Supports ${SUPPORTED_STAGE_TYPES.join(', ')} templates with grounded photo & transcript evidence`}
                      </p>
                    </div>
                  </div>

                  {visit && !showSetup ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isUploadingQuickPhoto}
                        onClick={triggerQuickAddPhoto}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-reonic-cobalt hover:text-reonic-cobalt disabled:opacity-50 transition"
                      >
                        {isUploadingQuickPhoto ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Camera className="h-3.5 w-3.5 text-reonic-cobalt" />
                        )}
                        Add Photo
                      </button>
                    </div>
                  ) : (
                    <span className="rounded-md bg-reonic-slate/10 px-2.5 py-1 text-xs font-medium text-reonic-slate">
                      {isAnalyzing
                        ? 'Analyzing Visit…'
                        : visit
                          ? 'Switch Scenario'
                          : 'Awaiting Visit Session'}
                    </span>
                  )}
                </div>
              </div>

              {/* Setup Panel or Active Checklist Tree */}
              {isShowingSetup ? (
                <VisitSetupPanel
                  presets={presets}
                  isAnalyzing={isAnalyzing}
                  onSelectPreset={handleSelectPreset}
                  onCreateAndAnalyze={handleCreateAndAnalyze}
                />
              ) : (
                <ChecklistTreeView
                  checklist={visit.checklist}
                  items={visit.items}
                  photos={photosWithResolvedUrls}
                  highlightedItemId={highlightedItemId}
                  getThumbnailUrl={resolvePhotoUrl}
                  onUpdateItem={(itemId, value, options) =>
                    void handleUpdateItem(itemId, value, options)
                  }
                  onResolveConflict={(itemId, value, resolveConflict) =>
                    void handleResolveConflict(itemId, value, resolveConflict)
                  }
                  onInspectEvidence={handleInspectEvidence}
                  onInspectPhoto={handleInspectPhoto}
                  onUploadPhotoToSlot={(files, target) =>
                    void handleUploadPhotoToSlot(files, target)
                  }
                />
              )}
            </section>

            {/* Secondary Flags & Evidence Inspector Sidebar (Desktop Split-Pane + Mobile Bottom Sheet) */}
            <div className="lg:col-span-4">
              <FlagsAndEvidenceSidebar
                flags={visit?.flags ?? []}
                photos={photosWithResolvedUrls}
                onJumpToItem={handleJumpToItem}
                onInspectEvidence={handleInspectEvidence}
                onSelectPhoto={handleInspectPhoto}
                isOpenMobile={isFlagsMobileOpen}
                onCloseMobile={() => setIsFlagsMobileOpen(false)}
              />
            </div>
          </div>
        )}

        {activeTab === 'trace' && (
          <PipelineTracePanel
            traces={visit?.pipelineTrace ?? []}
            analysisStatus={
              isAnalyzing ? 'running' : (visit?.analysisStatus ?? 'idle')
            }
          />
        )}

        {activeTab === 'evals' && (
          <section
            aria-labelledby="evals-dashboard-heading"
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <h2
              id="evals-dashboard-heading"
              className="text-sm font-semibold text-reonic-navy"
            >
              Synthetic Benchmarks &amp; ClickHouse Telemetry
            </h2>
            <p className="mt-2 text-xs text-slate-600">
              Evaluate field accuracy, ImagePart slot precision, conflict recall,
              and zero-hallucination guarantees across ground-truth site visits.
            </p>
          </section>
        )}
      </main>

      {/* Voice Copilot Slide-Up / Modal Overlay */}
      {isVoiceOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Voice Copilot"
          data-testid="voice-copilot-overlay"
          className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center sm:p-6"
        >
          <div
            aria-hidden="true"
            onClick={() => setIsVoiceOpen(false)}
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs"
          />
          <div className="relative z-10 w-full max-w-lg">
            <VoiceCopilotWidget
              isOpen={isVoiceOpen}
              onClose={() => setIsVoiceOpen(false)}
              isSubmitting={isSubmittingVoice}
              lastResponse={lastVoiceResponse}
              onSubmitVoiceNote={handleSubmitVoiceNote}
            />
          </div>
        </div>
      )}

      {/* Homeowner Follow-Up & Reply Ingest Drawer */}
      <FollowupDrawer
        isOpen={isFollowupOpen}
        onClose={() => setIsFollowupOpen(false)}
        draft={followupDraft}
        isGenerating={isGeneratingFollowup}
        isIngesting={isIngestingFollowup}
        onGenerateDraft={handleGenerateFollowupDraft}
        onIngestMessage={handleIngestFollowupMessage}
      />

      {/* Multimodal Evidence Inspector Modal */}
      <EvidenceModal
        isOpen={activeEvidence !== null}
        onClose={() => setActiveEvidence(null)}
        activeEvidence={activeEvidence}
        photos={photosWithResolvedUrls}
        transcript={visit?.transcript ?? null}
      />

      {/* Thumb-Friendly Mobile Bottom Navigation & Field Action Bar (< lg) */}
      <nav
        aria-label="Mobile field actions"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-xs pb-safe lg:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-1 px-2 py-1.5">
          <button
            type="button"
            onClick={triggerQuickAddPhoto}
            className="flex min-h-11 flex-col items-center justify-center rounded-lg py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          >
            <Camera className="h-4 w-4 text-reonic-cobalt" aria-hidden="true" />
            <span className="mt-0.5">Add Photo</span>
          </button>

          <button
            type="button"
            onClick={() => setIsVoiceOpen(true)}
            className="flex min-h-11 flex-col items-center justify-center rounded-lg bg-reonic-navy py-1.5 text-[11px] font-semibold text-white shadow-xs"
          >
            <Mic className="h-4 w-4 text-reonic-pv" aria-hidden="true" />
            <span className="mt-0.5">Voice</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('visit');
              setIsFlagsMobileOpen(true);
            }}
            className="relative flex min-h-11 flex-col items-center justify-center rounded-lg py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          >
            <ShieldAlert className="h-4 w-4 text-amber-600" aria-hidden="true" />
            <span className="mt-0.5">Flags</span>
            {visitMetrics.unresolvedFlags > 0 && (
              <span
                data-testid="mobile-flags-badge"
                className="absolute right-2 top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white"
              >
                {visitMetrics.unresolvedFlags}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setIsFollowupOpen(true)}
            className="flex min-h-11 flex-col items-center justify-center rounded-lg py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          >
            <Mail className="h-4 w-4 text-reonic-cobalt" aria-hidden="true" />
            <span className="mt-0.5">Follow-Up</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setActiveTab((prev) => (prev === 'trace' ? 'visit' : 'trace'))
            }
            aria-current={activeTab === 'trace' ? 'page' : undefined}
            className={`flex min-h-11 flex-col items-center justify-center rounded-lg py-1.5 text-[11px] font-medium ${
              activeTab === 'trace'
                ? 'bg-reonic-navy/10 text-reonic-navy'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <AlertTriangle
              className="h-4 w-4 text-reonic-slate"
              aria-hidden="true"
            />
            <span className="mt-0.5">Trace</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
