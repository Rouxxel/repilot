# System Architecture

## 1. Directory & File Map
```text
repilot/
├── .github/
│   └── workflows/
│       └── ci.yml                                 # GitHub Actions: backend (ruff + pytest) & frontend (tsc + eslint + vitest + build)
├── .factory/                                      # Spec-driven workflow source of truth (PRD, ARCHITECTURE, TECH_STACK, MCPS, BACKLOG)
├── .agents/plugins/factory-loop/                  # Antigravity session & worktree MCP plugin
├── README.md                                      # Open-source overview, setup/install steps, APIs/frameworks/tools catalog & demo guide
├── documentation/
│   ├── challenge/                                 # Read-only Reonic prompt, PDF, side_challenges.md, images1/ (48 JPEGs), image_jsons/
│   └── docs/                                      # Organized into specialized topic folders for jury evaluation
│       ├── architecture/
│       │   └── ARCHITECTURE_AND_PIPELINE.md       # Deep-dive: multi-stage pipeline, ConditionalAction engine, routing & failure modes
│       ├── api/
│       │   └── APIS_AND_INTEGRATIONS.md           # Complete /api/v1 REST reference & external partner SDK/framework/tool catalog
│       ├── evaluation/
│       │   └── EVALUATION_AND_SECURITY.md         # Synthetic benchmark methodology, ClickHouse schema & Aikido security posture
│       ├── pitch/
│       │   └── DEMO_AND_PITCH.md                  # 5-minute demo walkthrough & slide-by-slide pitch deck structure
│       └── diagrams/
│           ├── system_architecture.mmd            # Mermaid source: end-to-end system & partner integrations
│           ├── system_architecture.png            # Rendered high-DPI PNG flow diagram
│           ├── pipeline_flow.mmd                  # Mermaid source: 4-stage vision, transcript, synthesis & refinement loop
│           ├── pipeline_flow.png                  # Rendered high-DPI PNG flow diagram
│           ├── voice_and_refinement.mmd           # Mermaid source: Gradium voice copilot & human-in-the-loop sequence
│           └── voice_and_refinement.png           # Rendered high-DPI PNG flow diagram
├── backend/                                       # Renamed & de-templated from python_rest_api_template/ (zero template/example remnants)
│   ├── main.py                                    # FastAPI app entry, CORS, SlowAPI limiter, router registration, lifespan
│   ├── requirements.txt                           # UTF-8 pinned runtime + test/lint dependencies
│   ├── pyproject.toml                             # Ruff & Pytest configuration
│   ├── DOCKERFILE                                 # Multi-stage non-root production container
│   ├── docker-compose.yml                         # Backend + Frontend production compose (no Redis)
│   ├── .env.example                               # Safe placeholder env vars (GEMINI, NEBIUS, GRADIUM, TAVILY, CLICKHOUSE, ALLOWED_ORIGINS)
│   ├── data/
│   │   ├── uploads/                               # Gitignored runtime visit uploads (path-confined via secure_file_io)
│   │   ├── store/                                 # Gitignored local JSON session & telemetry mirror
│   │   └── benchmarks/                            # Committed coherent synthetic test-visit manifests + ground-truth JSONs
│   ├── src/
│   │   ├── api_endpoints/
│   │   │   ├── root_endpoint.py                   # GET / health + partner integration readiness status
│   │   │   └── routers/
│   │   │       ├── visits/visit_router.py         # Create visit, upload photos/transcript, run pipeline, get state, patch item
│   │   │       ├── voice/voice_router.py          # POST /visits/{id}/voice-note (Gradium STT + gap check + Gradium TTS audio)
│   │   │       ├── followup/followup_router.py    # POST /visits/{id}/followup-draft & POST /visits/{id}/ingest-message
│   │   │       └── evals/eval_router.py           # GET /evals/summary, POST /evals/run, GET /evals/telemetry (ClickHouse + local)
│   │   ├── core_specs/
│   │   │   ├── configuration/
│   │   │   │   ├── config_file.json               # Central route prefixes, rate limits, upload caps, model names
│   │   │   │   └── config_loader.py               # Loads config_file.json
│   │   │   └── data/
│   │   │       ├── domain_rules.json              # Reonic domain heuristics & fallback regulatory references
│   │   │       └── data_loader.py                 # Loads static reference data & default checklist/demo presets
│   │   ├── models/
│   │   │   ├── checklist_models.py                # Exact Pydantic v2 mirror of checklist.types.ts
│   │   │   ├── visit_models.py                    # VisitSession, EvidenceRef, ItemResult, FlagItem, PhotoAsset, Transcript
│   │   │   └── eval_models.py                     # BenchmarkCase, BenchmarkScorecard, TelemetryRecord
│   │   ├── services/
│   │   │   ├── checklist_engine.py                # Generic tree walker, part index, ConditionalAction show/hide evaluator
│   │   │   ├── pipeline/
│   │   │   │   ├── orchestrator_pipeline.py       # Coordinates Stages 1->4, records stage timings & telemetry
│   │   │   │   ├── vision_stage.py                # Gemini multimodal photo slot matcher, OCR/hazard & photo-quality inspector
│   │   │   │   ├── transcript_stage.py            # Gemini chronological transcript & email/voice claim extractor
│   │   │   │   └── synthesis_stage.py             # Cross-modal conflict judge, item filler, & domain hazard flag generator
│   │   │   ├── integrations/
│   │   │   │   ├── model_router.py                # Two-tier VLM/LLM router: Google Gemini primary + Nebius Token Factory (NVIDIA VLM/LLM) failover
│   │   │   │   ├── gemini_client.py               # Typed wrapper around google-genai SDK (fast & reasoning tiers, structured JSON)
│   │   │   │   ├── nebius_client.py               # OpenAI-compatible client for Nebius Token Factory (https://api.studio.nebius.com/v1)
│   │   │   │   ├── gradium_service.py             # Gradium STT + spoken field correction parser + streaming TTS voice gap briefing
│   │   │   │   └── tavily_service.py              # Tavily regulatory lookup + in-memory cache for high/medium flags
│   │   │   ├── refinement_service.py              # User/voice overrides, conflict resolution, incremental photo/email re-evaluation
│   │   │   ├── followup_service.py                # Generates homeowner missing-info request & ingests homeowner replies
│   │   │   └── eval_service.py                    # Runs synthetic benchmark suite & computes precision/recall/flag metrics
│   │   ├── resources/
│   │   │   ├── store/visit_store.py               # Thread-safe local JSON persistence for VisitSessions & pipeline stage traces
│   │   │   └── analytics/clickhouse_service.py    # ClickHouse Cloud client (clickhouse-connect) + local JSONL mirror
│   │   └── utils/
│   │       ├── secure_file_io.py                  # Existing hardened path-confined atomic file I/O + magic-byte validator
│   │       ├── custom_logger.py                   # Structured logger
│   │       ├── limiter.py                         # Shared SlowAPI limiter
│   │       ├── request_limiter.py                 # Global 429 handler
│   │       └── validators.py                      # Input & upload validators
│   └── tests/
│       ├── conftest.py                            # Deterministic fixtures & mocked partner clients for fast offline CI
│       ├── test_checklist_engine.py               # ConditionalAction & partFilled unit tests
│       ├── test_vision_and_quality.py             # Vision slot sorting & photo-quality checkbox mapping tests
│       ├── test_transcript_and_synthesis.py       # Late self-correction, conflict detection & hazard flag tests
│       ├── test_visits_api.py                     # FastAPI integration tests (upload, run, refine, static demo preset)
│       ├── test_partner_integrations.py           # Gradium, Tavily, ClickHouse & security upload tests
│       └── test_eval_service.py                   # Benchmark scorer & ground-truth evaluation tests
└── frontend/                                      # React 19 + Vite 6 + TypeScript + Tailwind CSS v4 SPA
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts                             # Dev proxy /api -> http://localhost:8000 + Vitest config
    ├── index.html
    └── src/
        ├── main.tsx
        ├── App.tsx                                # Mobile-first shell (375px+ bottom nav -> lg: split-pane): Visit | Pipeline Trace | Evals
        ├── types/
        │   ├── checklist.types.ts                 # Canonical Reonic types (copied verbatim from challenge image_jsons)
        │   └── visit.types.ts                     # Frontend TypeScript mirror of backend visit_models.py & eval_models.py
        ├── api/
        │   └── client.ts                          # Typed fetch client for /api/v1/visits, /voice, /followup, /evals
        ├── utils/
        │   └── conditionalEngine.ts               # Client-side mirror of ConditionalAction show/hide for instant UI preview
        ├── components/
        │   ├── upload/VisitSetupPanel.tsx         # Mobile camera/photo picker, transcript/template selector, 1-click Demo Presets
        │   ├── checklist/ChecklistTreeView.tsx    # Mobile-first collapsible Block -> Segment -> Item renderer
        │   ├── checklist/ItemCard.tsx             # Status pill, confidence badge, touch-friendly edit, 1-tap conflict picker, evidence chips
        │   ├── checklist/ImageSlotDropzone.tsx    # Sorted ImagePart thumbnails, quality warnings, tap/drag to add missing photo
        │   ├── inspector/FlagsAndEvidenceSidebar.tsx # Mobile bottom sheet / desktop sidebar: prioritized flags + Tavily citations
        │   ├── inspector/EvidenceModal.tsx        # Side-by-side zoomed photo viewer + highlighted transcript timeline
        │   ├── inspector/PipelineTracePanel.tsx   # Inspectable Stage A/B/C JSON outputs, model tier/provider (Gemini vs Nebius), & latency
        │   ├── voice/VoiceCopilotWidget.tsx       # Sticky mobile mic -> Gradium STT (voice notes & spoken edits) + Gradium TTS briefing
        │   ├── followup/FollowupDrawer.tsx        # Generated homeowner message + email reply paste box
        │   └── evals/EvalDashboard.tsx            # Synthetic benchmark scorecards + ClickHouse pipeline telemetry charts
        └── __tests__/
            ├── conditionalEngine.test.ts          # Unit tests for show/hide conditional logic
            └── ChecklistTreeView.test.tsx         # Component tests for status badges, conflict resolution & editing
```

## 2. Module Boundaries & Responsibilities
- **`backend/src/models/*` & `frontend/src/types/*` (Contract Layer):** Pure data schemas with zero I/O. `checklist.types.ts` and `checklist_models.py` match Reonic's schema 1:1.
- **`backend/src/services/checklist_engine.py` (Deterministic Rules):** Pure functions evaluating `ConditionalAction` visibility (`Block -> Segment -> Item`) and computing segment completion readiness. Independent of LLMs and HTTP.
- **`backend/src/services/integrations/*` (External Partner & Model Adapters):** The **only** modules allowed to perform external API calls: `model_router.py` routes `fast_vision` and `deep_reasoning` calls to `gemini_client.py` (primary) with automatic failover to `nebius_client.py` (Nebius Token Factory NVIDIA VLM/LLM over OpenAI-compatible HTTPS); `gradium_service.py` handles STT + TTS; `tavily_service.py` handles regulatory search. Every adapter reads keys from environment variables, enforces timeouts, records provider/model/latency metadata for `PipelineTrace`, and supports deterministic dependency injection for offline tests.
- **`backend/src/services/pipeline/*` (Core AI Pipeline):** Orchestrates Stage 1 (Checklist Index) -> Stage 2 (`vision_stage.py`, concurrent per-photo VLM calls) -> Stage 3 (`transcript_stage.py`) -> Stage 4 (`synthesis_stage.py` + `tavily_service.py`), emitting structured `VisitSession` state, `pipelineTrace[]` stage logs, and telemetry events.
- **`backend/src/resources/*` (Persistence & Telemetry):** `visit_store.py` persists `VisitSession` JSON atomically via `secure_file_io.py` (Redis template code is removed). `clickhouse_service.py` writes analytics rows to ClickHouse when `CLICKHOUSE_ENABLED=true` and always appends to a local JSONL mirror so `/api/v1/evals/*` works identically with or without a live ClickHouse server.
- **`backend/src/api_endpoints/routers/*` (HTTP Boundary):** Thin FastAPI routers validating inputs/uploads, enforcing SlowAPI limits from `config_file.json`, and delegating to `services/`.
- **`frontend/src/components/*` (Presentation Layer):** Stateless/controlled React + Tailwind components communicating exclusively through `frontend/src/api/client.ts`.

## 3. Data Models & API Contracts

### Core Filled Checklist State (`VisitSession` — JSON over `/api/v1`)
```typescript
export type ItemStatus = "filled" | "missing" | "conflict" | "needs_human" | "hidden";

export type EvidenceRef =
  | {
      type: "photo";
      photoId: string;
      fileName: string;
      url: string;
      visualSummary: string;
    }
  | {
      type: "transcript";
      segmentIndex: number;
      timeSeconds: number;
      speaker: string;
      quote: string;
    }
  | {
      type: "voice_note" | "email";
      sourceId: string;
      quote: string;
      createdAt: string;
    };

export type QualityReport = {
  noReflections: boolean;
  correctBrightness: boolean;
  noFingersOrObstructions: boolean;
  issues: string[]; // e.g. ["fingers_in_frame", "blurry", "glare"]
};

export type PhotoAsset = {
  photoId: string;
  fileName: string;
  url: string;
  caption: string;
  detectedCategory: string;
  extractedFacts: Record<string, string | number | boolean | null>;
  quality: QualityReport;
  assignedSlots: { itemId: string; partId: string; confidence: number }[];
};

export type ItemResult = {
  itemId: string;
  itemType: "Radio" | "Checkbox" | "Freetext" | "Image" | "Signature";
  status: ItemStatus;
  confidence: number | null;
  // Radio -> selected partId (string | null)
  // Checkbox -> checked partIds (string[])
  // Freetext -> markdown text (string | null)
  // Image -> map of { [partId: string]: string[] } (photoIds assigned to each ImagePart)
  // Signature -> null (always needs_human)
  value: string | string[] | Record<string, string[]> | null;
  displayValue: string;
  conflictOptions?: { label: string; value: unknown; source: "photo" | "transcript"; summary: string }[];
  evidence: EvidenceRef[];
  note?: string;
  userOverridden: boolean;
};

export type DomainPillar =
  | "customer_profile_consumption"
  | "roof_and_scaffolding"
  | "electrical_and_meter_cabinet"
  | "equipment_and_cable_routing"
  | "existing_heating_and_dhw"
  | "outdoor_hp_noise_condensate";

export type FlagItem = {
  flagId: string;
  level: "high" | "medium" | "low";
  category: "hazard" | "conflict" | "missing" | "quality" | "regulatory";
  domainPillar?: DomainPillar;
  title: string;
  description: string;
  relatedItemIds: string[];
  evidence: EvidenceRef[];
  regulatoryCitation?: { title: string; summary: string; url?: string };
  resolved: boolean;
};

export type StageTrace = {
  stage: "checklist_index" | "vision_quality" | "transcript_extraction" | "cross_modal_synthesis" | "regulatory_grounding";
  provider: "gemini" | "nebius" | "deterministic" | "tavily" | "gradium";
  model: string;
  durationMs: number;
  fallbackUsed: boolean;
  summary: Record<string, unknown>;
};
```

### Canonical REST Endpoints (`/api/v1`)
- `GET /` — Health & integration readiness status (`gemini`, `nebius`, `gradium`, `tavily`, `clickhouse`; Redis removed).
- `GET /api/v1/presets` — Lists built-in demo & benchmark presets (using `documentation/challenge/images/` assets) for 1-click live demo loading.
- `POST /api/v1/visits` — Creates a new `VisitSession` (with optional custom `Checklist` JSON; defaults to `checklist.example.en.json`) or initializes from a `presetId`.
- `POST /api/v1/visits/{visit_id}/photos` — Multipart upload of 1..N photos (validated for magic-bytes & size).
- `POST /api/v1/visits/{visit_id}/transcript` — Uploads `MeetingTranscript` JSON or raw text.
- `POST /api/v1/visits/{visit_id}/analyze` — Runs the multi-stage pipeline (`Vision -> Transcript -> Synthesis -> Tavily Grounding -> ClickHouse Telemetry`) and returns updated `VisitSession`.
- `PATCH /api/v1/visits/{visit_id}/items/{item_id}` — Updates an item's `value` (or resolves a conflict), re-evaluates `ConditionalAction` visibility & flags, and returns updated `VisitSession`.
- `POST /api/v1/visits/{visit_id}/voice-note` — Accepts audio upload (`wav`/`webm`) or text fallback -> Gradium STT -> incremental extraction -> Gradium TTS gap-briefing audio (`base64` / URL) + updated `VisitSession`.
- `POST /api/v1/visits/{visit_id}/followup-draft` & `POST /api/v1/visits/{visit_id}/ingest-message` — Generates missing-info outreach message and ingests homeowner email/text replies.
- `GET /api/v1/evals/benchmarks`, `POST /api/v1/evals/run`, `GET /api/v1/evals/telemetry` — Lists synthetic benchmark cases, runs automated evaluation, and returns accuracy scorecards + ClickHouse/local telemetry aggregates.

## 4. Shared / High-Contention Files
The following central registries and contract files must either be finalized in early `SERIAL` foundation issues or edited with explicit disjoint symbol ownership:
- `backend/main.py` — Router registration and CORS/middleware wiring.
- `backend/src/core_specs/configuration/config_file.json` — Endpoint route & rate-limit registry.
- `backend/requirements.txt` & `frontend/package.json` — Dependency manifests and lockfiles.
- `backend/src/models/visit_models.py` & `frontend/src/types/visit.types.ts` — Shared API data contracts.
- `frontend/src/App.tsx` & `frontend/src/api/client.ts` — Top-level UI shell and API client methods.
