# Architecture & Multi-Stage Pipeline Deep Dive

This document explains the internal architecture of **Repilot — AI Site Visit Copilot** (an independent Big Berlin Hack 2026 prototype deeply aligned with residential energy installer workflows and Reonic's `checklist.types.ts` schema): the 6-Pillar German residential energy domain taxonomy, the canonical `Checklist` and `VisitSession` data contracts, deterministic `ConditionalAction` visibility parity, the 4-stage multimodal extraction and conflict-synthesis pipeline, two-tier Gemini + Nebius failover routing, client-side interoperability & cellar offline-queue resilience, past inspections lifecycle, and explicit system boundaries.

---

## 1. End-to-End System Architecture

![Repilot System Architecture](../diagrams/system_architecture.png)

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
        VisitAPI["Visits Router (/api/v1/visits, /photos, /transcript, /analyze?async_mode=true [202], PATCH /items/{id})"]
        VoiceAPI["Voice Router (/api/v1/visits/{id}/voice-note)"]
        FollowupAPI["Follow-Up Router (/followup-draft & /ingest-message)"]
        EvalAPI["Evals Router (/api/v1/evals/benchmarks, /run, /telemetry)"]
    end

    subgraph Core["Core Pipeline & Domain Services"]
        Pipeline["Orchestrator Pipeline (Async 202 + Live currentStage: 1 -> A/B -> Parallel C -> Parallel D)"]
        ChecklistEngine["Checklist Engine (Tree Walker & ConditionalAction Evaluator)"]
        RefinementSvc["Refinement & Follow-Up Services (Overrides, Conflict Resolution, Email Ingest)"]
        EvalSvc["Benchmark Evaluation Service (Concurrent 4-Scenario Runner, Accuracy, Recall & Scorecard)"]
    end

    subgraph Router["Two-Tier AI Model Router (model_router.py)"]
        ModelRouter["Two-Tier Router (Fast Tier A/B & Capped-Thinking Reasoning Tier C)"]
        GeminiPrimary["Google Gemini 4 Hydrogen / Carbon (Primary Multimodal & Reasoning)"]
        NebiusFailover["Nebius Token Factory NVIDIA VLM / LLM (Automatic Failover)"]
    end

    subgraph Partners["Partner Integrations & Persistence"]
        Gradium["Gradium Voice AI (Semantic VAD STT & Streaming TTS)"]
        Tavily["Tavily Regulatory Search (Concurrent Lookups + Disk Citation Cache)"]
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

### Strict Module Boundaries

- **Contract Layer (`backend/src/models/*`, `frontend/src/types/*`):** Pure Pydantic v2 (`extra="forbid"`) and TypeScript schemas with zero I/O.
- **Deterministic Rules (`backend/src/services/checklist_engine.py`, `frontend/src/utils/conditionalEngine.ts`):** Pure functions evaluating `ConditionalAction` visibility across `Block -> Segment -> Item` scopes without LLM calls.
- **External Partner & Model Adapters (`backend/src/services/integrations/*`):** The sole modules permitted to make outbound network calls (`model_router.py`, `gemini_client.py`, `nebius_client.py`, `gradium_service.py`, `tavily_service.py`). Every adapter enforces timeouts, logs provider/model/latency metadata into `StageTrace`, and supports clean dependency injection for offline CI.
- **Persistence & Analytics (`backend/src/resources/*`):** `visit_store.py` writes `VisitSession` JSON atomically via `secure_file_io.py`; `clickhouse_service.py` mirrors telemetry to both local JSONL (`backend/data/store/telemetry.jsonl`) and ClickHouse Cloud (`visit_runs`, `eval_benchmarks`).

---

## 2. The 6-Pillar German Energy Site-Visit Domain Taxonomy

Every visual observation, transcript claim, and hazard flag in Repilot is tagged with one of six industry-standard German residential energy site-visit domain pillars (`DomainPillar`):

| # | Domain Pillar (`DomainPillar` enum) | Primary Extraction Scope & Red-Flag Hazards |
| --- | --- | --- |
| **1** | **Customer Profile, Consumption & Goals** (`customer_profile_consumption`) | Property type (`Einfamilienhaus`, `Doppelhaushälfte`, `Reihenhaus`, multi-family), ownership & primary residence, build/renovation years, annual electricity (kWh) & gas (kWh) / oil (L) consumption, EV/wallbox/backup (`Notstrom`/`Ersatzstrom`) goals, project timeline, competing offers, and `Denkmalschutz` (heritage listing). |
| **2** | **Roof & Scaffolding — PV Planning** (`roof_and_scaffolding`) | Roof geometry (`Satteldach`, `Walmdach`, `Flachdach`, `Pultdach`), azimuth & pitch, tile type (`Frankfurter Pfanne`, `Biberschwanz`, `Hohlpfanne`, `Flachziegel`, `Schiefer`, metal, bitumen), **suspected pre-1993 asbestos `Welleternit` corrugated fiber-cement (TRGS 519 prohibition)**, cracked or sagging tiles, rafter spacing & `Aufsparrendämmung` (above-rafter insulation requiring extended screws), shading/dormers/solar thermal obstructions, and `Gerüst` scaffolding feasibility. |
| **3** | **Electrical System & Meter Cabinet — VDE-AR-N 4100** (`electrical_and_meter_cabinet`) | Meter cabinet (`Zählerschrank`) location & backing substrate, legacy porcelain Diazed/Neozed screw-in fuses (`Schraubsicherungen`) vs. DIN-rail MCBs, presence of `SLS-Schalter` (selective main breaker) and `Überspannungsschutz` (Type 1+2 SPD), spare `Zählerfelder` meter slots & APZ compartment, **mandatory replacement under VDE-AR-N 4100**, `Hausanschlusskasten` (`HAK`) seal & main fuse rating (`35 A` vs. `63 A`), `§ 14a EnWG` Module 1/2 preference, and `Potentialausgleichsschiene` grounding. |
| **4** | **Equipment Placement & Cable Routing** (`equipment_and_cable_routing`) | Wall substrate and clearance for `Wechselrichter` (inverter) and `Stromspeicher` (battery), ventilation, frost/damp/flood-prone cellar or garage risks, `Kabelwege` cable paths from roof -> inverter -> `Zählerschrank` (including rodent-proof conduit), and wallbox trenching/core-drill routing. |
| **5** | **Existing Heating & Hot Water — Heat Pump Indoor** (`existing_heating_and_dhw`) | Existing gas/oil/wood heat generator & oil-tank disposal, `Typenschild` nameplate OCR (brand, model, kW, build year), `Wärmeverteilung` underfloor heating (`Fußbodenheizung`) vs. radiators (`Heizkörper`) & winter flow temperature (`Vorlauftemperatur > 55 °C` radiator-swap risk), `Warmwasserspeicher` hot water storage tank vs. `Durchlauferhitzer` instantaneous heater + circulation pump, and `Einbringweg` doorway/stair widths & `< 2.10 m` cellar ceiling height. |
| **6** | **Outdoor Heat Pump Placement, Noise & Condensate** (`outdoor_hp_noise_condensate`) | Concrete foundation pad suitability, intake/exhaust airflow clearances, R290 propane `>= 1 m` protection zone from cellar shafts/windows/doors, **`TA Lärm` exact distance to neighbor windows (`< 5 m` high-severity acoustic risk)**, frost-free condensate drainage, and exterior `Kernbohrung` core-drill path avoiding buried utility lines. |

---

## 3. Canonical Data Contracts & `ConditionalAction` Parity

### Reonic `Checklist` Contract (`checklist.types.ts` <-> `checklist_models.py`)

Repilot accepts **any** Reonic checklist JSON conforming to `checklist.types.ts` (defaulting to `checklist.example.en.json`):

```text
Checklist
 └── blocks: Block[] (color, title, conditionalActions)
      └── segments: Segment[] (color, title, conditionalActions)
           └── items: Item[] (id, title, type, description, conditionalActions)
                └── parts: Part[] (id, label, maxAttachments, allowedAttachmentType)
```

Supported `Item` types:
- **Fillable by AI:** `Radio` (`value: partId | null`), `Checkbox` (`value: partId[]`), `Freetext` (`value: string | null`), `Image` (`value: Record<partId, photoId[]>` honoring `maxAttachments` and `allowedAttachmentType`).
- **Context-only:** `Title`, `Description` (fed into extraction prompts as section context, never scored as fillable items).
- **Strict Human-Only Guardrail:** `Signature` (always initialized and maintained as `status: "needs_human"`, `value: null`).
- **Read-Only h360 Types:** `PlannedLayout`, `CircuitPlan`, `Datasheets`, `ComponentList` (preserved safely without mutation if present in a custom checklist).

### Core Runtime Contracts (`visit_models.py` <-> `visit.types.ts`)

| Model | Purpose | Key Fields |
| --- | --- | --- |
| `VisitSession` | Complete persisted & API-serialized site visit state | `visitId`, `name`, `presetId`, `checklist`, `photos[]`, `transcript`, `supplementalNotes[]`, `items: Record<itemId, ItemResult>`, `flags[]`, `pipelineTrace[]`, `analysisStatus` |
| `ItemResult` | Evaluated state & grounding for one checklist item | `itemId`, `itemType`, `status` (`filled` \| `missing` \| `conflict` \| `needs_human` \| `hidden`), `confidence` (`0.0–1.0`), `value`, `displayValue`, `conflictOptions[]`, `evidence[]`, `note`, `userOverridden` |
| `FlagItem` | Prioritized hazard, conflict, missing, quality, or regulatory alert | `flagId`, `level` (`high` \| `medium` \| `low`), `category`, `domainPillar`, `title`, `description`, `relatedItemIds[]`, `evidence[]`, `regulatoryCitation`, `resolved` |
| `EvidenceRef` | Discriminated union (`type`) linking answers/flags to raw sources | `photo` (`photoId`, `url`, `visualSummary`), `transcript` (`segmentIndex`, `timeSeconds`, `speaker`, `quote`), `voice_note` / `email` (`sourceId`, `quote`, `createdAt`) |
| `StageTrace` | Per-stage observability record rendered in `PipelineTracePanel` | `stage`, `provider` (`gemini` \| `nebius` \| `deterministic` \| `tavily` \| `gradium`), `model`, `durationMs`, `fallbackUsed`, `summary` |

### Deterministic `ConditionalAction` Visibility Parity

Reonic checklists attach `conditionalActions` (`action: "show" | "hide"`, `condition: { type: "partFilled", itemId, partId }`) to Blocks, Segments, and Items. Both `backend/src/services/checklist_engine.py` and `frontend/src/utils/conditionalEngine.ts` implement identical evaluation semantics:

1. **Part-Filled Check (`isPartFilled`):**
   - `Radio`: `result.value === partId`
   - `Checkbox`: `partId` in `result.value`
   - `Freetext`: non-empty trimmed string
   - `Image`: `result.value[partId]` has `>= 1` assigned photo ID
   - A hidden source item is never considered filled (preventing cascading ghost visibility).
2. **Scope Cascade:** A Block hidden by a `ConditionalAction` hides all descendant Segments and Items; a hidden Segment hides all descendant Items.
3. **Zero-Hallucination on Hidden Items:** Hidden items are marked `status: "hidden"` and excluded from required-gap counts, voice briefings, and homeowner follow-up drafts. When a consultant changes a parent answer (e.g., toggles *"Meter cabinet replacement needed?"* or uploads a photo), the frontend previews visibility instantly and the backend confirms canonical state via `PATCH /api/v1/visits/{id}/items/{item_id}`.

---

## 4. Multi-Stage Multimodal Pipeline Breakdown

![Repilot Multi-Stage Pipeline Flow](../diagrams/pipeline_flow.png)

```mermaid
flowchart TD
    subgraph Inputs["Raw Site-Visit Inputs"]
        ChecklistSchema["Reonic Checklist JSON (checklist.types.ts)"]
        RawPhotos["Unsorted Site-Visit Photos (Raw Bytes Only — Filenames Ignored)"]
        RawTranscript["MeetingTranscript JSON, Voice Notes & Follow-Up Emails"]
    end

    Stage1["Stage 1: Checklist Graph Index (Blocks -> Segments -> Items -> Parts & ConditionalAction Map)"]

    subgraph ParallelExtraction["Parallel Multimodal Extraction"]
        StageA["Stage A: Pixel-Only Vision & Photo Quality Gate (Concurrent Fast VLM gemini-4-hydrogen across 6 German Energy Pillars; ImagePart Slot Matching, OCR/Hazards & Glare/Blur/Finger Checks)"]
        StageB["Stage B: Chronological Transcript, Voice & Email Extractor (Fast Tier gemini-4-hydrogen via STAGE_B_USE_FAST_MODEL; Resolves Late Self-Corrections & Consultant Measurements)"]
    end

    StageC["Stage C: Parallel Per-Block Cross-Modal Synthesis (gemini-4-carbon, GEMINI_THINKING_BUDGET=1024; Shared Evidence, Anti-Hallucination Missing Policy, Flag Deduplication & Signature Guardrail -> needs_human)"]

    subgraph StageD["Stage D: Grounding, Visibility & Telemetry"]
        StageD1["D1: Concurrent Tavily Regulatory Grounding + Disk Citation Cache (TRGS 519, VDE-AR-N 4100, TA Laerm, Sec. 14a EnWG)"]
        StageD2["D2: ConditionalAction Visibility Pass (Deterministic show/hide on partFilled)"]
        StageD3["D3: ClickHouse Cloud + Local JSONL Telemetry & Latency Logging"]
    end

    Output["Output: VisitSession (ItemResult[], FlagItem[], PhotoAsset[], StageTrace[], Live currentStage)"]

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

### Stage-by-Stage Execution

1. **Stage 1 — Checklist Graph Index (`checklist_engine.py`, Deterministic):**
   - Walks the arbitrary `Checklist` tree, builds an indexed catalog of fillable items, `Radio`/`Checkbox` option UUIDs, `ImagePart` slot descriptors (`maxAttachments`, `allowedAttachmentType`), and `ConditionalAction` dependencies.
   - Records a `checklist_index` `StageTrace`.
2. **Parallel Extraction — Stage A & Stage B (`asyncio.gather`):**
   - **Stage A — Pixel-Only Vision & Photo Quality Gate (`vision_stage.py`, Fast VLM Tier):**
     - Sends **raw validated image bytes only** (never passing filenames to the model) concurrently to `GEMINI_FAST_MODEL` (`gemini-4-hydrogen`) with automatic failover to `NEBIUS_VLM_MODEL` (`nvidia/Nemotron-3.5-Super-VL`).
     - Classifies each photo across Pillars 2–6, assigns confidence-ranked `ImagePart` slots, extracts OCR/technical facts (e.g., Diazed fuses, `Warmwasserspeicher` tank, `Welleternit` corrugation, cracked `Biberschwanz` tiles), and outputs a structured `QualityReport` (`noReflections`, `correctBrightness`, `noFingersOrObstructions`, `issues[]`) used to auto-populate `Photo quality check` checkboxes and emit `quality` flags.
   - **Stage B — Chronological Transcript, Voice & Email Extractor (`transcript_stage.py`, Fast Tier via `STAGE_B_USE_FAST_MODEL=true`):**
     - Parses diarized `MeetingTranscript.segments[]` (`timeSeconds`, `speaker`, `text`) plus `supplementalNotes[]` (`voice_note`, `email`) using `GEMINI_FAST_MODEL` (`gemini-4-hydrogen`, ~2.6× faster than reasoning tier; toggleable back to `gemini-4-carbon` via `STAGE_B_USE_FAST_MODEL=false`) with failover to `NEBIUS_LLM_MODEL` (`openai/gpt-oss-120b`).
     - Enforces **chronological precedence**: later self-corrections (e.g., *"Actually, let me measure the roof pitch — it's 38°, not 30°"*) and explicit consultant measurements supersede earlier homeowner estimates, always preserving exact `segmentIndex` and `timeSeconds` citations.
3. **Stage C — Parallel Per-Block Cross-Modal Conflict & Hazard Synthesis (`synthesis_stage.py`, Deep Reasoning Tier):**
   - Runs concurrently per top-level checklist block via `asyncio.gather` (`STAGE_C_PARALLEL_BLOCKS=true`, `gemini-4-carbon` with `GEMINI_THINKING_BUDGET=1024`, ~3.3× faster) while passing the **full shared Stage A + Stage B evidence** to every block, enforcing per-block item ownership, and deterministically deduplicating merged flags.
   - **Conflict Detection:** When visual evidence directly contradicts a homeowner's spoken claim (e.g., cellar photo shows a `Warmwasserspeicher` tank while the homeowner claimed an under-sink instantaneous heater), marks `status: "conflict"`, populates `conflictOptions[]` (`source: "photo"` vs. `source: "transcript"`), attaches both `EvidenceRef` pointers, and emits a high-priority `conflict` flag.
   - **Preservation of Human Edits:** Any item with `userOverridden: true` is never overwritten on re-analysis.
   - **Anti-Hallucination & Signature Guardrails:** Unobserved items remain `status: "missing"` (`value: null`); `Signature` items always stay `status: "needs_human"`.
4. **Stage D — Concurrent Regulatory Grounding, Visibility & Telemetry (`orchestrator_pipeline.py`):**
   - **D1 (`tavily_service.py`):** Enriches high/medium `hazard` and `regulatory` flags with concise German regulatory citations (TRGS 519, VDE-AR-N 4100, TA Lärm, § 14a EnWG) using deduplicated concurrent `asyncio.gather` Tavily Search lookups backed by an atomic disk-persisted citation cache (`backend/data/store/tavily_cache.json`) and deterministic fallback summaries from `domain_rules.json`.
   - **D2 (`checklist_engine.py`):** Executes the final deterministic `ConditionalAction` visibility pass so newly filled items reveal/hide dependent segments accurately.
   - **D3 (`clickhouse_service.py`):** Emits a `TelemetryRecord` (duration, photo count, filled/missing/conflict counts, average confidence, primary provider, failover flag, flag category counts) to both local JSONL and ClickHouse Cloud.
   - **Live Async Progress (`async_mode=true`):** `POST /api/v1/visits/{visit_id}/analyze?async_mode=true` returns HTTP `202 Accepted` immediately and persists `currentStage` at every stage boundary so clients poll live progress without reverse-proxy timeouts.

---

## 5. Two-Tier Model Routing & Automatic Failover

`backend/src/services/integrations/model_router.py` separates workloads by latency and reasoning depth:

- **Fast VLM Tier (`fast_vision`):** `gemini-4-hydrogen` -> automatic failover to Nebius `nvidia/Nemotron-3.5-Super-VL`.
- **Deep Reasoning Tier (`deep_reasoning`):** `gemini-4-carbon` -> automatic failover to Nebius `openai/gpt-oss-120b`.

When Gemini returns a rate-limit (`429`), timeout, or `5xx` error—or when `GEMINI_API_KEY` is unconfigured—the router transparently retries against Nebius Token Factory over OpenAI-compatible HTTPS and sets `fallbackUsed: true` on the emitted `StageTrace` so the `PipelineTracePanel` and ClickHouse telemetry surface the exact provider used.

---

## 6. Client-Side Interoperability, Resilience & Persistence Lifecycle

### Client-Side Interoperability & Resilience

- **Pre-Proposal Technical Readiness Gate (`frontend/src/utils/checklistExport.ts`):** Deterministically evaluates every visible `ItemResult` and unresolved `FlagItem` via `computeReadinessGate(visit)` into three clear states—`Blocked for Proposal` (any unresolved high-severity flag or `conflict` item), `Needs Evidence` (no blockers, but `missing` or `needs_human` items remain), or `Ready for Quote`—alongside a live readiness percentage and estimated planning minutes saved.
- **Generic Export Checklist JSON (`frontend/src/utils/checklistExport.ts`):** Packages the populated checklist tree, full `ItemResult` evidence map, unresolved flags, and readiness gate summary into a versioned (`schemaVersion: "1.0.0"`), interoperable JSON download triggered via 1-click **Export Checklist JSON** for handoff into any downstream proposal or ERP system.
- **Global Installer Template Zero-Hardcode Support:** Because Stage 1 (`checklist_engine.py`) and the frontend (`conditionalEngine.ts`) operate strictly on arbitrary `checklist.types.ts` graphs, consultants can switch in 1 click between the DACH residential default, **LATAM Solar + Wallbox**, and **Commercial PV + BESS** templates without changing backend prompts or UI code.
- **Cellar Offline-Queue Resilience (`frontend/src/utils/offlineQueue.ts`):** Cellars and mechanical rooms frequently lose cellular connectivity. When `navigator.onLine` is `false` (or a network upload fails), rear-camera photos (`capture="environment"`) and consultant voice notes are buffered locally in the **Cellar Offline-Queue** and automatically flushed to `/api/v1/visits/{id}/photos` and `/api/v1/visits/{id}/voice-note` as soon as connectivity returns.

### Past Inspections Persistence & Cleanup (`VisitStore`)

- **Listing & Reopening (`GET /api/v1/visits`, `GET /api/v1/visits/{visit_id}`):** `VisitStore` persists every `VisitSession` atomically as JSON via `secure_file_io.py`, powering the dedicated **Past Inspections** screen with search, readiness/flag counts, and 1-click session reopen.
- **Safe Deletion (`DELETE /api/v1/visits/{visit_id}`):** Removes the persisted visit JSON record and cleans up any path-confined uploaded photo directory for that visit, returning `200 OK` (`{"deleted": true, "visitId": "..."}`) or `404 Not Found` if the visit does not exist.

---

## 7. Honest Failure Modes & System Boundaries

Production engineering requires naming what the AI **cannot** and **must not** do:

| Boundary / Edge Case | Repilot Behavior & Safeguard |
| --- | --- |
| **Legal Signatures (`Signature` items)** | Strictly never AI-filled. Always remains `status: "needs_human"` with `value: null`. |
| **Unobserved Facts & Missing Photos** | Zero-hallucination policy: never guesses kWh, cable lengths, or missing `HAK`/`Typenschild` photos. Marks `status: "missing"` and triggers either a Gradium voice reminder or a homeowner follow-up draft. |
| **Blurred or Glare-Obstructed `Typenschild` Nameplates** | Stage A flags low readability (`issues: ["blurry"]` or `["glare"]`), unchecks the corresponding `Photo quality check` boxes, emits a `quality` flag, and requests a retake instead of guessing kW/model numbers. |
| **Suspected Asbestos (`Welleternit`)** | Vision models cannot perform laboratory fiber analysis. Repilot flags **suspected** pre-1993 asbestos-cement roofing, attaches the **TRGS 519** drilling ban citation, and explicitly instructs certified laboratory testing / specialist abatement before PV mounting. |
| **Noisy Cellars & Dialect Speech** | Gradium STT uses Semantic VAD and energy-domain vocabulary; if audio is unintelligible or offline, `POST /voice-note` supports `fallback_text` and consultants can apply 1-tap touch edits on `ItemCard`. |
| **Locked or Closed `HAK` / Meter Cabinets** | Vision detects closed cabinet doors and flags a missing interior photo rather than inferring fuse types or free `Zählerfelder`. |
