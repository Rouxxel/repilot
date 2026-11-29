import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  CloudUpload,
  Download,
  FileText,
  FolderPlus,
  History,
  Home,
  Loader2,
  Mail,
  Mic,
  Monitor,
  Moon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  StickyNote,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import {
  API_BASE_URL,
  IS_TEST_MODE,
  analyzeVisit,
  createVisit,
  deleteVisit,
  downloadVisitReportPdf,
  fetchHealth,
  fetchPresets,
  generateFollowupDraft,
  getVisit,
  ingestFollowupMessage,
  listVisits,
  patchVisitItem,
  runBenchmarks,
  submitVoiceNote,
  uploadPhotos,
  uploadTranscript,
} from './api/client';
import ChecklistTreeView from './components/checklist/ChecklistTreeView';
import type { ImageSlotTarget } from './components/checklist/ImageSlotDropzone';
import type { ItemUpdateOptions } from './components/checklist/ItemCard';
import EvalDashboard from './components/evals/EvalDashboard';
import FollowupDrawer from './components/followup/FollowupDrawer';
import PastInspectionsView from './components/history/PastInspectionsView';
import EvidenceModal from './components/inspector/EvidenceModal';
import FlagsAndEvidenceSidebar from './components/inspector/FlagsAndEvidenceSidebar';
import CameraCaptureModal from './components/upload/CameraCaptureModal';
import { isLiveCameraSupported } from './utils/camera';
import PipelineTracePanel from './components/inspector/PipelineTracePanel';
import LandingPage from './components/landing/LandingPage';
import VisitSetupPanel, {
  type CreateAndAnalyzePayload,
} from './components/upload/VisitSetupPanel';
import VoiceCopilotWidget from './components/voice/VoiceCopilotWidget';
import type { ChecklistParentType } from './types/checklist.types';
import type {
  BenchmarkScorecard,
  EvidenceRef,
  FollowupDraftResponse,
  ItemValue,
  PhotoAsset,
  VisitPresetSummary,
  VisitSession,
  VoiceNoteResponse,
} from './types/visit.types';
import {
  computeReadinessGate,
  downloadChecklistJson,
} from './utils/checklistExport';
import {
  enqueuePhotoCapture,
  enqueueVoiceNoteCapture,
  flushOfflineQueue,
  type QueuedCaptureItem,
  type QueuedPhotoCapture,
  type QueuedVoiceNoteCapture,
} from './utils/offlineQueue';

type WorkspaceTab = 'home' | 'visit' | 'history' | 'trace' | 'evals';

type EcoIconName =
  | 'overview'
  | 'workspace'
  | 'history'
  | 'trace'
  | 'evals'
  | 'photo'
  | 'voice'
  | 'mail'
  | 'flags'
  | 'note';

function EcoIcon({
  name,
  enabled,
  fallback,
  sizeClass = 'h-4 w-4',
}: {
  name: EcoIconName;
  enabled: boolean;
  fallback: ReactNode;
  sizeClass?: string;
}) {
  if (!enabled) {
    return <>{fallback}</>;
  }
  return (
    <img
      src={`/frutiger-eco/icons/${name}.png`}
      alt=""
      aria-hidden="true"
      data-testid="frutiger-eco-icon"
      className={`${sizeClass} shrink-0 object-contain drop-shadow-xs`}
    />
  );
}

function getInitialWorkspaceTab(): WorkspaceTab {
  if (typeof window === 'undefined') {
    return 'visit';
  }
  const params = new URLSearchParams(window.location.search);
  if (params.get('view') === 'home' || window.location.hash === '#home') {
    return 'home';
  }
  return 'visit';
}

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

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(
    getInitialWorkspaceTab,
  );

  // Health & preset bootstrap state
  const [backendOffline, setBackendOffline] = useState(false);
  const [presets, setPresets] = useState<VisitPresetSummary[]>([]);

  // Active visit & setup flow state
  const [visit, setVisit] = useState<VisitSession | null>(null);
  const [savedVisits, setSavedVisits] = useState<VisitSession[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [openingVisitId, setOpeningVisitId] = useState<string | null>(null);
  const [deletingVisitId, setDeletingVisitId] = useState<string | null>(null);
  const [isMobileFieldMode, setIsMobileFieldMode] = useState(false);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isVisitSubheaderExpanded, setIsVisitSubheaderExpanded] = useState(true);
  const [isRunningBenchmarks, setIsRunningBenchmarks] = useState(false);
  const [latestBenchmarkScorecard, setLatestBenchmarkScorecard] =
    useState<BenchmarkScorecard | null>(null);
  const [benchmarkRunError, setBenchmarkRunError] = useState<string | null>(null);
  const mobileNavRef = useRef<HTMLDivElement | null>(null);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') {
      return false;
    }
    try {
      return window.localStorage.getItem('repilot-theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    document.documentElement.classList.toggle('dark', isDarkMode);
    try {
      window.localStorage.setItem('repilot-theme', isDarkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage quota / privacy mode errors.
    }
  }, [isDarkMode]);

  const [isFrutigerEcoMode, setIsFrutigerEcoMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') {
      return false;
    }
    try {
      return window.localStorage.getItem('repilot-frutiger-eco') === 'true';
    } catch {
      return false;
    }
  });
  const [frutigerEcoToast, setFrutigerEcoToast] = useState<string | null>(null);
  const frutigerEcoToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const logoLastTapRef = useRef<number>(0);
  const logoToggledViaClickRef = useRef<number>(0);

  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    document.documentElement.classList.toggle('frutiger-eco', isFrutigerEcoMode);
    try {
      window.localStorage.setItem(
        'repilot-frutiger-eco',
        isFrutigerEcoMode ? 'true' : 'false',
      );
    } catch {
      // Ignore storage quota / privacy mode errors.
    }
  }, [isFrutigerEcoMode]);

  useEffect(() => {
    return () => {
      if (frutigerEcoToastTimerRef.current !== null) {
        clearTimeout(frutigerEcoToastTimerRef.current);
      }
    };
  }, []);

  const toggleFrutigerEcoMode = useCallback(() => {
    setIsFrutigerEcoMode((prev) => {
      const next = !prev;
      setFrutigerEcoToast(
        next ? 'Frutiger Eco Mode Activated' : 'Default UI Restored',
      );
      if (frutigerEcoToastTimerRef.current !== null) {
        clearTimeout(frutigerEcoToastTimerRef.current);
      }
      frutigerEcoToastTimerRef.current = setTimeout(() => {
        setFrutigerEcoToast(null);
        frutigerEcoToastTimerRef.current = null;
      }, 2500);
      return next;
    });
  }, []);

  const handleLogoClick = useCallback(() => {
    setActiveTab('home');
    const now = Date.now();
    if (logoLastTapRef.current > 0 && now - logoLastTapRef.current <= 380) {
      logoLastTapRef.current = 0;
      logoToggledViaClickRef.current = now;
      toggleFrutigerEcoMode();
      return;
    }
    logoLastTapRef.current = now;
  }, [toggleFrutigerEcoMode]);

  const handleLogoDoubleClick = useCallback(() => {
    const now = Date.now();
    if (
      logoToggledViaClickRef.current > 0 &&
      now - logoToggledViaClickRef.current <= 120
    ) {
      logoToggledViaClickRef.current = 0;
      return;
    }
    logoLastTapRef.current = 0;
    toggleFrutigerEcoMode();
  }, [toggleFrutigerEcoMode]);
  const [showSetup, setShowSetup] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisStartedAt, setAnalysisStartedAt] = useState<number | null>(null);
  const [analysisStage, setAnalysisStage] = useState<string | null>(null);
  const [isUploadingQuickPhoto, setIsUploadingQuickPhoto] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Interactive panels & modals state
  const [highlightedItemId, setHighlightedItemId] = useState<string | null>(null);
  const [activeEvidence, setActiveEvidence] = useState<EvidenceRef | null>(null);
  const [isFlagsMobileOpen, setIsFlagsMobileOpen] = useState(false);
  const [isFlagsDesktopExpanded, setIsFlagsDesktopExpanded] = useState(true);
  const [isVoiceOpen, setIsVoiceOpen] = useState(false);
  const [voiceAutoFocusText, setVoiceAutoFocusText] = useState(false);
  const [isSubmittingVoice, setIsSubmittingVoice] = useState(false);
  const [lastVoiceResponse, setLastVoiceResponse] =
    useState<VoiceNoteResponse | null>(null);

  const [isFollowupOpen, setIsFollowupOpen] = useState(false);
  const [isQuickCameraOpen, setIsQuickCameraOpen] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [followupDraft, setFollowupDraft] =
    useState<FollowupDraftResponse | null>(null);
  const [isGeneratingFollowup, setIsGeneratingFollowup] = useState(false);
  const [isIngestingFollowup, setIsIngestingFollowup] = useState(false);

  // Cellar Offline-Queue Resilience state
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [isOfflineSimulated, setIsOfflineSimulated] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<QueuedCaptureItem[]>([]);
  const [isSyncingOfflineQueue, setIsSyncingOfflineQueue] = useState(false);
  const [offlineStatusNotice, setOfflineStatusNotice] = useState<string | null>(
    null,
  );

  const isEffectivelyOffline = !isBrowserOnline || isOfflineSimulated;

  const quickPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const quickCameraInputRef = useRef<HTMLInputElement | null>(null);
  const visitRef = useRef<VisitSession | null>(visit);
  const wasOfflineRef = useRef<boolean>(isEffectivelyOffline);
  const isFlushingOfflineRef = useRef<boolean>(false);

  useEffect(() => {
    visitRef.current = visit;
    if (!visit) {
      return;
    }
    setSavedVisits((prev) => {
      const idx = prev.findIndex((item) => item.visitId === visit.visitId);
      if (idx === -1) {
        return [visit, ...prev];
      }
      const next = [...prev];
      next[idx] = visit;
      return next;
    });
  }, [visit]);

  // Listen to browser online/offline connectivity events
  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleOnline = () => setIsBrowserOnline(true);
    const handleOffline = () => setIsBrowserOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const refreshSavedVisits = useCallback(async () => {
    setIsLoadingHistory(true);
    try {
      const visitsList = await listVisits(true);
      setSavedVisits(visitsList);
    } catch {
      // Keep existing list if backend is temporarily unreachable.
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  // Bootstrap health (/health wake-up ping for Render free tier), presets, and saved visits on mount
  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    const MAX_WAKE_RETRIES = 15;
    const WAKE_RETRY_MS = 4000;

    if (!IS_TEST_MODE) {
      console.info(
        `[Repilot API] Configured API_BASE_URL: "${API_BASE_URL || '(empty — using same-origin relative URLs)'}"`,
      );
    }

    const bootstrap = async () => {
      const [healthResult, presetsResult, visitsResult] = await Promise.allSettled([
        fetchHealth(),
        fetchPresets(),
        listVisits(),
      ]);

      if (cancelled) {
        return;
      }

      const isBackendReachable =
        healthResult.status === 'fulfilled' ||
        presetsResult.status === 'fulfilled';

      if (isBackendReachable) {
        if (!IS_TEST_MODE) {
          console.info(
            '[Repilot API] Backend online:',
            healthResult.status === 'fulfilled' ? healthResult.value : 'reachable via API',
          );
        }
        setBackendOffline(false);
      } else {
        if (!IS_TEST_MODE) {
          console.warn(
            `[Repilot API] Health check failed (attempt ${attempts + 1}/${MAX_WAKE_RETRIES + 1}):`,
            healthResult.reason,
          );
        }
        setBackendOffline(true);
        if (attempts < MAX_WAKE_RETRIES) {
          attempts += 1;
          retryTimer = setTimeout(() => {
            if (!cancelled) {
              void bootstrap();
            }
          }, WAKE_RETRY_MS);
        }
      }

      if (presetsResult.status === 'fulfilled') {
        setPresets(presetsResult.value);
      }

      if (visitsResult.status === 'fulfilled') {
        setSavedVisits(visitsResult.value);
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
      }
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

  useEffect(() => {
    if (!isMobileNavOpen) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (
        mobileNavRef.current &&
        !mobileNavRef.current.contains(event.target as Node)
      ) {
        setIsMobileNavOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMobileNavOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMobileNavOpen]);

  const { checklistItemTitles, checklistPartLabels } = useMemo(() => {
    const itemTitles: Record<string, string> = {};
    const partLabels: Record<string, string> = {};
    const blocks = visit?.checklist?.blocks ?? [];
    for (const block of blocks) {
      for (const segment of block.segments ?? []) {
        for (const item of segment.items ?? []) {
          if (item.id && 'title' in item && item.title?.trim()) {
            itemTitles[item.id] = item.title.trim();
          }
          if ('parts' in item && Array.isArray(item.parts)) {
            for (const part of item.parts) {
              const label =
                'text' in part
                  ? part.text
                  : 'title' in part
                    ? part.title
                    : '';
              if (part.id && label.trim()) {
                partLabels[part.id] = label.trim();
              }
            }
          }
        }
      }
    }
    return { checklistItemTitles: itemTitles, checklistPartLabels: partLabels };
  }, [visit]);

  const readinessGate = useMemo(
    () => (visit ? computeReadinessGate(visit) : null),
    [visit],
  );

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
      setAnalysisStartedAt(Date.now());
      setAnalysisStage(null);
      try {
        const created = await createVisit({ presetId });
        const analyzed = await analyzeVisit(created.visitId, {
          asyncMode: true,
          onProgress: (progressSession) => {
            setAnalysisStage(progressSession.currentStage ?? null);
          },
        });
        setVisit(analyzed);
        setShowSetup(false);
        setActiveTab('visit');
        resetVisitOverlays();
        void refreshSavedVisits();
      } catch (err) {
        setErrorMessage(
          formatError(err, 'Failed to load and analyze the selected preset.'),
        );
      } finally {
        setIsAnalyzing(false);
        setAnalysisStartedAt(null);
        setAnalysisStage(null);
      }
    },
    [refreshSavedVisits, resetVisitOverlays],
  );

  const handleCreateAndAnalyze = useCallback(
    async (payload: CreateAndAnalyzePayload) => {
      setErrorMessage(null);
      setIsAnalyzing(true);
      setAnalysisStartedAt(Date.now());
      setAnalysisStage(null);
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
        const analyzed = await analyzeVisit(current.visitId, {
          asyncMode: true,
          onProgress: (progressSession) => {
            setAnalysisStage(progressSession.currentStage ?? null);
          },
        });
        setVisit(analyzed);
        setShowSetup(false);
        setActiveTab('visit');
        resetVisitOverlays();
        void refreshSavedVisits();
      } catch (err) {
        setErrorMessage(
          formatError(err, 'Failed to create and analyze the custom site visit.'),
        );
      } finally {
        setIsAnalyzing(false);
        setAnalysisStartedAt(null);
        setAnalysisStage(null);
      }
    },
    [refreshSavedVisits, resetVisitOverlays],
  );

  const handleReanalyzeVisit = useCallback(async () => {
    if (!visit || isAnalyzing) {
      return;
    }
    setErrorMessage(null);
    setIsAnalyzing(true);
    setAnalysisStartedAt(Date.now());
    setAnalysisStage(null);
    try {
      const analyzed = await analyzeVisit(visit.visitId, {
        asyncMode: true,
        onProgress: (progressSession) => {
          setAnalysisStage(progressSession.currentStage ?? null);
        },
      });
      setVisit(analyzed);
      void refreshSavedVisits();
    } catch (err) {
      setErrorMessage(formatError(err, 'Failed to re-run site visit analysis.'));
    } finally {
      setIsAnalyzing(false);
      setAnalysisStartedAt(null);
      setAnalysisStage(null);
    }
  }, [visit, isAnalyzing, refreshSavedVisits]);

  const handleOpenSavedVisit = useCallback(
    async (visitId: string) => {
      setErrorMessage(null);
      setOpeningVisitId(visitId);
      try {
        const loaded = await getVisit(visitId);
        setVisit(loaded);
        setShowSetup(false);
        setActiveTab('visit');
        resetVisitOverlays();
      } catch (err) {
        const cached = savedVisits.find((item) => item.visitId === visitId);
        if (cached) {
          setVisit(cached);
          setShowSetup(false);
          setActiveTab('visit');
          resetVisitOverlays();
        } else {
          setErrorMessage(formatError(err, `Failed to load inspection ${visitId}.`));
        }
      } finally {
        setOpeningVisitId(null);
      }
    },
    [resetVisitOverlays, savedVisits],
  );

  const handleDeleteSavedVisit = useCallback(
    async (visitId: string) => {
      setErrorMessage(null);
      setDeletingVisitId(visitId);
      try {
        await deleteVisit(visitId);
        setSavedVisits((prev) => prev.filter((item) => item.visitId !== visitId));
        if (visit?.visitId === visitId) {
          setVisit(null);
          setShowSetup(false);
          resetVisitOverlays();
        }
        void refreshSavedVisits();
      } catch (err) {
        setErrorMessage(formatError(err, `Failed to delete inspection ${visitId}.`));
      } finally {
        setDeletingVisitId(null);
      }
    },
    [refreshSavedVisits, resetVisitOverlays, visit],
  );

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
      if (isEffectivelyOffline) {
        setOfflineQueue((prev) =>
          enqueuePhotoCapture(prev, {
            visitId: visit.visitId,
            files,
            slotTarget: target,
          }),
        );
        setOfflineStatusNotice(
          `Queued ${files.length} slot ${
            files.length === 1 ? 'photo' : 'photos'
          } for auto-sync when cellar signal returns.`,
        );
        return;
      }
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
    [visit, isEffectivelyOffline],
  );

  const uploadQuickPhotoFiles = useCallback(
    async (selected: File[]) => {
      if (!visit || selected.length === 0) {
        return;
      }
      setErrorMessage(null);
      if (isEffectivelyOffline) {
        setOfflineQueue((prev) =>
          enqueuePhotoCapture(prev, {
            visitId: visit.visitId,
            files: selected,
          }),
        );
        setOfflineStatusNotice(
          `Queued ${selected.length} site ${
            selected.length === 1 ? 'photo' : 'photos'
          } for auto-sync when cellar signal returns.`,
        );
        return;
      }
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
    [visit, isEffectivelyOffline],
  );

  const handleQuickPhotoChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const selected = event.target.files ? Array.from(event.target.files) : [];
      event.target.value = '';
      await uploadQuickPhotoFiles(selected);
    },
    [uploadQuickPhotoFiles],
  );

  const triggerQuickAddPhoto = useCallback(() => {
    if (!visit) {
      setActiveTab('visit');
      setShowSetup(true);
      return;
    }
    quickPhotoInputRef.current?.click();
  }, [visit]);

  const triggerQuickCameraCapture = useCallback(() => {
    if (!visit) {
      setActiveTab('visit');
      setShowSetup(true);
      return;
    }
    if (isLiveCameraSupported()) {
      setIsQuickCameraOpen(true);
      return;
    }
    quickCameraInputRef.current?.click();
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
      if (isEffectivelyOffline) {
        setOfflineQueue((prev) =>
          enqueueVoiceNoteCapture(prev, {
            visitId: visit.visitId,
            audio: audioFile,
            fallbackText,
          }),
        );
        setOfflineStatusNotice(
          'Queued voice note for auto-sync when cellar signal returns.',
        );
        return;
      }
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
    [visit, isEffectivelyOffline],
  );

  // Auto-flush queued cellar captures when connectivity returns
  useEffect(() => {
    const wasOffline = wasOfflineRef.current;
    wasOfflineRef.current = isEffectivelyOffline;

    if (
      !wasOffline ||
      isEffectivelyOffline ||
      offlineQueue.length === 0 ||
      isFlushingOfflineRef.current
    ) {
      return;
    }

    let cancelled = false;
    const itemsToFlush = [...offlineQueue];
    isFlushingOfflineRef.current = true;
    setIsSyncingOfflineQueue(true);
    setErrorMessage(null);

    const runFlush = async () => {
      let latestVisit = visitRef.current;

      const result = await flushOfflineQueue(itemsToFlush, {
        onFlushPhoto: async (item: QueuedPhotoCapture) => {
          const existingIds = new Set(
            latestVisit && latestVisit.visitId === item.visitId
              ? latestVisit.photos.map((p) => p.photoId)
              : [],
          );
          const afterUpload = await uploadPhotos(item.visitId, item.files);
          let nextVisit = afterUpload;

          if (item.slotTarget) {
            const addedPhotoIds = afterUpload.photos
              .filter((p) => !existingIds.has(p.photoId))
              .map((p) => p.photoId);

            if (addedPhotoIds.length > 0) {
              const existingItemValue =
                afterUpload.items[item.slotTarget.itemId]?.value;
              const currentSlotMap: Record<string, string[]> =
                existingItemValue !== null &&
                typeof existingItemValue === 'object' &&
                !Array.isArray(existingItemValue)
                  ? { ...existingItemValue }
                  : {};
              const prevPartIds = currentSlotMap[item.slotTarget.partId] ?? [];
              currentSlotMap[item.slotTarget.partId] = Array.from(
                new Set([...prevPartIds, ...addedPhotoIds]),
              );
              nextVisit = await patchVisitItem(
                item.visitId,
                item.slotTarget.itemId,
                {
                  value: currentSlotMap,
                  status: 'filled',
                },
              );
            }
          }

          if (latestVisit?.visitId === item.visitId) {
            latestVisit = nextVisit;
            if (!cancelled) {
              setVisit(nextVisit);
            }
          }
        },
        onFlushVoiceNote: async (item: QueuedVoiceNoteCapture) => {
          const response = await submitVoiceNote(
            item.visitId,
            item.audio,
            item.fallbackText,
          );
          if (!cancelled && latestVisit?.visitId === item.visitId) {
            latestVisit = response.visit;
            setLastVoiceResponse(response);
            setVisit(response.visit);
          }
        },
      });

      isFlushingOfflineRef.current = false;
      if (cancelled) {
        return;
      }
      setIsSyncingOfflineQueue(false);
      setOfflineQueue(result.remaining);

      if (result.syncedCount > 0) {
        setOfflineStatusNotice(
          `Synced ${result.syncedCount} queued cellar ${
            result.syncedCount === 1 ? 'capture' : 'captures'
          }`,
        );
        void refreshSavedVisits();
      }
      if (result.failedError) {
        setErrorMessage(result.failedError);
      }
    };

    void runFlush();

    return () => {
      cancelled = true;
    };
  }, [isEffectivelyOffline, offlineQueue, refreshSavedVisits]);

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

  const handleQuickDemoFromLanding = useCallback(() => {
    if (presets.length > 0) {
      void handleSelectPreset(presets[0].presetId);
      return;
    }
    setActiveTab('visit');
    setShowSetup(true);
  }, [presets, handleSelectPreset]);

  const handleRunBenchmarksBackground = useCallback(async () => {
    if (isRunningBenchmarks) {
      return null;
    }
    setIsRunningBenchmarks(true);
    setBenchmarkRunError(null);
    try {
      const nextScorecard = await runBenchmarks();
      setLatestBenchmarkScorecard(nextScorecard);
      return nextScorecard;
    } catch (err) {
      setBenchmarkRunError(
        formatError(err, 'Failed to execute synthetic benchmark suite.'),
      );
      return null;
    } finally {
      setIsRunningBenchmarks(false);
    }
  }, [isRunningBenchmarks]);

  const relatedTranscriptRefs = useMemo(() => {
    if (!visit || !activeEvidence) {
      return [];
    }
    const collected = new Map<
      number,
      Extract<EvidenceRef, { type: 'transcript' }>
    >();

    const addFromEvidenceList = (evidenceList: EvidenceRef[]) => {
      for (const ref of evidenceList) {
        if (ref.type === 'transcript' && !collected.has(ref.segmentIndex)) {
          collected.set(ref.segmentIndex, ref);
        }
      }
    };

    if (activeEvidence.type === 'photo') {
      for (const flag of visit.flags) {
        const linksPhoto = flag.evidence.some(
          (ref) => ref.type === 'photo' && ref.photoId === activeEvidence.photoId,
        );
        if (linksPhoto) {
          addFromEvidenceList(flag.evidence);
        }
      }
      for (const item of Object.values(visit.items)) {
        const linksPhoto = item.evidence.some(
          (ref) => ref.type === 'photo' && ref.photoId === activeEvidence.photoId,
        );
        if (linksPhoto) {
          addFromEvidenceList(item.evidence);
        }
      }
    } else if (activeEvidence.type === 'transcript') {
      collected.set(activeEvidence.segmentIndex, activeEvidence);
      for (const flag of visit.flags) {
        const linksSegment = flag.evidence.some(
          (ref) =>
            ref.type === 'transcript' &&
            ref.segmentIndex === activeEvidence.segmentIndex,
        );
        if (linksSegment) {
          addFromEvidenceList(flag.evidence);
        }
      }
    }

    return Array.from(collected.values()).sort(
      (a, b) => a.segmentIndex - b.segmentIndex,
    );
  }, [visit, activeEvidence]);

  const handleExportChecklistJson = useCallback(() => {
    if (!visit) {
      return;
    }
    downloadChecklistJson(visit);
  }, [visit]);

  const handleExportReportPdf = useCallback(async () => {
    if (!visit || isExportingPdf) {
      return;
    }
    setErrorMessage(null);
    setIsExportingPdf(true);
    try {
      await downloadVisitReportPdf(visit.visitId, visit.name);
    } catch (err) {
      setErrorMessage(formatError(err, 'Failed to generate inspection PDF report.'));
    } finally {
      setIsExportingPdf(false);
    }
  }, [visit, isExportingPdf]);

  const isShowingSetup = !visit || showSetup;

  return (
    <div className="min-h-dvh flex flex-col bg-eco-canvas-wash text-[#0F172A]">
      {/* Hidden Quick Photo & Rear-Camera Inputs for Mobile & Desktop */}
      <input
        ref={quickPhotoInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => void handleQuickPhotoChange(e)}
        aria-label="Quick add site photos"
        className="sr-only"
      />
      <input
        ref={quickCameraInputRef}
        data-testid="quick-camera-input"
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => void handleQuickPhotoChange(e)}
        aria-label="Capture site photo with rear camera"
        className="sr-only"
      />

      {/* Top Brand, Integration Health & Readiness Header (Frosted Eco-Glass) */}
      <header className="sticky top-0 z-30 border-b border-[#C8E2DC] bg-white/85 text-[#0F172A] backdrop-blur-md shadow-[0_2px_12px_-4px_rgba(13,148,136,0.12)] pt-safe">
        <div className="mx-auto max-w-7xl px-4 py-2.5 sm:px-6 space-y-2.5">
          {/* Row 1: Brand on Left, Offline Notice (if any) on Right */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={handleLogoClick}
                onDoubleClick={handleLogoDoubleClick}
                aria-label="Go to Repilot Overview"
                className="group flex items-center gap-3 min-w-0 rounded-xl text-left focus:outline-none focus:ring-2 focus:ring-[#0D9488] focus:ring-offset-2"
              >
                <img
                  src="/repilot-logo.png"
                  alt="Repilot logo"
                  className="h-9 w-9 shrink-0 rounded-full object-contain drop-shadow-xs transition group-hover:scale-105"
                />
                <div className="min-w-0">
                  <h1 className="truncate text-base font-bold tracking-tight text-[#0F172A] group-hover:text-[#0F766E] transition sm:text-lg">
                    Repilot
                  </h1>
                  <p className="truncate text-xs text-[#475569]">
                    PV, Battery &amp; Heat Pump Multimodal Checklist Engine
                  </p>
                </div>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {isAnalyzing && activeTab !== 'visit' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('visit')}
                  data-testid="background-analysis-pill"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#0D9488]/40 bg-[#CCFBF1] px-3 py-1 text-[11px] font-semibold text-[#0F766E] shadow-xs transition hover:bg-[#99F6E4]"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0D9488]" aria-hidden="true" />
                  <span>Analysis running…</span>
                </button>
              )}

              {isRunningBenchmarks && activeTab !== 'evals' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('evals')}
                  data-testid="background-benchmarks-pill"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#0284C7]/40 bg-sky-50 px-3 py-1 text-[11px] font-semibold text-[#0284C7] shadow-xs transition hover:bg-sky-100"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0284C7]" aria-hidden="true" />
                  <span>Benchmarks running…</span>
                </button>
              )}

              {backendOffline && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#D97706]">
                  <WifiOff className="h-3 w-3" aria-hidden="true" />
                  Backend Offline
                </span>
              )}

              {/* Mobile-only Theme Toggle sits cleanly on Row 1 right opposite the logo */}
              <button
                type="button"
                aria-pressed={isDarkMode}
                aria-label={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                title={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                onClick={() => setIsDarkMode((prev) => !prev)}
                className={`inline-flex md:hidden shrink-0 items-center justify-center rounded-xl border-2 p-2 text-xs font-semibold transition ${
                  isDarkMode
                    ? 'border-[#38BDF8]/50 bg-[#0B2545] text-[#FDE68A] hover:bg-[#133B5C]'
                    : 'border-[#0B2545]/25 bg-[#0B2545] text-white hover:bg-[#133B5C]'
                }`}
              >
                {isDarkMode ? (
                  <Sun className="h-4 w-4 text-[#FDE68A]" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4 text-[#5EEAD4]" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* Row 2: Mobile Navigation Dropdown (< md) + Desktop Horizontal Navbar & Theme Switch (md+) */}
          <div className="flex items-center justify-start gap-2">
            {/* Mobile Dropdown Navigation */}
            <div ref={mobileNavRef} className="relative w-full md:hidden">
              <button
                type="button"
                data-testid="mobile-nav-dropdown-trigger"
                aria-haspopup="menu"
                aria-expanded={isMobileNavOpen}
                onClick={() => setIsMobileNavOpen((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#C8E2DC] bg-[#EBF8F5]/90 px-3 py-2 text-xs font-semibold text-[#0F172A] shadow-xs transition hover:border-[#0D9488]"
              >
                <span className="flex items-center gap-2 min-w-0">
                  {activeTab === 'home' && (
                    <EcoIcon
                      name="overview"
                      enabled={isFrutigerEcoMode}
                      fallback={<Home className="h-3.5 w-3.5 shrink-0 text-[#0D9488]" />}
                    />
                  )}
                  {activeTab === 'visit' && (
                    <EcoIcon
                      name="workspace"
                      enabled={isFrutigerEcoMode}
                      fallback={<ClipboardCheck className="h-3.5 w-3.5 shrink-0 text-[#0D9488]" />}
                    />
                  )}
                  {activeTab === 'history' && (
                    <EcoIcon
                      name="history"
                      enabled={isFrutigerEcoMode}
                      fallback={<History className="h-3.5 w-3.5 shrink-0 text-[#0D9488]" />}
                    />
                  )}
                  {activeTab === 'trace' && (
                    <EcoIcon
                      name="trace"
                      enabled={isFrutigerEcoMode}
                      fallback={<Activity className="h-3.5 w-3.5 shrink-0 text-[#0D9488]" />}
                    />
                  )}
                  {activeTab === 'evals' && (
                    <EcoIcon
                      name="evals"
                      enabled={isFrutigerEcoMode}
                      fallback={<BarChart3 className="h-3.5 w-3.5 shrink-0 text-[#0D9488]" />}
                    />
                  )}
                  <span className="truncate">
                    {activeTab === 'home'
                      ? 'Overview'
                      : activeTab === 'visit'
                        ? 'Visit Workspace'
                        : activeTab === 'history'
                          ? 'Past Inspections'
                          : activeTab === 'trace'
                            ? 'Pipeline Trace'
                            : 'Evals & Telemetry'}
                  </span>
                  {activeTab === 'history' && savedVisits.length > 0 && (
                    <span className="inline-flex min-w-4 items-center justify-center rounded-full bg-[#CCFBF1] px-1.5 py-0.2 text-[10px] font-bold tabular-nums text-[#0F766E]">
                      {savedVisits.length}
                    </span>
                  )}
                </span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-[#475569] transition-transform ${
                    isMobileNavOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {isMobileNavOpen && (
                <div
                  role="menu"
                  aria-label="Primary workspace views"
                  data-testid="mobile-nav-dropdown-menu"
                  className="absolute left-0 right-0 top-full z-40 mt-1.5 overflow-hidden rounded-xl border border-[#C8E2DC] bg-white p-1 shadow-xl"
                >
                  {(
                    [
                      { id: 'home', label: 'Overview', icon: Home, ecoIcon: 'overview' },
                      { id: 'visit', label: 'Visit Workspace', icon: ClipboardCheck, ecoIcon: 'workspace' },
                      { id: 'history', label: 'Past Inspections', icon: History, ecoIcon: 'history' },
                      { id: 'trace', label: 'Pipeline Trace', icon: Activity, ecoIcon: 'trace' },
                      { id: 'evals', label: 'Evals & Telemetry', icon: BarChart3, ecoIcon: 'evals' },
                    ] as const
                  ).map(({ id, label, icon: TabIcon, ecoIcon }) => {
                    const isActive = activeTab === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setActiveTab(id);
                          setIsMobileNavOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                          isActive
                            ? 'bg-[#0D9488] text-white'
                            : 'text-[#475569] hover:bg-[#EBF8F5] hover:text-[#0F172A]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <EcoIcon
                            name={ecoIcon}
                            enabled={isFrutigerEcoMode}
                            fallback={<TabIcon className="h-3.5 w-3.5" aria-hidden="true" />}
                          />
                          <span>{label}</span>
                        </span>
                        {id === 'history' && savedVisits.length > 0 && (
                          <span
                            className={`inline-flex min-w-4 items-center justify-center rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                              isActive
                                ? 'bg-white/20 text-white'
                                : 'bg-[#CCFBF1] text-[#0F766E]'
                            }`}
                          >
                            {savedVisits.length}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Desktop Horizontal Pill Navbar */}
            <nav
              aria-label="Primary workspace views"
              className="hidden md:flex flex-nowrap items-center gap-1 rounded-xl border border-[#C8E2DC] bg-[#EBF8F5]/85 p-1 max-w-full"
            >
              <button
                type="button"
                data-testid="nav-tab-home"
                onClick={() => setActiveTab('home')}
                aria-current={activeTab === 'home' ? 'page' : undefined}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 ${
                  activeTab === 'home'
                    ? 'bg-[#0D9488] text-white shadow-xs'
                    : 'text-[#475569] hover:bg-white/80 hover:text-[#0F172A]'
                }`}
              >
                <EcoIcon
                  name="overview"
                  enabled={isFrutigerEcoMode}
                  fallback={<Home className="h-3.5 w-3.5" />}
                />
                Overview
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('visit')}
                aria-current={activeTab === 'visit' ? 'page' : undefined}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 ${
                  activeTab === 'visit'
                    ? 'bg-[#0D9488] text-white shadow-xs'
                    : 'text-[#475569] hover:bg-white/80 hover:text-[#0F172A]'
                }`}
              >
                <EcoIcon
                  name="workspace"
                  enabled={isFrutigerEcoMode}
                  fallback={<ClipboardCheck className="h-3.5 w-3.5" />}
                />
                Visit Workspace
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                aria-current={activeTab === 'history' ? 'page' : undefined}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 ${
                  activeTab === 'history'
                    ? 'bg-[#0D9488] text-white shadow-xs'
                    : 'text-[#475569] hover:bg-white/80 hover:text-[#0F172A]'
                }`}
              >
                <EcoIcon
                  name="history"
                  enabled={isFrutigerEcoMode}
                  fallback={<History className="h-3.5 w-3.5" />}
                />
                <span>Past Inspections</span>
                {savedVisits.length > 0 && (
                  <span
                    data-testid="nav-history-count-badge"
                    className={`inline-flex min-w-4 items-center justify-center rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                      activeTab === 'history'
                        ? 'bg-white/20 text-white'
                        : 'bg-[#CCFBF1] text-[#0F766E]'
                    }`}
                  >
                    {savedVisits.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('trace')}
                aria-current={activeTab === 'trace' ? 'page' : undefined}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 ${
                  activeTab === 'trace'
                    ? 'bg-[#0D9488] text-white shadow-xs'
                    : 'text-[#475569] hover:bg-white/80 hover:text-[#0F172A]'
                }`}
              >
                <EcoIcon
                  name="trace"
                  enabled={isFrutigerEcoMode}
                  fallback={<Activity className="h-3.5 w-3.5" />}
                />
                Pipeline Trace
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('evals')}
                aria-current={activeTab === 'evals' ? 'page' : undefined}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 ${
                  activeTab === 'evals'
                    ? 'bg-[#0D9488] text-white shadow-xs'
                    : 'text-[#475569] hover:bg-white/80 hover:text-[#0F172A]'
                }`}
              >
                <EcoIcon
                  name="evals"
                  enabled={isFrutigerEcoMode}
                  fallback={<BarChart3 className="h-3.5 w-3.5" />}
                />
                Evals &amp; Telemetry
              </button>
            </nav>

            <button
              type="button"
              data-testid="theme-toggle-btn"
              aria-pressed={isDarkMode}
              aria-label={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={() => setIsDarkMode((prev) => !prev)}
              className={`hidden md:inline-flex shrink-0 items-center justify-center rounded-xl border-2 p-2 text-xs font-semibold transition ${
                isDarkMode
                  ? 'border-[#38BDF8]/50 bg-[#0B2545] text-[#FDE68A] hover:bg-[#133B5C]'
                  : 'border-[#0B2545]/25 bg-[#0B2545] text-white hover:bg-[#133B5C]'
              }`}
            >
              {isDarkMode ? (
                <Sun className="h-4 w-4 text-[#FDE68A]" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4 text-[#5EEAD4]" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Active Visit Status & Quick Actions Sub-Header (Clean 2-Tier Structured Bar) */}
        {visit && (
          <div className="relative border-t border-[#B8DDD5] bg-[#EBF8F5]/85 backdrop-blur-md before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-gradient-to-b before:from-[#0D9488] before:to-[#0284C7]">
            <div className="mx-auto max-w-7xl px-4 py-2.5 sm:px-6 space-y-2">
              {/* Tier 1: Visit Title + Readiness Gate on Left, Unified Metrics Strip on Right */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="truncate text-xs font-bold tracking-tight text-[#0F172A] sm:text-sm">
                    {visit.name}
                  </span>
                  {readinessGate && (
                    <span
                      data-testid="readiness-gate-badge"
                      title={readinessGate.blockerSummary}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                        readinessGate.status === 'blocked'
                          ? 'border-red-300 bg-[#FEF2F2] text-[#DC2626]'
                          : readinessGate.status === 'needs_evidence'
                            ? 'border-amber-300 bg-amber-50 text-[#D97706]'
                            : 'border-[#0D9488]/30 bg-[#CCFBF1] text-[#0F766E]'
                      }`}
                    >
                      {readinessGate.status === 'blocked' ? (
                        <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
                      ) : readinessGate.status === 'needs_evidence' ? (
                        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                      ) : (
                        <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      <span>{readinessGate.label}</span>
                      <span className="opacity-70">·</span>
                      <span>{readinessGate.readinessPercent}%</span>
                      <span className="hidden xl:inline opacity-70">·</span>
                      <span className="hidden xl:inline font-medium">
                        {readinessGate.blockerSummary}
                      </span>
                      <span className="hidden 2xl:inline-flex items-center gap-0.5 opacity-80">
                        <Clock className="h-2.5 w-2.5" aria-hidden="true" />~
                        {readinessGate.estimatedMinutesSaved}m saved
                      </span>
                    </span>
                  )}
                </div>

                {/* Unified Compact Metrics Strip + Collapse/Expand Toggle */}
                <div className="flex items-center gap-1.5">
                  <div className="inline-flex flex-wrap items-center divide-x divide-[#C8E2DC] rounded-lg border border-[#C8E2DC] bg-white/80 text-[11px] font-semibold tabular-nums">
                    <span
                      data-testid="summary-filled-chip"
                      className="px-2.5 py-0.5 text-[#0F766E]"
                    >
                      {visitMetrics.filled}/{visitMetrics.total} Filled
                    </span>
                    {visitMetrics.conflicts > 0 && (
                      <span
                        data-testid="summary-conflict-chip"
                        className="px-2.5 py-0.5 text-[#DC2626]"
                      >
                        {visitMetrics.conflicts} Conflict
                        {visitMetrics.conflicts > 1 ? 's' : ''}
                      </span>
                    )}
                    <span
                      data-testid="summary-missing-chip"
                      className="px-2.5 py-0.5 text-[#4F46E5]"
                    >
                      {visitMetrics.missing} Missing
                    </span>
                  </div>

                  <button
                    type="button"
                    data-testid="toggle-visit-subheader-btn"
                    aria-expanded={isVisitSubheaderExpanded}
                    aria-label={
                      isVisitSubheaderExpanded
                        ? 'Collapse visit actions bar'
                        : 'Expand visit actions bar'
                    }
                    title={
                      isVisitSubheaderExpanded
                        ? 'Collapse visit actions'
                        : 'Expand visit actions'
                    }
                    onClick={() => setIsVisitSubheaderExpanded((prev) => !prev)}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#C8E2DC] bg-white/85 text-[#475569] transition hover:border-[#0D9488] hover:text-[#0F766E]"
                  >
                    {isVisitSubheaderExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {/* Tier 2: Collapsible Grouped Utility Toolbar (Left) + Primary Actions (Right) */}
              {isVisitSubheaderExpanded && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#C8E2DC] bg-white/75 p-1">
                  <button
                    type="button"
                    data-testid="offline-cellar-toggle"
                    aria-pressed={isOfflineSimulated}
                    onClick={() => setIsOfflineSimulated((prev) => !prev)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      isOfflineSimulated
                        ? 'bg-amber-100 text-amber-950 shadow-xs hover:bg-amber-200/80'
                        : 'text-[#475569] hover:bg-[#EBF8F5] hover:text-[#0F172A]'
                    }`}
                  >
                    <WifiOff
                      className={`h-3 w-3 ${
                        isOfflineSimulated ? 'text-[#D97706]' : 'text-[#475569]'
                      }`}
                      aria-hidden="true"
                    />
                    {isOfflineSimulated ? 'Offline Cellar: ON' : 'Offline Cellar'}
                  </button>

                  <button
                    type="button"
                    data-testid="export-checklist-json-btn"
                    onClick={handleExportChecklistJson}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-[#475569] hover:bg-[#EBF8F5] hover:text-[#0F766E] transition"
                  >
                    <Download className="h-3 w-3 text-[#0D9488]" aria-hidden="true" />
                    Export JSON
                  </button>

                  <button
                    type="button"
                    data-testid="export-report-pdf-btn"
                    disabled={isExportingPdf}
                    onClick={() => void handleExportReportPdf()}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-[#475569] hover:bg-[#EBF8F5] hover:text-[#0F766E] disabled:opacity-50 transition"
                  >
                    {isExportingPdf ? (
                      <Loader2 className="h-3 w-3 animate-spin text-[#0D9488]" aria-hidden="true" />
                    ) : (
                      <FileText className="h-3 w-3 text-[#0D9488]" aria-hidden="true" />
                    )}
                    {isExportingPdf ? 'Building PDF…' : 'Export PDF'}
                  </button>

                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => void handleReanalyzeVisit()}
                    className="hidden sm:inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-[#475569] hover:bg-[#EBF8F5] hover:text-[#0F766E] disabled:opacity-50 transition"
                  >
                    <RefreshCw
                      className={`h-3 w-3 text-[#0D9488] ${isAnalyzing ? 'animate-spin' : ''}`}
                    />
                    Re-Analyze
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('visit');
                      setShowSetup((prev) => !prev);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-[#475569] hover:bg-[#EBF8F5] hover:text-[#0F766E] transition"
                  >
                    {showSetup ? (
                      <>
                        <ArrowLeft className="h-3 w-3 text-[#0D9488]" />
                        Back to Visit
                      </>
                    ) : (
                      <>
                        <FolderPlus className="h-3 w-3 text-[#0D9488]" />
                        New Visit
                      </>
                    )}
                  </button>
                </div>

                <div className="hidden lg:flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setVoiceAutoFocusText(false);
                      setIsVoiceOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-3 py-1.5 text-[11px] font-semibold text-white shadow-xs hover:bg-sky-700 transition"
                  >
                    <EcoIcon
                      name="voice"
                      enabled={isFrutigerEcoMode}
                      fallback={<Mic className="h-3.5 w-3.5 text-[#CCFBF1]" />}
                    />
                    Voice Copilot
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsFollowupOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-3 py-1.5 text-[11px] font-semibold text-white shadow-xs hover:bg-[#0F766E] transition"
                  >
                    <EcoIcon
                      name="mail"
                      enabled={isFrutigerEcoMode}
                      fallback={<Mail className="h-3.5 w-3.5 text-[#CCFBF1]" />}
                    />
                    Follow-Up
                  </button>
                </div>
              </div>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Main Responsive Container (or Centered On-Site Mobile Field Mode Frame) */}
      <div
        data-testid={isMobileFieldMode ? 'mobile-field-mode-frame' : undefined}
        className={
          isMobileFieldMode
            ? 'my-4 w-full max-w-[430px] mx-auto shadow-xl border-[1.5px] border-[#C8E2DC] rounded-3xl bg-[#F4FBF9] overflow-hidden relative min-h-[760px] pb-24 flex flex-col'
            : 'flex flex-1 flex-col'
        }
      >
        {isMobileFieldMode && (
          <div
            data-testid="mobile-field-mode-banner"
            className="flex items-center justify-between gap-2 border-b border-[#0D9488]/25 bg-gradient-to-r from-[#0F766E] to-[#0D9488] px-3.5 py-2 text-white"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Smartphone className="h-3.5 w-3.5 shrink-0 text-[#CCFBF1]" aria-hidden="true" />
              <span className="truncate text-[11px] font-semibold">
                On-Site Mobile Mode
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="mobile-offline-cellar-toggle"
                aria-pressed={isOfflineSimulated}
                onClick={() => setIsOfflineSimulated((prev) => !prev)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                  isOfflineSimulated
                    ? 'bg-amber-300 text-slate-900 shadow-xs hover:bg-amber-200'
                    : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                <WifiOff className="h-3 w-3" aria-hidden="true" />
                Offline Cellar
              </button>
              <button
                type="button"
                onClick={() => setIsMobileFieldMode(false)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-white transition hover:bg-white/25"
              >
                <Monitor className="h-3 w-3" aria-hidden="true" />
                Desktop Planner Mode
              </button>
            </div>
          </div>
        )}

        <main
          className={
            isMobileFieldMode
              ? 'w-full flex-1 px-3 py-3'
              : 'mx-auto w-full max-w-7xl flex-1 px-4 py-4 sm:px-6 lg:py-6 mb-safe-nav lg:pb-8'
          }
        >
        {/* Cellar Offline-Queue Resilience Banner */}
        {isEffectivelyOffline && (
          <div
            role="status"
            aria-live="polite"
            data-testid="cellar-offline-banner"
            className="mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border-[1.5px] border-amber-300 bg-gradient-to-r from-amber-50 to-slate-50 px-4 py-3 text-xs text-slate-900 shadow-xs"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-[#D97706]">
                <WifiOff className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-slate-900">
                  Cellar Offline Mode — Captures Queued for Auto-Sync
                </p>
                {offlineStatusNotice && (
                  <p className="text-[11px] text-slate-600">
                    {offlineStatusNotice}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                data-testid="offline-queue-count-badge"
                className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-amber-950"
              >
                Queued: {offlineQueue.length}
              </span>
              {isOfflineSimulated && (
                <button
                  type="button"
                  onClick={() => setIsOfflineSimulated(false)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0D9488] px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs transition hover:bg-[#0F766E]"
                >
                  <CloudUpload className="h-3 w-3 text-[#CCFBF1]" aria-hidden="true" />
                  Go Online &amp; Sync
                </button>
              )}
            </div>
          </div>
        )}

        {/* Eco-Teal Auto-Sync Confirmation Toast */}
        {!isEffectivelyOffline && (isSyncingOfflineQueue || offlineStatusNotice) && (
          <div
            role="status"
            aria-live="polite"
            data-testid="offline-sync-toast"
            className="mb-4 flex items-center justify-between gap-3 rounded-xl border-[1.5px] border-[#0D9488]/30 bg-[#CCFBF1]/70 px-4 py-2.5 text-xs text-[#0F766E] shadow-xs"
          >
            <div className="flex items-center gap-2 min-w-0">
              {isSyncingOfflineQueue ? (
                <Loader2
                  className="h-4 w-4 shrink-0 animate-spin text-[#0D9488]"
                  aria-hidden="true"
                />
              ) : (
                <CheckCircle2
                  className="h-4 w-4 shrink-0 text-[#0D9488]"
                  aria-hidden="true"
                />
              )}
              <span className="font-semibold">
                {isSyncingOfflineQueue
                  ? 'Syncing queued cellar captures…'
                  : offlineStatusNotice}
              </span>
            </div>
            {!isSyncingOfflineQueue && (
              <button
                type="button"
                onClick={() => setOfflineStatusNotice(null)}
                aria-label="Dismiss sync notice"
                className="rounded-md p-1 text-[#0F766E] hover:bg-[#0D9488]/15"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Global Error Banner */}
        {errorMessage && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 rounded-xl border-[1.5px] border-red-200 bg-[#FEF2F2] px-4 py-3 text-xs text-red-900 shadow-xs"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle
                className="h-4 w-4 shrink-0 text-[#DC2626]"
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

        {activeTab === 'home' && (
          <LandingPage
            onLaunchWorkspace={() => setActiveTab('visit')}
            onQuickDemo={handleQuickDemoFromLanding}
            onOpenMobilePreview={() => {
              setIsMobileFieldMode(true);
              setActiveTab('visit');
            }}
            isLaunchingDemo={isAnalyzing}
            firstPresetName={presets[0]?.name ?? null}
          />
        )}

        {activeTab === 'visit' && (
          <div
            data-testid="visit-split-pane"
            className="relative"
          >
            {/* Primary Checklist & Upload Column */}
            <section
              aria-labelledby="checklist-workspace-heading"
              className={`space-y-5 transition-[padding] duration-200 ${
                !isMobileFieldMode && isFlagsDesktopExpanded
                  ? 'lg:pr-[404px] xl:pr-[434px]'
                  : 'lg:pr-0'
              }`}
            >
              {/* Workspace Canvas Header */}
              <div className="overflow-hidden rounded-2xl border-[1.5px] border-[#C8E2DC] border-l-4 border-l-[#0D9488] bg-white p-4 shadow-[0_2px_10px_-3px_rgba(13,148,136,0.08)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#CCFBF1] text-[#0D9488]">
                      <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h2
                        id="checklist-workspace-heading"
                        className="truncate text-sm font-semibold text-[#0F172A]"
                      >
                        Reonic Checklist Canvas
                      </h2>
                      <p className="truncate text-xs text-[#475569]">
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
                        className="inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-[#C8E2DC] bg-[#F4FBF9] px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:border-[#0D9488] hover:bg-[#CCFBF1]/50 hover:text-[#0F766E] disabled:opacity-50 transition"
                      >
                        {isUploadingQuickPhoto ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0D9488]" />
                        ) : (
                          <EcoIcon
                            name="photo"
                            enabled={isFrutigerEcoMode}
                            fallback={<Camera className="h-3.5 w-3.5 text-[#0D9488]" />}
                          />
                        )}
                        Add Photo
                      </button>
                      <button
                        type="button"
                        data-testid="add-note-btn"
                        onClick={() => {
                          setVoiceAutoFocusText(true);
                          setIsVoiceOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-[#C8E2DC] bg-[#F4FBF9] px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:border-[#0284C7] hover:bg-sky-50 hover:text-[#0284C7] transition"
                      >
                        <EcoIcon
                          name="note"
                          enabled={isFrutigerEcoMode}
                          fallback={<StickyNote className="h-3.5 w-3.5 text-[#0284C7]" aria-hidden="true" />}
                        />
                        + Add Note
                      </button>
                    </div>
                  ) : (
                    <span className="rounded-full border border-[#C8E2DC] bg-[#EBF8F5] px-2.5 py-1 text-xs font-semibold text-[#0F766E]">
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
                  analysisStartedAt={analysisStartedAt}
                  currentStage={analysisStage}
                  onSelectPreset={handleSelectPreset}
                  onCreateAndAnalyze={handleCreateAndAnalyze}
                />
              ) : (
                <ChecklistTreeView
                  checklist={visit.checklist}
                  items={visit.items}
                  photos={photosWithResolvedUrls}
                  highlightedItemId={highlightedItemId}
                  defaultCollapsed={true}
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

            {/* Fixed Collapsible Flags & Evidence Inspector (Desktop Right-Edge Dock + Mobile Bottom Sheet) */}
            <FlagsAndEvidenceSidebar
              flags={visit?.flags ?? []}
              photos={photosWithResolvedUrls}
              itemTitles={checklistItemTitles}
              onJumpToItem={handleJumpToItem}
              onInspectEvidence={handleInspectEvidence}
              onSelectPhoto={handleInspectPhoto}
              isOpenMobile={isFlagsMobileOpen}
              onCloseMobile={() => setIsFlagsMobileOpen(false)}
              isDesktopExpanded={isFlagsDesktopExpanded}
              onToggleDesktopExpanded={() =>
                setIsFlagsDesktopExpanded((prev) => !prev)
              }
              forceMobileMode={isMobileFieldMode}
            />
          </div>
        )}

        {activeTab === 'history' && (
          <PastInspectionsView
            visits={savedVisits}
            activeVisitId={visit?.visitId ?? null}
            isLoading={isLoadingHistory}
            openingVisitId={openingVisitId}
            deletingVisitId={deletingVisitId}
            onOpenVisit={handleOpenSavedVisit}
            onDeleteVisit={handleDeleteSavedVisit}
            onRefresh={refreshSavedVisits}
            onStartNewInspection={() => {
              setActiveTab('visit');
              setShowSetup(true);
            }}
          />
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
          <EvalDashboard
            activePipelineTrace={visit?.pipelineTrace ?? []}
            activeVisitName={visit?.name ?? null}
            activeVisitId={visit?.visitId ?? null}
            itemTitles={checklistItemTitles}
            partLabels={checklistPartLabels}
            externalIsRunning={isRunningBenchmarks}
            externalScorecard={latestBenchmarkScorecard}
            externalRunError={benchmarkRunError}
            onRunBenchmarksExternal={handleRunBenchmarksBackground}
          />
        )}
      </main>

      {/* Thumb-Friendly Mobile Bottom Navigation & Field Action Bar (< lg or Mobile Field Mode) */}
      <nav
        aria-label="Mobile field actions"
        className={
          isMobileFieldMode
            ? 'absolute inset-x-0 bottom-0 z-30 border-t border-[#C8E2DC] bg-white/95 backdrop-blur-md shadow-[0_-4px_16px_-6px_rgba(13,148,136,0.14)] pb-safe'
            : 'fixed inset-x-0 bottom-0 z-30 border-t border-[#C8E2DC] bg-white/85 backdrop-blur-md shadow-[0_-4px_16px_-6px_rgba(13,148,136,0.14)] pb-safe lg:hidden'
        }
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-1 px-2 py-1.5">
          <button
            type="button"
            onClick={triggerQuickCameraCapture}
            className="flex min-h-11 flex-col items-center justify-center rounded-lg py-1.5 text-[11px] font-medium text-[#475569] hover:bg-[#EBF8F5] hover:text-[#0F172A]"
          >
            <EcoIcon
              name="photo"
              enabled={isFrutigerEcoMode}
              sizeClass="h-5 w-5"
              fallback={<Camera className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />}
            />
            <span className="mt-0.5">Add Photo</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setVoiceAutoFocusText(false);
              setIsVoiceOpen(true);
            }}
            className="flex min-h-11 flex-col items-center justify-center rounded-lg bg-[#0D9488] py-1.5 text-[11px] font-semibold text-white shadow-xs hover:bg-[#0F766E]"
          >
            <EcoIcon
              name="voice"
              enabled={isFrutigerEcoMode}
              sizeClass="h-5 w-5"
              fallback={<Mic className="h-4 w-4 text-[#CCFBF1]" aria-hidden="true" />}
            />
            <span className="mt-0.5">Voice</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('visit');
              setIsFlagsMobileOpen(true);
            }}
            className="relative flex min-h-11 flex-col items-center justify-center rounded-lg py-1.5 text-[11px] font-medium text-[#475569] hover:bg-[#EBF8F5] hover:text-[#0F172A]"
          >
            <EcoIcon
              name="flags"
              enabled={isFrutigerEcoMode}
              sizeClass="h-5 w-5"
              fallback={<ShieldAlert className="h-4 w-4 text-[#D97706]" aria-hidden="true" />}
            />
            <span className="mt-0.5">Flags</span>
            {visitMetrics.unresolvedFlags > 0 && (
              <span
                data-testid="mobile-flags-badge"
                className="absolute right-2 top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold tabular-nums text-white"
              >
                {visitMetrics.unresolvedFlags}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setIsFollowupOpen(true)}
            className="flex min-h-11 flex-col items-center justify-center rounded-lg py-1.5 text-[11px] font-medium text-[#475569] hover:bg-[#EBF8F5] hover:text-[#0F172A]"
          >
            <EcoIcon
              name="mail"
              enabled={isFrutigerEcoMode}
              sizeClass="h-5 w-5"
              fallback={<Mail className="h-4 w-4 text-[#0284C7]" aria-hidden="true" />}
            />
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
                ? 'bg-[#CCFBF1] text-[#0F766E]'
                : 'text-[#475569] hover:bg-[#EBF8F5] hover:text-[#0F172A]'
            }`}
          >
            <EcoIcon
              name="trace"
              enabled={isFrutigerEcoMode}
              sizeClass="h-5 w-5"
              fallback={
                <AlertTriangle
                  className="h-4 w-4 text-[#475569]"
                  aria-hidden="true"
                />
              }
            />
            <span className="mt-0.5">Trace</span>
          </button>
        </div>
      </nav>
      </div>

      {/* Voice Copilot Slide-Up / Modal Overlay */}
      {isVoiceOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Voice Copilot"
          data-testid="voice-copilot-overlay"
          className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto p-3 sm:items-center sm:p-6"
        >
          <div
            aria-hidden="true"
            onClick={() => {
              setIsVoiceOpen(false);
              setVoiceAutoFocusText(false);
            }}
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs"
          />
          <div className="relative z-10 w-full max-w-lg my-auto">
            <VoiceCopilotWidget
              isOpen={isVoiceOpen}
              onClose={() => {
                setIsVoiceOpen(false);
                setVoiceAutoFocusText(false);
              }}
              autoFocusText={voiceAutoFocusText}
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
        itemTitles={checklistItemTitles}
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
        relatedTranscriptRefs={relatedTranscriptRefs}
      />

      {/* Live Camera Capture Modal (Desktop + Mobile) */}
      <CameraCaptureModal
        isOpen={isQuickCameraOpen}
        title="Take Site Photo"
        onClose={() => setIsQuickCameraOpen(false)}
        onCapture={(file) => {
          void uploadQuickPhotoFiles([file]);
        }}
        onFallbackFilePicker={() => quickCameraInputRef.current?.click()}
      />

      {/* Hidden Frutiger Eco Theme Switch Confirmation Toast */}
      {frutigerEcoToast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="frutiger-eco-toast"
          className="pointer-events-none fixed bottom-20 left-1/2 z-50 -translate-x-1/2 lg:bottom-6"
        >
          <div className="inline-flex items-center gap-2 rounded-full border border-[#0D9488]/40 bg-[#0B2545]/92 px-4 py-2 text-xs font-semibold text-white shadow-[0_10px_28px_-6px_rgba(13,148,136,0.45)] backdrop-blur-md">
            <CheckCircle2
              className="h-3.5 w-3.5 shrink-0 text-[#5EEAD4]"
              aria-hidden="true"
            />
            <span className="whitespace-nowrap">{frutigerEcoToast}</span>
          </div>
        </div>
      )}
    </div>
  );
}
