# Repilot — Reonic Site Visit Copilot

**Multimodal AI copilot for residential solar (PV), battery storage, wallbox, and heat pump site visits.**
Built for **Big Berlin Hack 2026** (Reonic Challenge) with a mobile-first field interface, an inspectable multi-stage vision-and-transcript backend, hands-free voice check-ins, live German regulatory grounding, synthetic benchmark evaluation, and security-by-design guardrails.

---

## 1. The Problem & Business Value

Scaling residential solar (PV), battery storage, wallboxes, and heat pumps in Europe is no longer bottlenecked by homeowner demand—it is bottlenecked by **installer planning capacity and costly site-visit errors**.

During a 30–45 minute on-site visit, an energy consultant walks a dark cellar, photographs the meter cabinet (`Zählerschrank`), roof tiles, boiler nameplate (`Typenschild`), and garden setbacks, while holding a free-flowing conversation with the homeowner. Afterward, consultants and back-office planners spend hours manually sorting photos and filling out complex Reonic checklists—and critical defects routinely slip through:

- **Costly Electrical Surprises:** Porcelain Diazed screw-in fuses (`Schraubsicherungen`) and zero free `Zählerfelder` requiring a mandatory **VDE-AR-N 4100** meter cabinet replacement discovered only on installation day.
- **Compliance & Safety Hazards:** Suspected pre-1993 asbestos corrugated fiber-cement (`Welleternit`) roofs where drilling is prohibited under **TRGS 519**, cracked `Biberschwanz` tiles, or heat pump outdoor clearances violating **TA Lärm** (`< 5 m` to neighbor windows).
- **Spoken vs. Visual Contradictions:** Homeowners casually claiming *"modern heating and just a small instantaneous heater under the sink"* when the cellar photo clearly shows an older boiler paired with a 200 L `Warmwasserspeicher` tank.
- **Missing Evidence & Return Trips:** Forgotten `Hausanschlusskasten` (`HAK`) photos, blurry or finger-obstructed close-ups, and missing doorway/ceiling measurements (`< 2.10 m`) that force a second truck roll.

**Repilot** eliminates manual post-visit data entry and catches hazards *before* the consultant leaves the driveway. Given unsorted site-visit photos, a diarized conversation transcript (plus optional on-site voice notes or homeowner follow-up emails), and **any** Reonic checklist JSON conforming to `checklist.types.ts`, Repilot:

1. **Sorts raw photos pixel-first** (ignoring filenames) into exact `ImagePart` slots while running an automated photo-quality gate (glare, brightness, finger obstructions).
2. **Fills `Radio`, `Checkbox`, and `Freetext` fields** with clickable photo and timestamped transcript citations, confidence scores, and deterministic `ConditionalAction` visibility evaluation (`show` / `hide` on `partFilled`).
3. **Never hallucinates missing answers** and never pre-fills `Signature` items (`status: "needs_human"`).
4. **Flags cross-modal conflicts and 6-pillar domain hazards** with live German regulatory citations via **Tavily Search**.
5. **Guides consultants hands-free on site** via **Gradium Voice AI** (STT for spoken measurements/corrections + streaming TTS gap briefings).
6. **Proves reliability quantitatively** via an automated synthetic benchmark suite and **ClickHouse** + local JSONL telemetry dashboard.

---

## 2. System Architecture & Visual Flows

### End-to-End System Architecture

![Repilot System Architecture](documentation/docs/diagrams/system_architecture.png)

```mermaid
flowchart TB
    subgraph Client["Mobile-First WebApp (React 19 / Vite 6 / Tailwind CSS v4)"]
        AppShell["App.tsx (375px+ Mobile Bottom Nav & lg: Split-Pane)"]
        ChecklistUI["ChecklistTreeView & ItemCard (ConditionalAction Preview)"]
        VoiceWidget["VoiceCopilotWidget (Hold-to-Speak & TTS Audio Player)"]
        EvalUI["EvalDashboard & PipelineTracePanel"]
    end

    subgraph API["FastAPI REST API (/api/v1) & Security Guardrails"]
        Guardrails["Security Layer (SlowAPI Rate Limits, Magic-Byte MIME, Path Confinement, CORS)"]
        VisitAPI["Visits Router (/api/v1/visits, /photos, /transcript, /analyze, PATCH /items/{id})"]
        VoiceAPI["Voice Router (/api/v1/visits/{id}/voice-note)"]
        FollowupAPI["Follow-Up Router (/followup-draft & /ingest-message)"]
        EvalAPI["Evals Router (/api/v1/evals/benchmarks, /run, /telemetry)"]
    end

    subgraph Core["Core Pipeline & Domain Services"]
        Pipeline["Orchestrator Pipeline (Stages 1 -> A/B -> C -> D)"]
        ChecklistEngine["Checklist Engine (Tree Walker & ConditionalAction Evaluator)"]
        RefinementSvc["Refinement & Follow-Up Services (Overrides, Conflict Resolution, Email Ingest)"]
        EvalSvc["Benchmark Evaluation Service (Accuracy, Recall & Scorecard Runner)"]
    end

    subgraph Router["Two-Tier AI Model Router (model_router.py)"]
        ModelRouter["Two-Tier Router (Fast VLM Tier & Deep Reasoning Tier)"]
        GeminiPrimary["Google Gemini 2.5 Flash / Pro (Primary Multimodal & Reasoning)"]
        NebiusFailover["Nebius Token Factory NVIDIA VLM / LLM (Automatic Failover)"]
    end

    subgraph Partners["Partner Integrations & Persistence"]
        Gradium["Gradium Voice AI (Semantic VAD STT & Streaming TTS)"]
        Tavily["Tavily Regulatory Search (TRGS 519, VDE-AR-N 4100, TA Laerm, Sec. 14a EnWG)"]
        ClickHouse["ClickHouse Cloud + Local JSONL Telemetry Mirror"]
        VisitStore["VisitStore (Atomic JSON Persistence via secure_file_io)"]
    end

    AppShell --> ChecklistUI
    AppShell --> VoiceWidget
    AppShell --> EvalUI

    ChecklistUI <-->|"HTTPS / JSON"| Guardrails
    VoiceWidget <-->|"Audio / JSON"| Guardrails
    EvalUI <-->|"HTTPS / JSON"| Guardrails

    Guardrails --> VisitAPI
    Guardrails --> VoiceAPI
    Guardrails --> FollowupAPI
    Guardrails --> EvalAPI

    VisitAPI --> Pipeline
    VisitAPI --> RefinementSvc
    VoiceAPI --> RefinementSvc
    VoiceAPI --> Gradium
    FollowupAPI --> RefinementSvc
    EvalAPI --> EvalSvc

    Pipeline --> ChecklistEngine
    RefinementSvc --> ChecklistEngine
    Pipeline --> ModelRouter
    RefinementSvc --> ModelRouter
    EvalSvc --> Pipeline

    ModelRouter -->|"Primary"| GeminiPrimary
    ModelRouter -.->|"Auto-Failover (429 / 5xx)"| NebiusFailover

    Pipeline --> Tavily
    Pipeline --> ClickHouse
    EvalSvc --> ClickHouse
    Pipeline --> VisitStore
    RefinementSvc --> VisitStore
    EvalAPI --> ClickHouse
```

### Multi-Stage Multimodal Pipeline

![Repilot Multi-Stage Pipeline Flow](documentation/docs/diagrams/pipeline_flow.png)

```mermaid
flowchart TD
    subgraph Inputs["Raw Site-Visit Inputs"]
        ChecklistSchema["Reonic Checklist JSON (checklist.types.ts)"]
        RawPhotos["Unsorted Site-Visit Photos (Raw Bytes Only — Filenames Ignored)"]
        RawTranscript["MeetingTranscript JSON, Voice Notes & Follow-Up Emails"]
    end

    Stage1["Stage 1: Checklist Graph Index (Blocks -> Segments -> Items -> Parts & ConditionalAction Map)"]

    subgraph ParallelExtraction["Parallel Multimodal Extraction"]
        StageA["Stage A: Pixel-Only Vision & Photo Quality Gate (Concurrent Fast VLM across 6 German Energy Pillars; ImagePart Slot Matching, OCR/Hazards & Glare/Blur/Finger Checks)"]
        StageB["Stage B: Chronological Transcript, Voice & Email Extractor (Deep Reasoning Tier; Resolves Late Self-Corrections & Consultant Measurements over Early Homeowner Guesses)"]
    end

    StageC["Stage C: Cross-Modal Conflict & Hazard Synthesis (Evidence Grounding, Anti-Hallucination Missing Policy, 6-Pillar Hazard Flags & Signature Guardrail -> needs_human)"]

    subgraph StageD["Stage D: Grounding, Visibility & Telemetry"]
        StageD1["D1: Tavily Regulatory Grounding (TRGS 519, VDE-AR-N 4100, TA Laerm, Sec. 14a EnWG)"]
        StageD2["D2: ConditionalAction Visibility Pass (Deterministic show/hide on partFilled)"]
        StageD3["D3: ClickHouse Cloud + Local JSONL Telemetry & Latency Logging"]
    end

    Output["Output: VisitSession (ItemResult[], FlagItem[], PhotoAsset[], StageTrace[])"]

    ChecklistSchema --> Stage1
    Stage1 -->|"ImagePart Slots & Context"| StageA
    Stage1 -->|"Checklist Schema Context"| StageB
    RawPhotos -->|"Magic-Byte Validated Bytes"| StageA
    RawTranscript -->|"Timestamped Segments"| StageB

    StageA -->|"Visual Facts, Slots & QualityReport"| StageC
    StageB -->|"Chronological Spoken Claims"| StageC

    StageC -->|"High / Medium Flags"| StageD1
    StageD1 -->|"Regulatory Citations"| StageD2
    StageC -->|"Filled / Missing / Conflict Items"| StageD2
    StageD2 -->|"Final Item Visibility & StageTraces"| StageD3
    StageD3 --> Output
```

### Voice Copilot & Interactive Refinement Loop

![Repilot Voice Copilot & Refinement Sequence](documentation/docs/diagrams/voice_and_refinement.png)

---

## 3. Setup & Installation

### Prerequisites

| Tool | Minimum Version | Purpose |
| --- | --- | --- |
| **Python** | `3.12+` | FastAPI backend, multimodal pipeline, pytest & ruff |
| **Node.js** | `22.x` | Vite dev server, React 19 build, Vitest & ESLint |
| **npm** | `10+` | Frontend dependency management |
| **Docker & Docker Compose** | Optional | Containerized non-root backend execution |

### Step 1 — Clone & Install Dependencies

```bash
git clone <repository-url> repilot
cd repilot

# Backend dependencies
python -m pip install -r backend/requirements.txt

# Frontend dependencies
npm --prefix frontend ci
```

### Step 2 — Configure Environment Variables

Copy the example environment templates (never commit real `.env` files):

```bash
# macOS / Linux
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env

# Windows PowerShell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

#### Backend Environment Reference (`backend/.env`)

| Variable | Placeholder / Default | Required | Offline / Unset Fallback Behavior |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | `your_gemini_api_key_here` | Recommended | Automatically fails over to Nebius Token Factory; offline evals use deterministic rule engine |
| `GEMINI_FAST_MODEL` | `gemini-2.5-flash` | No | Fast VLM tier for parallel Stage A photo classification & quality checks |
| `GEMINI_REASONING_MODEL` | `gemini-2.5-pro` | No | Deep reasoning tier for Stage B chronological transcript & Stage C cross-modal synthesis |
| `NEBIUS_API_KEY` | `your_nebius_api_key_here` | Optional | Enables automatic failover on Gemini 429/5xx or unset `GEMINI_API_KEY` |
| `NEBIUS_BASE_URL` | `https://api.studio.nebius.com/v1` | No | OpenAI-compatible Nebius Token Factory endpoint |
| `NEBIUS_VLM_MODEL` | `Qwen/Qwen2.5-VL-72B-Instruct` | No | Secondary VLM for Stage A failover |
| `NEBIUS_LLM_MODEL` | `meta-llama/Llama-3.3-70B-Instruct` | No | Secondary LLM for Stage B/C failover |
| `GRADIUM_API_KEY` | `your_gradium_api_key_here` | Optional | Falls back to `fallback_text` / Gemini/Nebius parsing & text-only gap briefing |
| `GRADIUM_VOICE_ID` | `default` | No | Gradium streaming TTS voice profile |
| `TAVILY_API_KEY` | `your_tavily_api_key_here` | Optional | Falls back to curated German regulatory citations in `domain_rules.json` |
| `CLICKHOUSE_ENABLED` | `false` | Optional | Telemetry always mirrors to `backend/data/store/telemetry.jsonl` for zero-config dashboards |
| `CLICKHOUSE_HOST` | `localhost` | Optional | ClickHouse Cloud hostname when `CLICKHOUSE_ENABLED=true` |
| `CLICKHOUSE_PORT` | `8443` | Optional | HTTPS ClickHouse port (`secure=True` on `8443`) |
| `CLICKHOUSE_USER` | `default` | Optional | ClickHouse username |
| `CLICKHOUSE_PASSWORD` | `your_clickhouse_password_here` | Optional | ClickHouse password |
| `CLICKHOUSE_DATABASE` | `repilot` | Optional | Target ClickHouse database for `visit_runs` & `eval_benchmarks` |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | No | Least-privilege CORS origin allowlist |
| `SERVER_PORT` | `8000` | No | FastAPI / Uvicorn listen port |
| `HOST` | `0.0.0.0` | No | FastAPI bind address |
| `LOG_LEVEL` | `info` | No | Structured logging verbosity |

#### Frontend Environment Reference (`frontend/.env`, Optional)

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_BASE_URL` | *(empty)* | Leave empty locally to use Vite's `/api` -> `http://localhost:8000` proxy. Never place secret API keys in `frontend/.env`. |

### Step 3 — Run Locally

Start the FastAPI backend and the Vite React frontend in two terminals:

```bash
# Terminal 1 — FastAPI Backend (http://localhost:8000, OpenAPI docs at /docs)
uvicorn main:app --app-dir backend --reload --port 8000

# Terminal 2 — Vite React 19 Frontend (http://localhost:5173)
npm --prefix frontend run dev
```

Verify backend health and partner readiness:

```bash
curl http://localhost:8000/
```

#### Optional: Run Backend via Docker Compose

```bash
docker compose -f backend/docker-compose.yml up --build
```

The container runs as a non-root `appuser` inside a multi-stage `python:3.12-slim` image with a built-in `HEALTHCHECK` against `GET /`.

### Step 4 — Verification, Linting, Tests & Benchmarks

All commands match `.factory/TECH_STACK.md` and `.github/workflows/ci.yml`:

```bash
# Backend syntax/import check
python -m compileall -q backend/src backend/main.py

# Backend lint (Ruff)
python -m ruff check backend/src backend/tests backend/main.py

# Backend unit & integration tests (Pytest)
python -m pytest backend/tests -q

# Frontend lint (ESLint)
npm --prefix frontend run lint

# Frontend unit & component tests (Vitest)
npm --prefix frontend run test

# Frontend typecheck & production bundle (tsc -b && vite build)
npm --prefix frontend run build

# Run the synthetic 4-scenario benchmark suite via REST API (while backend is running)
curl -X POST http://localhost:8000/api/v1/evals/run
```

---

## 4. APIs, AI Models, Partner Tools & Frameworks Catalog

### AI Models & Partner Integrations

| Partner / Technology | SDK / Protocol | Role in Repilot |
| --- | --- | --- |
| **Google DeepMind Gemini** | `google-genai` | Primary two-tier multimodal engine: `gemini-2.5-flash` (Fast VLM tier) for concurrent pixel-only photo slot sorting & quality inspection; `gemini-2.5-pro` (Deep Reasoning tier) for chronological transcript resolution & cross-modal conflict synthesis. |
| **Nebius Token Factory** | `openai` / HTTPS (`https://api.studio.nebius.com/v1`) | Automatic secondary failover provider (`Qwen/Qwen2.5-VL-72B-Instruct` VLM + `meta-llama/Llama-3.3-70B-Instruct` LLM) triggered transparently on Gemini 429/5xx errors or when `GEMINI_API_KEY` is unset. |
| **Gradium Voice AI** | `gradium` | Low-latency Speech-to-Text (Semantic VAD + energy-domain terms) for on-site consultant voice notes/overrides and streaming Text-to-Speech for hands-free gap briefings before leaving the site. |
| **Tavily Search** | `tavily-python` | Live regulatory citation grounding for high/medium flags (**TRGS 519** asbestos ban, **VDE-AR-N 4100** meter cabinets, **TA Lärm** acoustic setbacks, **§ 14a EnWG** grid controllability), with in-memory caching and curated offline fallbacks. |
| **ClickHouse Cloud** | `clickhouse-connect` | Analytical telemetry store (`visit_runs` & `eval_benchmarks` `MergeTree` tables) tracking stage latency, provider failover, confidence distributions, and benchmark scorecards—automatically mirrored to `backend/data/store/telemetry.jsonl`. |
| **Aikido Security** | Security-by-Design Posture | Magic-byte file signature checks (`detect_magic_mime`), path-confined atomic file I/O (`secure_file_io.py`), SlowAPI per-route rate limiting, strict `ALLOWED_ORIGINS` CORS, `extra="forbid"` Pydantic v2 schemas, non-root Docker runtime, zero committed secrets, and `0` npm vulnerabilities. |

### Core Frameworks & Tooling

- **Backend:** FastAPI, Uvicorn, Pydantic v2 (`>=2.11`), `python-multipart`, `python-dotenv`, SlowAPI, Pillow, HTTPX, Pytest, `pytest-asyncio`, Ruff.
- **Frontend:** React 19, Vite 6, TypeScript 5.7, Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react`, Vitest, React Testing Library, JSDOM, ESLint.

---

## 5. Specialized Jury & Operations Documentation

Detailed engineering, API, evaluation, deployment, user-testing, and pitch documentation is organized into dedicated folders under `documentation/`:

| Folder & Document | Contents |
| --- | --- |
| [**Local Run Guide**](documentation/run_stack/LOCAL_RUN_GUIDE.md) | Step-by-step instructions to start the FastAPI backend, Vite React frontend, Docker Compose, `.env` configuration, and local troubleshooting. |
| [**Cloud Deployment Guide**](documentation/run_stack/CLOUD_DEPLOYMENT.md) | Deploying the frontend to **Vercel** (and Netlify/Cloudflare Pages) and the backend to **Render**, **Railway**, or **Docker/Fly.io**, including CORS and ClickHouse Cloud wiring. |
| [**End-to-End User Testing**](documentation/run_stack/END_TO_END_USER_TESTING.md) | Complete 10-phase QA & user testing playbook covering presets, custom uploads, conflict resolution, Tavily citations, Gradium voice, follow-up ingestion, evals, security negative tests, and mobile ergonomics. |
| [**Architecture & Pipeline**](documentation/docs/architecture/ARCHITECTURE_AND_PIPELINE.md) | 6-Pillar German energy site-visit domain taxonomy, Reonic `Checklist` & `VisitSession` schemas, deterministic `ConditionalAction` parity, Stage 1 -> A/B -> C -> D internals, and honest failure-mode boundaries. |
| [**APIs & Integrations**](documentation/docs/api/APIS_AND_INTEGRATIONS.md) | Complete `/api/v1/*` REST API specification (methods, multipart fields, schemas, status codes, SlowAPI rate limits) and external partner SDK & offline fallback matrix. |
| [**Evaluation & Security**](documentation/docs/evaluation/EVALUATION_AND_SECURITY.md) | Synthetic benchmark methodology across the 4 Signature Reonic Judging Scenarios, ground-truth scoring formulas, ClickHouse `MergeTree` schemas + local JSONL parity, and Aikido security verification checklist. |
| [**2-Minute Demo Video & Pitch Guide**](documentation/docs/pitch/DEMO_AND_PITCH.md) | Second-by-second **2-minute demo video script** (4 Signature Scenarios + `EvalDashboard`) and 7-slide pitch deck structure. |
| [**Diagrams**](documentation/docs/diagrams/) | Standalone Mermaid sources (`.mmd`) and high-DPI rendered flow diagrams (`.png`) for system architecture, multimodal pipeline, and voice/refinement flows. |

---

## 6. 2-Minute Demo Video Summary

1. **Hook & 1-Click Visit (`0:00–0:15`):** Open Repilot (`VisitSetupPanel`), highlighting generic Reonic `Checklist` JSON support plus unsorted photos and diarized transcripts.
2. **Pixel-Only Sorting, Conflict & VDE-AR-N 4100 (`0:15–0:45`):** Show unsorted hash-named photos sorted into exact `ImagePart` slots, resolve the **Homeowner vs. Photo Conflict** (`Warmwasserspeicher` vs. under-sink heater) in one tap via `EvidenceModal`, and highlight the **VDE-AR-N 4100** porcelain screw-fuse `Zählerschrank` replacement flag.
3. **Asbestos Hazard & Photo Quality Gate (`0:45–1:10`):** Show the **`Welleternit` asbestos** red flag enriched with live **Tavily TRGS 519** regulatory citations alongside automated glare/finger-in-frame quality checks.
4. **Missing Mandatory Photos & Gradium Voice Copilot (`1:10–1:35`):** Confirm missing `HAK`/`Typenschild` slots stay strictly `missing` (and `Signature` stays `needs_human`), then submit a spoken measurement via **Voice Copilot** -> watch Gradium STT update fields live and Gradium TTS read back the on-site photo reminder.
5. **Pipeline Trace & Evals (`1:35–2:00`):** Flash **Pipeline Trace** (`gemini-2.5-flash` / `gemini-2.5-pro` + Nebius failover) and run the 4-scenario benchmark in **Evals & Telemetry** (`EvalDashboard`) showing accuracy, slot F1, conflict/hazard recall, zero-hallucination rate, and ClickHouse telemetry.
