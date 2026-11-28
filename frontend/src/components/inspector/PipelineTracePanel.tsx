import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  Loader2,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import type {
  StageName,
  StageProvider,
  StageTrace,
  VisitSession,
} from '../../types/visit.types';
import {
  formatCamelOrSnakeLabel,
  formatDurationSeconds,
  formatHumanTag,
} from '../../utils/formatters';

export type PipelineTracePanelProps = {
  traces: StageTrace[];
  analysisStatus?: VisitSession['analysisStatus'];
};

const STAGE_META: Record<StageName, { label: string; description: string }> = {
  checklist_index: {
    label: 'Checklist Index',
    description: 'Deterministic schema indexing & conditional tree setup',
  },
  vision_quality: {
    label: 'Vision & Photo Quality',
    description: 'Pixel-only slot sorting, OCR/hazards & photo quality gate',
  },
  transcript_extraction: {
    label: 'Transcript Extraction',
    description: 'Chronological claim parsing & self-correction resolution',
  },
  cross_modal_synthesis: {
    label: 'Cross-Modal Synthesis',
    description: 'Photo vs. speech reconciliation, conflicts & hazard flags',
  },
  regulatory_grounding: {
    label: 'Regulatory Grounding',
    description: 'TRGS 519, VDE-AR-N 4100 & TA Lärm citation lookup',
  },
};

function getProviderBadge(provider: StageProvider, fallbackUsed: boolean): {
  label: string;
  className: string;
} {
  if (fallbackUsed) {
    return {
      label: 'Nebius Failover',
      className: 'bg-amber-100 text-amber-900 border-amber-300',
    };
  }
  switch (provider) {
    case 'gemini':
      return {
        label: 'Gemini',
        className: 'bg-indigo-100 text-indigo-900 border-indigo-200',
      };
    case 'nebius':
      return {
        label: 'Nebius',
        className: 'bg-amber-100 text-amber-900 border-amber-200',
      };
    case 'tavily':
      return {
        label: 'Tavily',
        className: 'bg-emerald-100 text-emerald-900 border-emerald-200',
      };
    case 'gradium':
      return {
        label: 'Gradium',
        className: 'bg-purple-100 text-purple-900 border-purple-200',
      };
    case 'deterministic':
    default:
      return {
        label: 'Deterministic',
        className: 'bg-slate-100 text-slate-800 border-slate-200',
      };
  }
}

function renderStatusBadge(status?: VisitSession['analysisStatus']) {
  if (!status || status === 'idle') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
        Idle
      </span>
    );
  }
  if (status === 'running') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
        Running
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        Failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
      Completed
    </span>
  );
}

type DetailViewMode = 'pretty' | 'raw';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPrimitive(
  value: unknown,
): value is string | number | boolean | null | undefined {
  return (
    value === null ||
    value === undefined ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  );
}

function formatModelDisplay(model: string): string {
  return model.includes('_') ? formatCamelOrSnakeLabel(model) : model;
}

const REGULATORY_TOPIC_LABELS: Record<string, string> = {
  ENWG_14A: 'EnWG §14a',
  VDE_AR_N_4100: 'VDE-AR-N 4100',
  TA_LAERM: 'TA Lärm',
  TRGS_519: 'TRGS 519',
  R290_SAFETY: 'R290 Safety',
  INSTALLATION_CLEARANCE: 'Installation Clearance',
};

function formatPrettyString(raw: string): string {
  const upper = raw.trim().toUpperCase();
  if (REGULATORY_TOPIC_LABELS[upper]) {
    return REGULATORY_TOPIC_LABELS[upper];
  }
  if (/^[a-zA-Z0-9]+(?:_[a-zA-Z0-9]+)+$/.test(raw)) {
    return formatCamelOrSnakeLabel(raw);
  }
  if (/^[a-z]+(?:_[a-z0-9]+)*$/.test(raw)) {
    return formatHumanTag(raw);
  }
  return raw;
}

function renderPrimitiveValue(value: string | number | boolean | null | undefined) {
  if (typeof value === 'boolean') {
    return (
      <span
        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
          value
            ? 'bg-emerald-100 text-emerald-800'
            : 'bg-slate-100 text-slate-700'
        }`}
      >
        {value ? 'Yes' : 'No'}
      </span>
    );
  }
  if (value === null || value === undefined || value === '') {
    return <span className="text-slate-400">—</span>;
  }
  if (typeof value === 'number') {
    return <span className="tabular-nums">{value}</span>;
  }
  return <span className="break-words">{formatPrettyString(value)}</span>;
}

function PrettyStageValue({
  value,
  depth = 0,
}: {
  value: unknown;
  depth?: number;
}) {
  if (isPrimitive(value)) {
    return (
      <div className="text-xs font-medium text-slate-800">
        {renderPrimitiveValue(value)}
      </div>
    );
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return <span className="text-[11px] italic text-slate-400">None</span>;
    }
    const allPrimitives = value.every((entry) => isPrimitive(entry));
    if (allPrimitives) {
      return (
        <div className="flex flex-wrap gap-1.5">
          {value.map((entry, idx) => (
            <span
              key={`chip-${depth}-${idx}`}
              className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-700"
            >
              {typeof entry === 'boolean'
                ? entry
                  ? 'Yes'
                  : 'No'
                : typeof entry === 'string'
                  ? formatPrettyString(entry)
                  : entry === null || entry === undefined
                    ? '—'
                    : String(entry)}
            </span>
          ))}
        </div>
      );
    }

    return (
      <div className="space-y-2 border-l-2 border-slate-200 pl-3">
        {value.map((entry, idx) => (
          <div
            key={`arr-obj-${depth}-${idx}`}
            className="rounded-lg border border-slate-200/80 bg-white p-2.5 shadow-2xs"
          >
            <PrettyStageValue value={entry} depth={depth + 1} />
          </div>
        ))}
      </div>
    );
  }

  if (isRecord(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) {
      return (
        <p className="text-[11px] italic text-slate-500">
          No stage details recorded.
        </p>
      );
    }

    const primitiveEntries = entries.filter(([, entryVal]) =>
      isPrimitive(entryVal),
    );
    const complexEntries = entries.filter(
      ([, entryVal]) => !isPrimitive(entryVal),
    );

    return (
      <div className="space-y-2.5">
        {primitiveEntries.length > 0 && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {primitiveEntries.map(([key, entryVal]) => (
              <div
                key={`prim-${depth}-${key}`}
                className="flex flex-col justify-between gap-1 rounded-lg border border-slate-200/80 bg-white px-2.5 py-2 shadow-2xs"
              >
                <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  {formatCamelOrSnakeLabel(key)}
                </span>
                <div className="text-xs font-semibold text-slate-900 tabular-nums">
                  {renderPrimitiveValue(
                    entryVal as string | number | boolean | null | undefined,
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {complexEntries.length > 0 && (
          <div className="space-y-2">
            {complexEntries.map(([key, entryVal]) => (
              <div
                key={`complex-${depth}-${key}`}
                className="rounded-lg border border-slate-200/80 bg-white/90 p-2.5"
              >
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  {formatCamelOrSnakeLabel(key)}
                </div>
                <PrettyStageValue value={entryVal} depth={depth + 1} />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return <span className="text-xs text-slate-600">{String(value)}</span>;
}

export function PipelineTracePanel({
  traces,
  analysisStatus,
}: PipelineTracePanelProps) {
  const [expandedStages, setExpandedStages] = useState<Record<string, boolean>>(
    {},
  );
  const [viewModes, setViewModes] = useState<Record<string, DetailViewMode>>(
    {},
  );

  const totalLatencyMs = useMemo(
    () => traces.reduce((sum, trace) => sum + trace.durationMs, 0),
    [traces],
  );

  const maxStageLatencyMs = useMemo(
    () => Math.max(1, ...traces.map((trace) => trace.durationMs)),
    [traces],
  );

  const failoverCount = useMemo(
    () => traces.filter((trace) => trace.fallbackUsed).length,
    [traces],
  );

  const toggleStage = (key: string) => {
    setExpandedStages((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const setStageViewMode = (key: string, mode: DetailViewMode) => {
    setViewModes((prev) => ({
      ...prev,
      [key]: mode,
    }));
  };

  return (
    <section
      aria-labelledby="pipeline-trace-panel-heading"
      data-testid="pipeline-trace-panel"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
    >
      {/* Header & Aggregate Metrics */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Activity
              className="h-4 w-4 text-reonic-cobalt"
              aria-hidden="true"
            />
            <h2
              id="pipeline-trace-panel-heading"
              className="text-sm font-semibold text-reonic-navy sm:text-base"
            >
              Multi-Stage Pipeline Trace Inspector
            </h2>
            {renderStatusBadge(analysisStatus)}
          </div>
          <p className="mt-1 text-xs text-slate-600">
            End-to-end backend observability across model routing, latency,
            failover state, and structured stage outputs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            data-testid="total-latency-badge"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-reonic-navy"
          >
            <Clock className="h-3.5 w-3.5 text-reonic-cobalt" aria-hidden="true" />
            <span>Total: {formatDurationSeconds(totalLatencyMs)}</span>
          </div>

          {failoverCount > 0 ? (
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900">
              <Zap className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
              <span>
                {failoverCount} Failover{failoverCount > 1 ? 's' : ''} Active
              </span>
            </div>
          ) : (
            traces.length > 0 && (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                <ShieldCheck
                  className="h-3.5 w-3.5 text-emerald-600"
                  aria-hidden="true"
                />
                <span>Primary Route Healthy</span>
              </div>
            )
          )}
        </div>
      </div>

      {/* Stage List */}
      {traces.length === 0 ? (
        <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-10 text-center">
          <Sparkles
            className="h-7 w-7 text-slate-400"
            aria-hidden="true"
          />
          <p className="mt-2 text-xs font-semibold text-slate-700">
            {analysisStatus === 'running'
              ? 'Pipeline analysis in progress...'
              : 'No pipeline traces recorded yet'}
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-500">
            Run a site-visit analysis or load a demo preset to inspect stage
            timings, Gemini/Nebius routing, and intermediate JSON summaries.
          </p>
        </div>
      ) : (
        <ol
          aria-label="Pipeline execution stages"
          className="mt-4 space-y-3"
        >
          {traces.map((trace, index) => {
            const stageKey = `${trace.stage}-${index}`;
            const isExpanded = Boolean(expandedStages[stageKey]);
            const viewMode: DetailViewMode = viewModes[stageKey] ?? 'pretty';
            const meta = STAGE_META[trace.stage] ?? {
              label: formatCamelOrSnakeLabel(trace.stage),
              description: '',
            };
            const providerBadge = getProviderBadge(
              trace.provider,
              trace.fallbackUsed,
            );
            const widthPercent = Math.max(
              4,
              Math.min(100, Math.round((trace.durationMs / maxStageLatencyMs) * 100)),
            );

            return (
              <li
                key={stageKey}
                data-testid={`trace-stage-${trace.stage}`}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 transition hover:border-slate-300"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-reonic-navy text-[11px] font-semibold text-white">
                      {index + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-xs font-semibold text-slate-900 sm:text-sm">
                          {meta.label}
                        </h3>
                      </div>
                      {meta.description && (
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          {meta.description}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Provider & Model Pills */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${providerBadge.className}`}
                    >
                      {trace.fallbackUsed && (
                        <Zap className="h-3 w-3" aria-hidden="true" />
                      )}
                      {providerBadge.label}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700">
                      <Cpu className="h-3 w-3 text-slate-400" aria-hidden="true" />
                      {formatModelDisplay(trace.model)}
                    </span>
                  </div>
                </div>

                {/* Latency Bar */}
                <div className="mt-3 flex items-center gap-3">
                  <div
                    className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200"
                    aria-hidden="true"
                  >
                    <div
                      className={`h-full rounded-full transition-all ${
                        trace.fallbackUsed
                          ? 'bg-amber-500'
                          : trace.provider === 'gemini'
                            ? 'bg-reonic-cobalt'
                            : trace.provider === 'tavily'
                              ? 'bg-emerald-500'
                              : 'bg-reonic-slate'
                      }`}
                      style={{ width: `${widthPercent}%` }}
                    />
                  </div>
                  <span className="w-28 shrink-0 text-right font-mono text-xs font-semibold text-slate-700 tabular-nums">
                    {formatDurationSeconds(trace.durationMs)}
                  </span>
                </div>

                {/* Expandable Stage Details (Pretty View / Raw JSON) */}
                <div className="mt-2.5 border-t border-slate-200/70 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => toggleStage(stageKey)}
                      aria-expanded={isExpanded}
                      className="inline-flex items-center gap-1 text-xs font-medium text-reonic-cobalt hover:text-reonic-navy"
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {isExpanded ? 'Hide stage details' : 'Show stage details'}
                      </span>
                    </button>

                    {isExpanded && (
                      <div
                        role="group"
                        aria-label={`View mode for ${meta.label}`}
                        className="inline-flex rounded-lg bg-slate-200/70 p-0.5 text-[11px] font-medium"
                      >
                        <button
                          type="button"
                          onClick={() => setStageViewMode(stageKey, 'pretty')}
                          aria-pressed={viewMode === 'pretty'}
                          className={`rounded-md px-2.5 py-0.5 transition ${
                            viewMode === 'pretty'
                              ? 'bg-white text-reonic-navy shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Pretty View
                        </button>
                        <button
                          type="button"
                          onClick={() => setStageViewMode(stageKey, 'raw')}
                          aria-pressed={viewMode === 'raw'}
                          className={`rounded-md px-2.5 py-0.5 transition ${
                            viewMode === 'raw'
                              ? 'bg-white text-reonic-navy shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Raw JSON
                        </button>
                      </div>
                    )}
                  </div>

                  {isExpanded &&
                    (viewMode === 'pretty' ? (
                      <div
                        data-testid={`trace-pretty-${trace.stage}`}
                        className="mt-2.5 rounded-lg border border-slate-200/80 bg-slate-50/80 p-3"
                      >
                        <PrettyStageValue value={trace.summary} />
                      </div>
                    ) : (
                      <pre
                        data-testid={`trace-json-${trace.stage}`}
                        className="mt-2.5 max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] leading-relaxed text-emerald-200"
                      >
                        {JSON.stringify(trace.summary, null, 2)}
                      </pre>
                    ))}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

export default PipelineTracePanel;
