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

export function PipelineTracePanel({
  traces,
  analysisStatus,
}: PipelineTracePanelProps) {
  const [expandedStages, setExpandedStages] = useState<Record<string, boolean>>(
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
            <span>Total: {totalLatencyMs} ms</span>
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
            const meta = STAGE_META[trace.stage] ?? {
              label: trace.stage,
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
                        <span className="font-mono text-[11px] text-slate-500">
                          {trace.stage}
                        </span>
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
                      {trace.model}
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
                  <span className="w-20 shrink-0 text-right font-mono text-xs font-semibold text-slate-700">
                    {trace.durationMs} ms
                  </span>
                </div>

                {/* Expandable Summary JSON */}
                <div className="mt-2.5 border-t border-slate-200/70 pt-2">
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
                      {isExpanded ? 'Hide stage JSON' : 'Inspect stage JSON'}
                    </span>
                  </button>

                  {isExpanded && (
                    <pre
                      data-testid={`trace-json-${trace.stage}`}
                      className="mt-2 max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] leading-relaxed text-emerald-200"
                    >
                      {JSON.stringify(trace.summary, null, 2)}
                    </pre>
                  )}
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
