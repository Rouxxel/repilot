import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  Database,
  FileCheck2,
  HardDrive,
  Loader2,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  fetchBenchmarks,
  fetchTelemetry,
  runBenchmarks,
} from '../../api/client';
import type {
  BenchmarkCase,
  BenchmarkCaseScore,
  BenchmarkScorecard,
  ItemComparisonResult,
  ItemStatus,
  StageName,
  StageTrace,
  TelemetrySummaryResponse,
} from '../../types/visit.types';
import {
  formatDisplayTimestamp,
  formatDurationSeconds,
  formatHumanTag,
  formatScorecardRunLabel,
} from '../../utils/formatters';

export type EvalDashboardProps = {
  loadBenchmarks?: () => Promise<BenchmarkCase[]>;
  loadTelemetry?: () => Promise<TelemetrySummaryResponse>;
  executeBenchmarks?: () => Promise<BenchmarkScorecard>;
  activePipelineTrace?: StageTrace[];
  activeVisitName?: string | null;
  activeVisitId?: string | null;
  itemTitles?: Record<string, string>;
  partLabels?: Record<string, string>;
  externalIsRunning?: boolean;
  externalScorecard?: BenchmarkScorecard | null;
  externalRunError?: string | null;
  onRunBenchmarksExternal?: () => Promise<BenchmarkScorecard | null>;
};

type StageLatencyEntry = {
  stage: StageName;
  label: string;
  durationMs: number;
  estimated: boolean;
};

type EdgeCaseItem = {
  id: string;
  title: string;
  category: string;
  description: string;
  mitigation: string;
};

const STAGE_WEIGHTS: ReadonlyArray<{
  stage: StageName;
  label: string;
  weight: number;
}> = [
  { stage: 'checklist_index', label: 'Checklist Index', weight: 0.03 },
  { stage: 'vision_quality', label: 'Vision & Photo Quality', weight: 0.42 },
  { stage: 'transcript_extraction', label: 'Transcript Extraction', weight: 0.18 },
  { stage: 'cross_modal_synthesis', label: 'Cross-Modal Synthesis', weight: 0.25 },
  { stage: 'regulatory_grounding', label: 'Regulatory Grounding', weight: 0.12 },
];

const HONEST_EDGE_CASES: readonly EdgeCaseItem[] = [
  {
    id: 'typenschild-ocr',
    title: 'Blurred or Sun-Glare Typenschild OCR',
    category: 'Vision / OCR',
    description:
      'Heavy flash reflection, low-light basement blur, or oblique angles on boiler and meter nameplates can drop model/serial OCR accuracy.',
    mitigation:
      'Photo quality gate flags reflection/blur retakes and leaves uncertain fields missing instead of fabricating part numbers.',
  },
  {
    id: 'welleternit-asbestos',
    title: 'Obscured Welleternit Roofs (TRGS 519)',
    category: 'Safety / Regulatory',
    description:
      'Ground-level or moss-covered photos can surface suspected pre-1993 fiber-cement sheets, but visual AI cannot certify asbestos absence.',
    mitigation:
      'Flags high-severity TRGS 519 hazard alerts requiring physical lab confirmation before any PV roof mounting.',
  },
  {
    id: 'dialects-noisy-basements',
    title: 'Unlabeled Regional Dialects & Noisy Basements',
    category: 'Speech / Transcript',
    description:
      'Strong regional German dialects, overlapping speakers, or loud pump/boiler room noise can reduce entity recall during voice capture.',
    mitigation:
      'Every extracted claim links to its exact timestamped quote so consultants can verify or override in one tap.',
  },
  {
    id: 'signature-human-boundary',
    title: 'Human-in-the-Loop Signature & Conflict Boundary',
    category: 'Governance',
    description:
      'Legal sign-off fields and unresolved photo-vs-transcript contradictions cannot be safely auto-committed by an autonomous agent.',
    mitigation:
      'Signature items remain locked as "needs human", and conflicts require explicit consultant resolution before final export.',
  },
];

function formatPercent(value: number): string {
  const clamped = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  return `${(clamped * 100).toFixed(1)}%`;
}

function formatError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return fallback;
}

function formatComparisonValue(
  value: unknown,
  partLabels?: Record<string, string>,
): string {
  const resolveLabel = (raw: string): string =>
    partLabels?.[raw]?.trim() || raw;

  if (value === null || value === undefined || value === '') {
    return '— (empty)';
  }
  if (typeof value === 'string') {
    return resolveLabel(value);
  }
  if (Array.isArray(value)) {
    return value.length === 0
      ? '— (empty)'
      : value.map((entry) => resolveLabel(String(entry))).join(', ');
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) {
      return '— (empty)';
    }
    return entries
      .map(([slotId, files]) => {
        const slotName = partLabels?.[slotId]?.trim() || `${slotId.slice(0, 8)}…`;
        const rendered = Array.isArray(files) ? files.join(', ') : String(files);
        return `${slotName}: [${rendered}]`;
      })
      .join(' | ');
  }
  return String(value);
}

function getMetricTone(value: number): {
  bar: string;
  text: string;
  badge: string;
} {
  if (value >= 0.9) {
    return {
      bar: 'bg-emerald-500',
      text: 'text-emerald-700',
      badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }
  if (value >= 0.75) {
    return {
      bar: 'bg-amber-500',
      text: 'text-amber-700',
      badge: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  return {
    bar: 'bg-red-500',
    text: 'text-red-700',
    badge: 'bg-red-50 text-red-800 border-red-200',
  };
}

function getStatusPillClass(status: ItemStatus): string {
  switch (status) {
    case 'filled':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'conflict':
      return 'bg-red-50 text-red-800 border-red-200';
    case 'missing':
      return 'bg-slate-100 text-slate-700 border-slate-200';
    case 'needs_human':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'hidden':
    default:
      return 'bg-slate-50 text-slate-500 border-slate-200';
  }
}

function getProviderMeta(provider: string): {
  label: string;
  barClass: string;
  pillClass: string;
} {
  const normalized = provider.toLowerCase();
  if (normalized.includes('gemini')) {
    return {
      label: 'Gemini (Primary)',
      barClass: 'bg-reonic-cobalt',
      pillClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    };
  }
  if (normalized.includes('nebius')) {
    return {
      label: 'Nebius (Failover)',
      barClass: 'bg-amber-500',
      pillClass: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  if (normalized.includes('tavily')) {
    return {
      label: 'Tavily',
      barClass: 'bg-emerald-500',
      pillClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }
  return {
    label: provider.charAt(0).toUpperCase() + provider.slice(1),
    barClass: 'bg-reonic-slate',
    pillClass: 'bg-slate-100 text-slate-700 border-slate-200',
  };
}

function getFlagCategoryLabel(category: string): string {
  switch (category.toLowerCase()) {
    case 'hazard':
      return 'Hazard (Asbestos / Roof / Safety)';
    case 'regulatory':
      return 'Regulatory (TRGS 519 / VDE / TA Lärm)';
    case 'conflict':
      return 'Cross-Modal Conflict';
    case 'missing':
      return 'Missing Mandatory Evidence';
    case 'quality':
      return 'Photo Quality Gate';
    default:
      return category;
  }
}

export function EvalDashboard({
  loadBenchmarks = fetchBenchmarks,
  loadTelemetry = fetchTelemetry,
  executeBenchmarks = runBenchmarks,
  activePipelineTrace = [],
  activeVisitName = null,
  itemTitles,
  partLabels,
  externalIsRunning,
  externalScorecard = null,
  externalRunError = null,
  onRunBenchmarksExternal,
}: EvalDashboardProps) {
  const [benchmarks, setBenchmarks] = useState<BenchmarkCase[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetrySummaryResponse | null>(
    null,
  );
  const [localScorecard, setLocalScorecard] = useState<BenchmarkScorecard | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [localIsRunning, setLocalIsRunning] = useState(false);
  const [localErrorMessage, setLocalErrorMessage] = useState<string | null>(null);
  const [expandedCases, setExpandedCases] = useState<Record<string, boolean>>(
    {},
  );

  const isRunning = externalIsRunning ?? localIsRunning;
  const scorecard = externalScorecard ?? localScorecard;
  const errorMessage = externalRunError ?? localErrorMessage;

  const setScorecard = setLocalScorecard;
  const setErrorMessage = setLocalErrorMessage;

  const loadDashboardData = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);

    const [benchmarksResult, telemetryResult] = await Promise.allSettled([
      loadBenchmarks(),
      loadTelemetry(),
    ]);

    const errors: string[] = [];

    if (benchmarksResult.status === 'fulfilled') {
      setBenchmarks(benchmarksResult.value);
    } else {
      errors.push(
        formatError(
          benchmarksResult.reason,
          'Unable to load synthetic benchmark cases.',
        ),
      );
    }

    if (telemetryResult.status === 'fulfilled') {
      setTelemetry(telemetryResult.value);
      if (telemetryResult.value.latestScorecard) {
        setScorecard((prev) => prev ?? telemetryResult.value.latestScorecard ?? null);
      }
    } else {
      errors.push(
        formatError(
          telemetryResult.reason,
          'Unable to load ClickHouse / local telemetry summary.',
        ),
      );
    }

    if (errors.length > 0) {
      setErrorMessage(errors.join(' '));
    }
    setIsLoading(false);
  }, [loadBenchmarks, loadTelemetry]);

  useEffect(() => {
    let active = true;

    const bootstrap = async () => {
      setIsLoading(true);
      setErrorMessage(null);

      const [benchmarksResult, telemetryResult] = await Promise.allSettled([
        loadBenchmarks(),
        loadTelemetry(),
      ]);

      if (!active) {
        return;
      }

      const errors: string[] = [];

      if (benchmarksResult.status === 'fulfilled') {
        setBenchmarks(benchmarksResult.value);
      } else {
        errors.push(
          formatError(
            benchmarksResult.reason,
            'Unable to load synthetic benchmark cases.',
          ),
        );
      }

      if (telemetryResult.status === 'fulfilled') {
        setTelemetry(telemetryResult.value);
        if (telemetryResult.value.latestScorecard) {
          setScorecard(telemetryResult.value.latestScorecard);
        }
      } else {
        errors.push(
          formatError(
            telemetryResult.reason,
            'Unable to load ClickHouse / local telemetry summary.',
          ),
        );
      }

      if (errors.length > 0) {
        setErrorMessage(errors.join(' '));
      }
      setIsLoading(false);
    };

    void bootstrap();
    return () => {
      active = false;
    };
  }, [loadBenchmarks, loadTelemetry]);

  // Refresh telemetry summary automatically whenever a background benchmark run completes
  useEffect(() => {
    if (!externalScorecard) {
      return;
    }
    let active = true;
    const syncTelemetry = async () => {
      try {
        const refreshed = await loadTelemetry();
        if (active) {
          setTelemetry(refreshed);
        }
      } catch {
        // Keep existing telemetry on transient refresh error.
      }
    };
    void syncTelemetry();
    return () => {
      active = false;
    };
  }, [externalScorecard, loadTelemetry]);

  const handleRunBenchmarks = useCallback(async () => {
    if (isRunning) {
      return;
    }
    if (onRunBenchmarksExternal) {
      const nextScorecard = await onRunBenchmarksExternal();
      if (nextScorecard) {
        try {
          const refreshedTelemetry = await loadTelemetry();
          setTelemetry(refreshedTelemetry);
        } catch {
          // Keep the freshly computed scorecard even if telemetry refresh fails.
        }
      }
      return;
    }
    setLocalIsRunning(true);
    setErrorMessage(null);
    try {
      const nextScorecard = await executeBenchmarks();
      setScorecard(nextScorecard);
      try {
        const refreshedTelemetry = await loadTelemetry();
        setTelemetry(refreshedTelemetry);
      } catch {
        // Keep the freshly computed scorecard even if telemetry refresh fails.
      }
    } catch (err) {
      setErrorMessage(
        formatError(err, 'Failed to execute synthetic benchmark suite.'),
      );
    } finally {
      setLocalIsRunning(false);
    }
  }, [executeBenchmarks, isRunning, loadTelemetry, onRunBenchmarksExternal, setErrorMessage, setScorecard]);

  const toggleCaseExpansion = useCallback((caseId: string) => {
    setExpandedCases((prev) => ({
      ...prev,
      [caseId]: !prev[caseId],
    }));
  }, []);

  const kpiCards = useMemo(() => {
    return [
      {
        id: 'field-accuracy',
        label: 'Field Accuracy',
        subtitle: 'Radio, Checkbox & Freetext exact match',
        value: scorecard ? scorecard.overallFieldAccuracy : null,
      },
      {
        id: 'slot-accuracy',
        label: 'Image Slot Precision / Recall',
        subtitle: 'Unsorted photo-to-ImagePart slot F1',
        value: scorecard ? scorecard.overallSlotAccuracy : null,
      },
      {
        id: 'conflict-recall',
        label: 'Conflict Recall',
        subtitle: 'Photo vs. transcript contradiction detection',
        value: scorecard ? scorecard.overallConflictRecall : null,
      },
      {
        id: 'hazard-recall',
        label: 'Hazard Flag Recall',
        subtitle: 'TRGS 519, VDE-AR-N 4100 & TA Lärm flags',
        value: scorecard ? scorecard.overallHazardRecall : null,
      },
      {
        id: 'zero-hallucination',
        label: 'Zero-Hallucination Rate',
        subtitle: 'Unmentioned items kept strictly missing',
        value: scorecard ? scorecard.overallZeroHallucinationRate : null,
      },
    ];
  }, [scorecard]);

  const stageLatencies = useMemo<StageLatencyEntry[]>(() => {
    if (activePipelineTrace.length > 0) {
      const byStage = new Map<StageName, number[]>();
      for (const trace of activePipelineTrace) {
        const existing = byStage.get(trace.stage) ?? [];
        existing.push(trace.durationMs);
        byStage.set(trace.stage, existing);
      }
      return STAGE_WEIGHTS.map((meta) => {
        const samples = byStage.get(meta.stage) ?? [];
        const avg =
          samples.length > 0
            ? Math.round(
                samples.reduce((sum, ms) => sum + ms, 0) / samples.length,
              )
            : 0;
        return {
          stage: meta.stage,
          label: meta.label,
          durationMs: avg,
          estimated: false,
        };
      });
    }

    const avgTotal = telemetry?.averageDurationMs ?? 0;
    if (avgTotal <= 0) {
      return [];
    }
    return STAGE_WEIGHTS.map((meta) => ({
      stage: meta.stage,
      label: meta.label,
      durationMs: Math.max(1, Math.round(avgTotal * meta.weight)),
      estimated: true,
    }));
  }, [activePipelineTrace, telemetry]);

  const maxStageLatencyMs = useMemo(
    () => Math.max(1, ...stageLatencies.map((entry) => entry.durationMs)),
    [stageLatencies],
  );

  const providerEntries = useMemo(() => {
    const breakdown = telemetry?.providerBreakdown ?? {};
    const entries = Object.entries(breakdown)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1]);
    const total = entries.reduce((sum, [, count]) => sum + count, 0);
    return entries.map(([provider, count]) => ({
      provider,
      count,
      share: total > 0 ? count / total : 0,
      meta: getProviderMeta(provider),
    }));
  }, [telemetry]);

  const confidenceBuckets = useMemo(() => {
    const runs = telemetry?.recentRuns ?? [];
    const buckets = [
      { id: '95-100', label: '95–100%', count: 0, barClass: 'bg-emerald-500' },
      { id: '85-94', label: '85–94%', count: 0, barClass: 'bg-reonic-cobalt' },
      { id: '70-84', label: '70–84%', count: 0, barClass: 'bg-amber-500' },
      { id: 'lt-70', label: '< 70%', count: 0, barClass: 'bg-red-500' },
    ];

    for (const run of runs) {
      const pct = run.averageConfidence * 100;
      if (pct >= 95) {
        buckets[0].count += 1;
      } else if (pct >= 85) {
        buckets[1].count += 1;
      } else if (pct >= 70) {
        buckets[2].count += 1;
      } else {
        buckets[3].count += 1;
      }
    }

    const maxCount = Math.max(1, ...buckets.map((bucket) => bucket.count));
    return buckets.map((bucket) => ({
      ...bucket,
      widthPercent:
        bucket.count > 0 ? Math.max(8, Math.round((bucket.count / maxCount) * 100)) : 0,
    }));
  }, [telemetry]);

  const flagEntries = useMemo(() => {
    const breakdown = telemetry?.flagCategoryBreakdown ?? {};
    const entries = Object.entries(breakdown)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1]);
    const maxCount = Math.max(1, ...entries.map(([, count]) => count));
    return entries.map(([category, count]) => ({
      category,
      label: getFlagCategoryLabel(category),
      count,
      widthPercent: Math.max(8, Math.round((count / maxCount) * 100)),
    }));
  }, [telemetry]);

  const caseScoreById = useMemo(() => {
    const map = new Map<string, BenchmarkCaseScore>();
    for (const item of scorecard?.cases ?? []) {
      map.set(item.caseId, item);
    }
    return map;
  }, [scorecard]);

  const isClickHouseConnected = Boolean(telemetry?.clickhouseConnected);

  return (
    <div
      data-testid="eval-dashboard"
      className="space-y-6"
    >
      {/* Hero Header & 1-Click Benchmark Runner */}
      <section
        aria-labelledby="evals-dashboard-heading"
        className="rounded-2xl border-[1.5px] border-[#C8E2DC] border-t-4 border-t-[#0D9488] bg-white p-5 shadow-[0_2px_10px_-3px_rgba(13,148,136,0.08)]"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#CCFBF1] text-[#0D9488]">
                <BarChart3 className="h-4 w-4" aria-hidden="true" />
              </span>
              <h2
                id="evals-dashboard-heading"
                className="text-base font-semibold text-[#0F172A] sm:text-lg"
              >
                Synthetic Benchmarks &amp; ClickHouse Telemetry
              </h2>
              <span
                data-testid="clickhouse-status-badge"
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  isClickHouseConnected
                    ? 'border-[#0D9488]/30 bg-[#CCFBF1]/70 text-[#0F766E]'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                {isClickHouseConnected ? (
                  <Database className="h-3 w-3 text-[#0D9488]" aria-hidden="true" />
                ) : (
                  <HardDrive className="h-3 w-3 text-[#D97706]" aria-hidden="true" />
                )}
                {isClickHouseConnected
                  ? 'ClickHouse Cloud Connected'
                  : 'Local JSONL Fallback'}
              </span>
            </div>
            <p className="mt-1.5 max-w-3xl text-xs text-[#475569]">
              Quantitative verification across the 4 signature Reonic site-visit
              scenarios: field accuracy, unsorted ImagePart slot precision &amp;
              recall, cross-modal conflict detection, regulatory hazard recall,
              and zero-hallucination enforcement.
            </p>
            <div
              data-testid="eval-scope-strip"
              className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] font-semibold"
            >
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#0D9488]/30 bg-[#CCFBF1]/70 px-2.5 py-0.5 text-[#0F766E]">
                Evaluated: {benchmarks.length || 4} Ground-Truth Scenarios
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[#0284C7] tabular-nums">
                Telemetry Scope: All {telemetry?.totalRuns ?? 0}{' '}
                {(telemetry?.totalRuns ?? 0) === 1 ? 'Analyzed Inspection' : 'Analyzed Inspections'}
              </span>
              {activeVisitName && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C8E2DC] bg-[#F4FBF9] px-2.5 py-0.5 text-[#0F172A]">
                  Active Workspace: {activeVisitName}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
            <button
              type="button"
              disabled={isLoading || isRunning}
              onClick={() => void loadDashboardData()}
              className="inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-[#C8E2DC] bg-[#F4FBF9] px-3 py-2 text-xs font-semibold text-[#0F172A] hover:border-[#0D9488] hover:text-[#0F766E] disabled:opacity-50 transition"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#0D9488] ${isLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => void handleRunBenchmarks()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#0F766E] disabled:opacity-60 transition"
            >
              {isRunning ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#CCFBF1]" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4 text-[#CCFBF1]" aria-hidden="true" />
              )}
              {isRunning ? 'Running Benchmark Suite…' : 'Run Benchmark Suite'}
            </button>
          </div>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Headline KPI Cards */}
        <div
          data-testid="eval-kpi-grid"
          className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
        >
          {kpiCards.map((kpi) => {
            const tone =
              kpi.value !== null
                ? getMetricTone(kpi.value)
                : {
                    bar: 'bg-slate-300',
                    text: 'text-slate-500',
                    badge: 'bg-slate-50 text-slate-600 border-slate-200',
                  };
            const barWidth =
              kpi.value !== null
                ? Math.max(4, Math.min(100, Math.round(kpi.value * 100)))
                : 0;

            return (
              <div
                key={kpi.id}
                data-testid={`kpi-card-${kpi.id}`}
                className="rounded-xl border-[1.5px] border-[#D8EAE6] bg-[#F4FBF9]/80 p-3.5 shadow-[0_2px_8px_-4px_rgba(13,148,136,0.12)]"
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#475569]">
                  {kpi.label}
                </p>
                <p className={`mt-1.5 text-2xl font-bold tabular-nums ${tone.text}`}>
                  {kpi.value !== null ? formatPercent(kpi.value) : '—'}
                </p>
                <div
                  className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#D8EAE6]"
                  aria-hidden="true"
                >
                  <div
                    className={`h-full rounded-full transition-all ${tone.bar}`}
                    style={{ width: `${barWidth}%` }}
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-[#475569]">{kpi.subtitle}</p>
              </div>
            );
          })}
        </div>

        {scorecard && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-[#475569]">
            <span>
              Latest Scorecard:{' '}
              <span
                title={scorecard.runId}
                className="font-semibold text-[#0F172A]"
              >
                {formatScorecardRunLabel(scorecard.runId)}
              </span>
            </span>
            <span>Recorded: {formatDisplayTimestamp(scorecard.createdAt)}</span>
          </div>
        )}
      </section>

      {/* Signature Reonic Benchmark Suite & Per-Case Scorecard */}
      <section
        aria-labelledby="benchmark-suite-heading"
        className="rounded-2xl border-[1.5px] border-[#C8E2DC] border-t-4 border-t-[#0284C7] bg-white p-5 shadow-[0_2px_10px_-3px_rgba(13,148,136,0.08)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D8EAE6] pb-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-100 text-[#0284C7]">
              <FileCheck2 className="h-4 w-4" aria-hidden="true" />
            </span>
            <h3
              id="benchmark-suite-heading"
              className="text-sm font-semibold text-[#0F172A]"
            >
              Signature Reonic Judging Scenarios ({benchmarks.length})
            </h3>
          </div>
          <span className="text-[11px] text-[#475569]">
            Expand any evaluated case to audit expected vs. predicted items
          </span>
        </div>

        {/* Benchmark Case Cards */}
        {benchmarks.length === 0 && !isLoading ? (
          <div className="mt-4 rounded-xl border border-dashed border-[#C8E2DC] bg-[#F4FBF9] px-4 py-6 text-center text-xs text-[#475569]">
            No synthetic benchmark cases loaded yet. Start the backend API or
            click Refresh.
          </div>
        ) : (
          <div
            data-testid="benchmark-cases-list"
            className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2"
          >
            {benchmarks.map((bench) => {
              const score = caseScoreById.get(bench.caseId);
              return (
                <article
                  key={bench.caseId}
                  data-testid={`benchmark-case-${bench.caseId}`}
                  className="rounded-xl border-[1.5px] border-[#D8EAE6] bg-[#F4FBF9]/70 p-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="inline-flex rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#0284C7]">
                        {bench.scenarioTag}
                      </span>
                      <h4 className="mt-1 text-xs font-semibold text-[#0F172A] sm:text-sm">
                        {bench.name}
                      </h4>
                    </div>
                    {score && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${getMetricTone(score.fieldAccuracy).badge}`}
                      >
                        {formatPercent(score.fieldAccuracy)} Field
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs text-[#475569]">
                    {bench.description}
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] tabular-nums text-[#475569]">
                    <span className="rounded-md border border-[#D8EAE6] bg-white px-2 py-0.5">
                      {bench.imageFileNames.length} photos
                    </span>
                    <span className="rounded-md border border-[#D8EAE6] bg-white px-2 py-0.5">
                      {bench.expectedItems.length} expected items
                    </span>
                    <span className="rounded-md border border-[#D8EAE6] bg-white px-2 py-0.5">
                      {bench.expectedFlags.length} expected flags
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Per-Case Scorecard & Expandable Expected vs. Predicted Breakdown */}
        {scorecard && scorecard.cases.length > 0 && (
          <div className="mt-5">
            <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[#475569]">
              Per-Case Scorecard &amp; Item-by-Item Audit
            </h4>
            <div
              data-testid="benchmark-scorecard-table"
              className="overflow-hidden rounded-xl border-[1.5px] border-[#D8EAE6]"
            >
              <div className="divide-y divide-[#D8EAE6]">
                {scorecard.cases.map((caseScore) => {
                  const isExpanded = Boolean(expandedCases[caseScore.caseId]);
                  const passedCount = caseScore.itemComparisons.filter(
                    (c) => c.passed,
                  ).length;
                  const totalComparisons = caseScore.itemComparisons.length;

                  return (
                    <div
                      key={caseScore.caseId}
                      data-testid={`scorecard-row-${caseScore.caseId}`}
                      className="bg-white"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-[#F4FBF9]/70">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => toggleCaseExpansion(caseScore.caseId)}
                            aria-expanded={isExpanded}
                            aria-label={`Toggle item diff for ${caseScore.name}`}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#C8E2DC] bg-white text-[#475569] hover:border-[#0D9488] hover:text-[#0F766E]"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <ChevronRight className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[#0F172A] sm:text-sm">
                              {caseScore.name}
                            </p>
                            <p className="text-[11px] tabular-nums text-[#475569]">
                              {passedCount}/{totalComparisons} items matched ·{' '}
                              {formatDurationSeconds(caseScore.durationMs)}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="rounded-md border border-[#D8EAE6] bg-[#F4FBF9] px-2 py-1 font-medium text-[#475569]">
                            Field:{' '}
                            <strong className="tabular-nums text-[#0F172A]">
                              {formatPercent(caseScore.fieldAccuracy)}
                            </strong>
                          </span>
                          <span className="rounded-md border border-[#D8EAE6] bg-[#F4FBF9] px-2 py-1 font-medium text-[#475569]">
                            Slots:{' '}
                            <strong className="tabular-nums text-[#0F172A]">
                              {formatPercent(caseScore.slotAccuracy)}
                            </strong>
                          </span>
                          <span className="rounded-md border border-[#D8EAE6] bg-[#F4FBF9] px-2 py-1 font-medium text-[#475569]">
                            Conflict:{' '}
                            <strong className="tabular-nums text-[#0F172A]">
                              {formatPercent(caseScore.conflictRecall)}
                            </strong>
                          </span>
                          <span className="rounded-md border border-[#D8EAE6] bg-[#F4FBF9] px-2 py-1 font-medium text-[#475569]">
                            Hazard:{' '}
                            <strong className="tabular-nums text-[#0F172A]">
                              {formatPercent(caseScore.hazardRecall)}
                            </strong>
                          </span>
                          <span className="rounded-md border border-[#D8EAE6] bg-[#F4FBF9] px-2 py-1 font-medium text-[#475569]">
                            Zero-Halluc.:{' '}
                            <strong className="tabular-nums text-[#0F172A]">
                              {formatPercent(caseScore.zeroHallucinationRate)}
                            </strong>
                          </span>
                        </div>
                      </div>

                      {isExpanded && (
                        <div
                          data-testid={`case-diff-${caseScore.caseId}`}
                          className="border-t border-[#D8EAE6] bg-[#F4FBF9]/80 px-4 py-3"
                        >
                          {caseScore.itemComparisons.length === 0 ? (
                            <p className="text-xs text-[#475569]">
                              No item-level comparisons recorded for this case.
                            </p>
                          ) : (
                            <div className="overflow-x-auto">
                              <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                                <thead>
                                  <tr className="border-b border-[#D8EAE6] text-[11px] uppercase tracking-wide text-[#475569]">
                                    <th className="py-2 pr-3 font-semibold">Checklist Item</th>
                                    <th className="py-2 pr-3 font-semibold">Expected</th>
                                    <th className="py-2 pr-3 font-semibold">Predicted</th>
                                    <th className="py-2 font-semibold text-right">Result</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[#D8EAE6]/70">
                                  {caseScore.itemComparisons.map(
                                    (comp: ItemComparisonResult) => {
                                      const resolvedItemName =
                                        itemTitles?.[comp.itemId]?.trim() || comp.itemId;
                                      return (
                                        <tr key={comp.itemId}>
                                          <td
                                            title={comp.itemId}
                                            className="py-2 pr-3 text-xs font-medium text-[#0F172A]"
                                          >
                                            {resolvedItemName}
                                          </td>
                                          <td className="py-2 pr-3">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                              <span
                                                className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getStatusPillClass(comp.expectedStatus)}`}
                                              >
                                                {formatHumanTag(comp.expectedStatus)}
                                              </span>
                                              <span className="text-[#0F172A]">
                                                {formatComparisonValue(
                                                  comp.expectedValue,
                                                  partLabels,
                                                )}
                                              </span>
                                            </div>
                                          </td>
                                          <td className="py-2 pr-3">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                              <span
                                                className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getStatusPillClass(comp.predictedStatus)}`}
                                              >
                                                {formatHumanTag(comp.predictedStatus)}
                                              </span>
                                              <span className="text-[#0F172A]">
                                                {formatComparisonValue(
                                                  comp.predictedValue,
                                                  partLabels,
                                                )}
                                              </span>
                                            </div>
                                          </td>
                                          <td className="py-2 text-right">
                                            {comp.passed ? (
                                              <span className="inline-flex items-center gap-1 rounded-full bg-[#CCFBF1] px-2 py-0.5 text-[11px] font-semibold text-[#0F766E]">
                                                <CheckCircle2
                                                  className="h-3 w-3"
                                                  aria-hidden="true"
                                                />
                                                Match
                                              </span>
                                            ) : (
                                              <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF2F2] px-2 py-0.5 text-[11px] font-semibold text-[#DC2626]">
                                                <XCircle
                                                  className="h-3 w-3"
                                                  aria-hidden="true"
                                                />
                                                Miss
                                              </span>
                                            )}
                                          </td>
                                        </tr>
                                      );
                                    },
                                  )}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* ClickHouse / Local Telemetry Analytics Grid */}
      <section
        aria-labelledby="telemetry-analytics-heading"
        data-testid="telemetry-panel"
        className="rounded-2xl border-[1.5px] border-[#C8E2DC] border-t-4 border-t-[#0D9488] bg-white p-5 shadow-[0_2px_10px_-3px_rgba(13,148,136,0.08)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D8EAE6] pb-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#CCFBF1] text-[#0D9488]">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </span>
            <h3
              id="telemetry-analytics-heading"
              className="text-sm font-semibold text-[#0F172A]"
            >
              Pipeline Telemetry &amp; Observability
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 rounded-md border border-[#D8EAE6] bg-[#F4FBF9] px-2.5 py-1 font-medium text-[#475569]">
              Total Runs:{' '}
              <strong data-testid="telemetry-total-runs" className="tabular-nums text-[#0F172A]">
                {telemetry?.totalRuns ?? 0}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1 rounded-md border border-[#D8EAE6] bg-[#F4FBF9] px-2.5 py-1 font-medium text-[#475569]">
              <Clock className="h-3.5 w-3.5 text-[#0D9488]" aria-hidden="true" />
              Avg Latency:{' '}
              <strong className="tabular-nums text-[#0F172A]">
                {telemetry ? formatDurationSeconds(telemetry.averageDurationMs) : '—'}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1 rounded-md border border-[#D8EAE6] bg-[#F4FBF9] px-2.5 py-1 font-medium text-[#475569]">
              Avg Confidence:{' '}
              <strong className="tabular-nums text-[#0F172A]">
                {telemetry && telemetry.totalRuns > 0
                  ? formatPercent(telemetry.averageConfidence)
                  : '—'}
              </strong>
            </span>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Average Latency per Pipeline Stage */}
          <div
            data-testid="stage-latency-panel"
            className="rounded-xl border-[1.5px] border-[#D8EAE6] bg-[#F4FBF9]/70 p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-[#0F172A]">
                Average Latency per Pipeline Stage
              </h4>
              <span className="text-[11px] text-[#475569]">
                {activePipelineTrace.length > 0
                  ? 'Live visit trace'
                  : 'Weighted from telemetry avg'}
              </span>
            </div>

            {stageLatencies.length === 0 ? (
              <p className="mt-3 text-xs text-[#475569]">
                Run a site visit or benchmark suite to record per-stage latency
                timings.
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {stageLatencies.map((stage) => {
                  const widthPercent = Math.max(
                    5,
                    Math.min(
                      100,
                      Math.round((stage.durationMs / maxStageLatencyMs) * 100),
                    ),
                  );
                  return (
                    <li key={stage.stage} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-[#475569]">
                          {stage.label}
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-[#0F172A]">
                          {formatDurationSeconds(stage.durationMs)}
                        </span>
                      </div>
                      <div
                        className="h-2 w-full overflow-hidden rounded-full bg-[#D8EAE6]"
                        aria-hidden="true"
                      >
                        <div
                          className="h-full rounded-full bg-[#0D9488] transition-all"
                          style={{ width: `${widthPercent}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Gemini vs. Nebius Provider Call Share */}
          <div
            data-testid="provider-share-panel"
            className="rounded-xl border-[1.5px] border-[#D8EAE6] bg-[#F4FBF9]/70 p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
                <Cpu className="h-3.5 w-3.5 text-[#0284C7]" aria-hidden="true" />
                Gemini vs. Nebius Provider Call Share
              </h4>
              <span className="text-[11px] text-[#475569]">
                Auto-failover routing mix
              </span>
            </div>

            {providerEntries.length === 0 ? (
              <p className="mt-3 text-xs text-[#475569]">
                No provider execution calls recorded yet.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                <div
                  className="flex h-3 w-full overflow-hidden rounded-full bg-[#D8EAE6]"
                  aria-hidden="true"
                >
                  {providerEntries.map((entry) => (
                    <div
                      key={entry.provider}
                      className={`h-full ${entry.meta.barClass}`}
                      style={{
                        width: `${Math.max(4, Math.round(entry.share * 100))}%`,
                      }}
                    />
                  ))}
                </div>
                <ul className="space-y-2">
                  {providerEntries.map((entry) => (
                    <li
                      key={entry.provider}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${entry.meta.pillClass}`}
                      >
                        {entry.meta.label}
                      </span>
                      <span className="font-mono text-[11px] font-semibold tabular-nums text-[#0F172A]">
                        {entry.count} runs ({formatPercent(entry.share)})
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Confidence Distribution Histogram */}
          <div
            data-testid="confidence-histogram-panel"
            className="rounded-xl border-[1.5px] border-[#D8EAE6] bg-[#F4FBF9]/70 p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-[#0F172A]">
                Confidence Distribution Histogram
              </h4>
              <span className="text-[11px] tabular-nums text-[#475569]">
                Recent {telemetry?.recentRuns.length ?? 0} runs
              </span>
            </div>
            <ul className="mt-3 space-y-2.5">
              {confidenceBuckets.map((bucket) => (
                <li key={bucket.id} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium tabular-nums text-[#475569]">
                      {bucket.label}
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#0F172A]">
                      {bucket.count}
                    </span>
                  </div>
                  <div
                    className="h-2 w-full overflow-hidden rounded-full bg-[#D8EAE6]"
                    aria-hidden="true"
                  >
                    <div
                      className={`h-full rounded-full transition-all ${bucket.barClass}`}
                      style={{ width: `${bucket.widthPercent}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {/* Top Triggered Hazard & Flag Categories */}
          <div
            data-testid="hazard-flags-panel"
            className="rounded-xl border-[1.5px] border-[#D8EAE6] bg-[#F4FBF9]/70 p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
                <ShieldAlert
                  className="h-3.5 w-3.5 text-[#D97706]"
                  aria-hidden="true"
                />
                Top Triggered Hazard &amp; Flag Categories
              </h4>
              <span className="text-[11px] text-[#475569]">
                Across all logged visits
              </span>
            </div>

            {flagEntries.length === 0 ? (
              <p className="mt-3 text-xs text-[#475569]">
                No hazard, conflict, or regulatory flags logged yet.
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {flagEntries.map((entry) => (
                  <li key={entry.category} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[#475569]">
                        {entry.label}
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-[#0F172A]">
                        {entry.count}
                      </span>
                    </div>
                    <div
                      className="h-2 w-full overflow-hidden rounded-full bg-[#D8EAE6]"
                      aria-hidden="true"
                    >
                      <div
                        className="h-full rounded-full bg-[#D97706] transition-all"
                        style={{ width: `${entry.widthPercent}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Honest Edge Cases & Current Failure Modes Callout */}
      <section
        aria-labelledby="edge-cases-heading"
        data-testid="edge-cases-section"
        className="rounded-2xl border-[1.5px] border-amber-300/80 border-t-4 border-t-[#D97706] bg-amber-50/45 p-5 shadow-[0_2px_10px_-3px_rgba(217,119,6,0.08)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/80 pb-3">
          <div className="flex items-center gap-2">
            <AlertTriangle
              className="h-4 w-4 text-[#D97706]"
              aria-hidden="true"
            />
            <h3
              id="edge-cases-heading"
              className="text-sm font-semibold text-[#0F172A]"
            >
              Honest Edge Cases &amp; Current Failure Modes
            </h3>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#0F172A]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#0D9488]" aria-hidden="true" />
            Fail-Safe Engineering Boundaries
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {HONEST_EDGE_CASES.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border-[1.5px] border-amber-200/80 bg-white p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-[#0F172A]">
                  {item.title}
                </h4>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                  {item.category}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-[#475569]">
                {item.description}
              </p>
              <p className="mt-2 rounded-lg border border-[#D8EAE6] bg-[#F4FBF9] px-2.5 py-1.5 text-[11px] text-[#475569]">
                <strong className="font-semibold text-[#0F172A]">
                  Guardrail:
                </strong>{' '}
                {item.mitigation}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export default EvalDashboard;
