import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Mic,
  ShieldAlert,
} from 'lucide-react';
import type { ChecklistParentType } from './types/checklist.types';

type WorkspaceTab = 'visit' | 'trace' | 'evals';

const SUPPORTED_STAGE_TYPES: readonly ChecklistParentType[] = [
  'h360Request',
  'h360Offer',
  'h360Installation',
  'electricalOffer',
];

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('visit');

  return (
    <div className="min-h-dvh flex flex-col bg-slate-50 text-slate-900">
      {/* Top Brand & Readiness Header */}
      <header className="sticky top-0 z-30 bg-reonic-navy text-white shadow-md pt-safe">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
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
      </header>

      {/* Main Responsive Container (Mobile Stack -> Desktop Split-Pane) */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-4 sm:px-6 lg:py-6 mb-safe-nav lg:pb-6">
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
              <div className="rounded-xl border border-amber-200/80 bg-reonic-callout p-4 shadow-xs">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-reonic-cobalt" />
                  <div className="space-y-1">
                    <h2
                      id="checklist-workspace-heading"
                      className="text-sm font-semibold text-reonic-navy"
                    >
                      Mobile-First Consultant &amp; Office Planner Shell Ready
                    </h2>
                    <p className="text-xs leading-relaxed text-slate-700">
                      Upload unsorted site-visit photos and a consultation
                      transcript to populate any Reonic checklist template (
                      {SUPPORTED_STAGE_TYPES.join(', ')}) with grounded visual
                      and spoken evidence.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Reonic Checklist Canvas
                    </h3>
                    <p className="text-xs text-slate-500">
                      Blocks &rarr; Segments &rarr; Conditional Items &amp;
                      ImagePart Slots
                    </p>
                  </div>
                  <span className="rounded-md bg-reonic-slate/10 px-2.5 py-1 text-xs font-medium text-reonic-slate">
                    Awaiting Visit Session
                  </span>
                </div>
                <p className="mt-4 text-xs leading-relaxed text-slate-600">
                  Interactive checklist blocks, 1-tap conflict cards, sorted
                  photo dropzones, and signature human-signoff safeguards mount
                  here.
                </p>
              </div>
            </section>

            {/* Secondary Flags & Evidence Inspector Sidebar (Desktop Split-Pane) */}
            <aside
              aria-labelledby="inspector-sidebar-heading"
              className="space-y-4 lg:col-span-4"
            >
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-amber-600" />
                    <h2
                      id="inspector-sidebar-heading"
                      className="text-sm font-semibold text-slate-900"
                    >
                      Flags &amp; Evidence Inspector
                    </h2>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                    0 Active
                  </span>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-600">
                  Prioritized VDE-AR-N 4100, TRGS 519 asbestos, TA Lärm setback,
                  photo quality warnings, and cross-modal conflicts appear here
                  with cited source evidence.
                </p>
              </div>
            </aside>
          </div>
        )}

        {activeTab === 'trace' && (
          <section
            aria-labelledby="pipeline-trace-heading"
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <h2
              id="pipeline-trace-heading"
              className="text-sm font-semibold text-reonic-navy"
            >
              Multi-Stage Pipeline Trace Inspector
            </h2>
            <p className="mt-2 text-xs text-slate-600">
              Inspect Stage A (Pixel-Only Vision), Stage B (Chronological
              Transcript), Stage C (Cross-Modal Synthesis), model routing
              (Gemini primary / Nebius failover), and latencies per run.
            </p>
          </section>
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
              Evaluate field accuracy, ImagePart slot precision, conflict
              recall, and zero-hallucination guarantees across ground-truth
              site visits.
            </p>
          </section>
        )}
      </main>

      {/* Thumb-Friendly Mobile Bottom Navigation & Field Action Bar (< lg) */}
      <nav
        aria-label="Mobile field actions"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-xs pb-safe lg:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-1 px-2 py-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('visit')}
            aria-current={activeTab === 'visit' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center rounded-lg py-1.5 text-[11px] font-medium ${
              activeTab === 'visit'
                ? 'bg-reonic-navy/10 text-reonic-navy'
                : 'text-slate-600'
            }`}
          >
            <ClipboardCheck className="h-4 w-4" />
            <span className="mt-0.5">Visit</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('visit')}
            className="flex flex-col items-center justify-center rounded-lg py-1.5 text-[11px] font-medium text-slate-600"
          >
            <Camera className="h-4 w-4 text-reonic-cobalt" />
            <span className="mt-0.5">Add Photo</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('visit')}
            className="flex flex-col items-center justify-center rounded-lg bg-reonic-navy py-1.5 text-[11px] font-semibold text-white shadow-xs"
          >
            <Mic className="h-4 w-4 text-reonic-pv" />
            <span className="mt-0.5">Voice</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('trace')}
            aria-current={activeTab === 'trace' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center rounded-lg py-1.5 text-[11px] font-medium ${
              activeTab === 'trace'
                ? 'bg-reonic-navy/10 text-reonic-navy'
                : 'text-slate-600'
            }`}
          >
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <span className="mt-0.5">Trace</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('evals')}
            aria-current={activeTab === 'evals' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center rounded-lg py-1.5 text-[11px] font-medium ${
              activeTab === 'evals'
                ? 'bg-reonic-navy/10 text-reonic-navy'
                : 'text-slate-600'
            }`}
          >
            <BarChart3 className="h-4 w-4" />
            <span className="mt-0.5">Evals</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
