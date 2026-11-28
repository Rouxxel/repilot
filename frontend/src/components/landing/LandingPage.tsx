import {
  Activity,
  ArrowRight,
  Camera,
  CheckCircle2,
  FileJson2,
  Layers,
  Loader2,
  Mic,
  Play,
  ShieldAlert,
  Smartphone,
  Sparkles,
} from 'lucide-react';

export interface LandingPageProps {
  onLaunchWorkspace: () => void;
  onQuickDemo: () => void;
  onOpenMobilePreview: () => void;
  isLaunchingDemo?: boolean;
  firstPresetName?: string | null;
}

const VALUE_PILLARS = [
  {
    id: 'vision-gate',
    title: 'Pixel-First Photo Sorting & Quality Gate',
    description:
      'Ignores meaningless camera hash filenames, routes roof, meter-cabinet, and heating photos into exact checklist slots, and flags glare, low light, or fingers immediately.',
    badge: 'Stage A · Vision',
    icon: Camera,
    accentClass: 'bg-[#CCFBF1] text-[#0F766E] border-[#0D9488]/25',
  },
  {
    id: 'conflict-hazard',
    title: 'Cross-Modal Conflict & Hazard Detection',
    description:
      'Catches spoken-vs-photo mismatches before quoting and grounds VDE-AR-N 4100, TRGS 519, and TA Lärm risks with live Tavily regulatory citations.',
    badge: 'Stage C & D · Verification',
    icon: ShieldAlert,
    accentClass: 'bg-amber-50 text-[#D97706] border-amber-200',
  },
  {
    id: 'voice-copilot',
    title: 'Hands-Free On-Site Voice Copilot',
    description:
      'Built for dark cellars and rooftop walks: Gradium STT captures spoken measurements while streaming TTS reads out remaining checklist gaps hands-free.',
    badge: 'Gradium · Field Audio',
    icon: Mic,
    accentClass: 'bg-sky-50 text-[#0284C7] border-sky-200',
  },
  {
    id: 'pipeline-evals',
    title: 'Inspectable Pipeline & Synthetic Evals',
    description:
      'Every extracted answer links to source evidence, runs on Gemini 2.5 Flash/Pro with automatic Nebius failover, and logs latency and accuracy to ClickHouse.',
    badge: 'Full Observability',
    icon: Activity,
    accentClass: 'bg-indigo-50 text-[#4F46E5] border-indigo-200',
  },
] as const;

const PIPELINE_STAGES = [
  {
    step: 'Stage 1',
    title: 'Schema Index',
    detail:
      'Parses complex solar, storage, and heat-pump checklist templates including conditional visibility rules.',
    icon: Layers,
  },
  {
    step: 'Stage A/B',
    title: 'Parallel Vision & Transcript',
    detail:
      'Analyzes unsorted site photos for visual facts & quality while extracting timestamped speaker quotes.',
    icon: Camera,
  },
  {
    step: 'Stage C',
    title: 'Conflict & Hazard Synthesis',
    detail:
      'Cross-checks photos against conversation claims to surface conflicts and 1-tap resolution options.',
    icon: ShieldAlert,
  },
  {
    step: 'Stage D',
    title: 'Regulatory Grounding & Export',
    detail:
      'Attaches live regulatory citations, computes the Pre-Proposal Readiness Gate, and exports clean JSON.',
    icon: FileJson2,
  },
] as const;

const TECH_BADGES = [
  { name: 'Gemini 2.5', role: 'Primary Vision & Reasoning' },
  { name: 'Nebius Failover', role: 'Resilient LLM Routing' },
  { name: 'Gradium Voice', role: 'Field STT & Streaming TTS' },
  { name: 'Tavily Search', role: 'Live Regulatory Citations' },
  { name: 'ClickHouse', role: 'Eval & Latency Telemetry' },
  { name: 'Aikido Security', role: 'Automated AppSec Checks' },
] as const;

export default function LandingPage({
  onLaunchWorkspace,
  onQuickDemo,
  onOpenMobilePreview,
  isLaunchingDemo = false,
  firstPresetName = null,
}: LandingPageProps) {
  return (
    <div data-testid="landing-page" className="space-y-8 pb-6">
      {/* Hero Section */}
      <section
        aria-labelledby="landing-hero-heading"
        className="relative overflow-hidden rounded-3xl border-[1.5px] border-[#C8E2DC] bg-white/90 p-6 shadow-[0_12px_36px_-14px_rgba(13,148,136,0.18)] backdrop-blur-md sm:p-10"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-gradient-to-br from-[#CCFBF1]/70 via-[#0284C7]/15 to-transparent blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-20 h-64 w-64 rounded-full bg-gradient-to-tr from-[#0D9488]/15 via-[#CCFBF1]/45 to-transparent blur-2xl"
        />

        <div className="relative grid items-center gap-8 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-7">
            <div className="inline-flex flex-wrap items-center gap-2.5">
              <img
                src="/repilot-logo.png"
                alt="Repilot emblem"
                className="h-11 w-11 rounded-full border border-[#C8E2DC] bg-white p-0.5 object-contain shadow-xs"
              />
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#0D9488]/25 bg-[#CCFBF1]/80 px-3 py-1 text-xs font-semibold text-[#0F766E]">
                <Sparkles className="h-3.5 w-3.5 text-[#0D9488]" aria-hidden="true" />
                Repilot — AI Site Visit Copilot
              </span>
              <span className="rounded-full border border-[#D8EAE6] bg-[#F4FBF9] px-2.5 py-1 text-[11px] font-medium text-[#475569]">
                Independent Hackathon Prototype
              </span>
            </div>

            <div className="space-y-3">
              <h2
                id="landing-hero-heading"
                className="text-3xl font-bold tracking-tight text-[#0F172A] sm:text-4xl lg:text-[2.6rem] lg:leading-[1.12]"
              >
                Zero-Click Site Capture for Solar, Storage &amp; Heat Pump Visits
              </h2>
              <p className="max-w-2xl text-sm leading-relaxed text-[#475569] sm:text-base">
                Turn unsorted cellar-to-roof photos and consultation conversations into
                evidence-backed technical checklists, cross-modal conflict alerts, and
                proposal-ready JSON — before the consultant leaves the driveway.
              </p>
            </div>

            {/* Primary & Secondary CTAs */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                data-testid="landing-launch-copilot-btn"
                onClick={onLaunchWorkspace}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0D9488] px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0D9488] focus:ring-offset-2"
              >
                <span>Launch Copilot</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                data-testid="landing-quick-demo-btn"
                disabled={isLaunchingDemo}
                onClick={onQuickDemo}
                className="inline-flex items-center gap-2 rounded-xl border-[1.5px] border-[#0284C7]/35 bg-sky-50/85 px-4 py-3 text-sm font-semibold text-[#0284C7] shadow-xs transition hover:border-[#0284C7] hover:bg-sky-100/80 disabled:opacity-60"
              >
                {isLaunchingDemo ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {isLaunchingDemo ? 'Running Demo Visit…' : 'Try 1-Click Demo Visit'}
                </span>
              </button>

              <button
                type="button"
                data-testid="landing-mobile-preview-btn"
                onClick={onOpenMobilePreview}
                className="inline-flex items-center gap-1.5 rounded-xl border-[1.5px] border-[#C8E2DC] bg-white px-4 py-3 text-sm font-semibold text-[#0F172A] transition hover:border-[#0D9488] hover:text-[#0F766E]"
              >
                <Smartphone className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
                <span>Mobile Field Preview</span>
              </button>
            </div>

            {firstPresetName && (
              <p className="text-xs text-[#475569]">
                1-Click Demo loads:{' '}
                <span className="font-semibold text-[#0F172A]">{firstPresetName}</span>
              </p>
            )}
          </div>

          {/* Right Summary Card: Field-to-Proposal Snapshot */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border-[1.5px] border-[#C8E2DC] bg-[#F4FBF9]/90 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-[#D8EAE6] pb-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#0F766E]">
                    Pre-Proposal Readiness
                  </p>
                  <p className="text-sm font-bold text-[#0F172A]">
                    Built for Modern Clean-Energy Field Teams
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full border border-[#0D9488]/30 bg-[#CCFBF1] px-2.5 py-0.5 text-[11px] font-semibold text-[#0F766E]">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Evidence-First
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 tabular-nums">
                <div className="rounded-xl border border-[#D8EAE6] bg-white p-3">
                  <p className="text-[11px] font-medium text-[#475569]">
                    Multimodal Pipeline
                  </p>
                  <p className="mt-1 text-xl font-bold text-[#0F172A]">4 Stages</p>
                  <p className="text-[11px] text-[#0F766E]">Parallel Vision + Audio</p>
                </div>
                <div className="rounded-xl border border-[#D8EAE6] bg-white p-3">
                  <p className="text-[11px] font-medium text-[#475569]">
                    Regulatory Checks
                  </p>
                  <p className="mt-1 text-xl font-bold text-[#0F172A]">3 Standards</p>
                  <p className="text-[11px] text-[#D97706]">VDE · TRGS · TA Lärm</p>
                </div>
                <div className="rounded-xl border border-[#D8EAE6] bg-white p-3">
                  <p className="text-[11px] font-medium text-[#475569]">
                    Conflict Resolution
                  </p>
                  <p className="mt-1 text-xl font-bold text-[#0F172A]">1-Tap</p>
                  <p className="text-[11px] text-[#0284C7]">Photo vs. Transcript</p>
                </div>
                <div className="rounded-xl border border-[#D8EAE6] bg-white p-3">
                  <p className="text-[11px] font-medium text-[#475569]">
                    Checklist Handoff
                  </p>
                  <p className="mt-1 text-xl font-bold text-[#0F172A]">JSON</p>
                  <p className="text-[11px] text-[#0F766E]">1-Click Export</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4-Pillar Value Strip */}
      <section aria-labelledby="landing-pillars-heading" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0F766E]">
              Core Capabilities
            </p>
            <h3
              id="landing-pillars-heading"
              className="text-lg font-bold tracking-tight text-[#0F172A]"
            >
              Four Pillars of Automated Technical Site Surveys
            </h3>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {VALUE_PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <article
                key={pillar.id}
                className="flex flex-col justify-between rounded-2xl border-[1.5px] border-[#D8EAE6] bg-white p-5 shadow-[0_2px_10px_-3px_rgba(13,148,136,0.08)] transition hover:border-[#0D9488]/50"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border ${pillar.accentClass}`}
                    >
                      <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                    </span>
                    <span className="rounded-full border border-[#D8EAE6] bg-[#F4FBF9] px-2.5 py-0.5 text-[10px] font-semibold text-[#475569]">
                      {pillar.badge}
                    </span>
                  </div>
                  <h4 className="text-sm font-bold leading-snug text-[#0F172A]">
                    {pillar.title}
                  </h4>
                  <p className="text-xs leading-relaxed text-[#475569]">
                    {pillar.description}
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* How It Works (4-Stage Flow Strip) */}
      <section
        aria-labelledby="landing-workflow-heading"
        className="rounded-3xl border-[1.5px] border-[#D8EAE6] bg-white/90 p-6 shadow-[0_2px_10px_-3px_rgba(13,148,136,0.08)]"
      >
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0284C7]">
              How It Works
            </p>
            <h3
              id="landing-workflow-heading"
              className="text-lg font-bold tracking-tight text-[#0F172A]"
            >
              4-Stage Evidence-Backed Site Analysis Pipeline
            </h3>
          </div>
          <span className="rounded-full border border-[#C8E2DC] bg-[#EBF8F5] px-3 py-1 text-xs font-semibold text-[#0F766E]">
            Deterministic + Multimodal AI
          </span>
        </div>

        <ol className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {PIPELINE_STAGES.map((stage, index) => {
            const Icon = stage.icon;
            return (
              <li
                key={stage.step}
                className="relative flex flex-col gap-2.5 rounded-2xl border-[1.5px] border-[#D8EAE6] bg-[#F4FBF9]/80 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0D9488] px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-white">
                    {index + 1}. {stage.step}
                  </span>
                  <Icon className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
                </div>
                <h4 className="text-sm font-bold text-[#0F172A]">{stage.title}</h4>
                <p className="text-xs leading-relaxed text-[#475569]">
                  {stage.detail}
                </p>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Built-In Technology Badges */}
      <section
        aria-label="Built-in technologies"
        className="rounded-2xl border-[1.5px] border-[#D8EAE6] bg-white/80 px-5 py-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
            Built-In Stack &amp; Integrations
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {TECH_BADGES.map((badge) => (
              <span
                key={badge.name}
                title={badge.role}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#C8E2DC] bg-[#F4FBF9] px-3 py-1 text-xs font-semibold text-[#0F172A]"
              >
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[#0D9488]"
                  aria-hidden="true"
                />
                <span>{badge.name}</span>
              </span>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
