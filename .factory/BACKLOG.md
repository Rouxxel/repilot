# Project Backlog

## Execution Schedule
| Issue | Mode | Depends On | Conflicts With | Execution Notes |
| :--- | :--- | :--- | :--- | :--- |
| `M1-01` | Serial | `None` | `None` | Rename `python_rest_api_template/` -> `backend/`, strip Redis & template branding, UTF-8 deps |
| `M1-02` | Serial | `M1-01` | `None` | Scaffold mobile-first React + Vite + TS + Tailwind `frontend/` & `checklist.types.ts` |
| `M1-03` | Serial | `M1-01, M1-02` | `None` | GitHub Actions CI workflow (`.github/workflows/ci.yml`) for backend & frontend |
| `M1-04` | Serial | `M1-03` | `None` | Lock shared Pydantic/TS contracts (`visit_models.py`, `visit.types.ts`, `visit_store.py`, `client.ts`) |
| `M2-01` | Parallel | `M1-03, M1-04` | `None` | Deterministic Reonic `Checklist` & `ConditionalAction` engine (backend + frontend) |
| `M2-02` | Parallel | `M1-03, M1-04` | `None` | Two-tier VLM/LLM router (`Gemini` primary + `Nebius` NVIDIA failover) & upload magic-byte guard |
| `M2-03` | Parallel | `M1-03, M1-04` | `None` | Partner adapters: `tavily_service.py`, `gradium_service.py`, `clickhouse_service.py` |
| `M2-04` | Parallel | `M1-03, M2-01, M2-02` | `None` | Stage A: Parallel pixel-only vision slot sorter, OCR/hazards & photo quality gate |
| `M2-05` | Parallel | `M1-03, M2-01, M2-02` | `None` | Stage B: Chronological transcript, voice & email claim extractor (resolving self-corrections) |
| `M2-06` | Parallel | `M1-03, M2-03, M2-04, M2-05` | `None` | Stage C: Cross-modal synthesis, hazard flags, `orchestrator_pipeline.py`, refinement & follow-up |
| `M2-07` | Serial | `M1-03, M2-06` | `None` | Wire FastAPI routers (`visits`, `voice`, `followup`) into `backend/main.py` |
| `M3-01` | Parallel | `M1-03, M1-04, M2-01` | `None` | Mobile-first `ChecklistTreeView`, `ItemCard`, 1-tap conflict picker & `ImageSlotDropzone` |
| `M3-02` | Parallel | `M1-03, M1-04` | `None` | `FlagsAndEvidenceSidebar`, zoomed `EvidenceModal` & backend `PipelineTracePanel` |
| `M3-03` | Parallel | `M1-03, M1-04` | `None` | `VisitSetupPanel`, `VoiceCopilotWidget` (Gradium STT/TTS) & `FollowupDrawer` |
| `M3-04` | Parallel | `M1-03, M2-07, M3-01, M3-02, M3-03` | `None` | Assemble mobile-first `App.tsx` workspace (`frontend/` only; disjoint from `M4-01`) |
| `M4-01` | Parallel | `M1-03, M2-07` | `None` | Synthetic benchmark site visits, `eval_service.py` & `/api/v1/evals` router (`backend/` only) |
| `M4-02` | Parallel | `M1-03, M3-04, M4-01` | `None` | `EvalDashboard.tsx` & ClickHouse telemetry visualization (`frontend/` only) |
| `M4-03` | Parallel | `M1-03, M4-01` | `None` | Mermaid `.mmd` & rendered `.png` flow diagrams in `documentation/docs/diagrams/` |
| `M4-04` | Parallel | `M1-03, M3-04, M4-01, M4-03` | `None` | Root `README.md` & specialized jury docs (`architecture/`, `api/`, `evaluation/`, `pitch/`) |

---

## Milestone 1: Foundation, Template De-Branding, CI & Core Contracts
**Goal:** Establish a clean, de-templated `backend/` and mobile-first `frontend/` monorepo with automated GitHub Actions CI and locked Pydantic/TypeScript data contracts.

### [M1-01] Rename `python_rest_api_template/` to `backend/`, Remove Redis, and Scrub Template Branding
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `None`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#1`
- **Target Files:**
  - `python_rest_api_template/` -> `backend/` (move & sanitize)
  - `backend/src/resources/cache/` (delete)
  - `backend/src/api_endpoints/routers/specific_router_group_1/` (delete)
  - `backend/src/api_endpoints/routers/specific_router_group_2/` (delete)
  - `backend/src/models/models_example.py` (delete)
  - `backend/src/resources/example_item_service.py` (delete)
  - `backend/requirements.txt` (modify — convert UTF-16LE to UTF-8, remove `redis`, add Repilot deps)
  - `backend/pyproject.toml` (create)
  - `backend/main.py` (modify)
  - `backend/src/api_endpoints/root_endpoint.py` (modify)
  - `backend/src/core_specs/configuration/config_file.json` (modify)
  - `backend/src/core_specs/data/domain_rules.json` (create, replacing `general_data.json` example data)
  - `backend/src/core_specs/data/data_loader.py` (modify)
  - `backend/.env.example`, `backend/DOCKERFILE`, `backend/docker-compose.yml`, `backend/start.bat`, `backend/start.sh`, `backend/README.md` (modify)
  - `backend/tests/conftest.py` (create)
  - `backend/tests/test_foundation_and_branding.py` (create)
- **Context & Requirements:**
  - Move `python_rest_api_template/` to `backend/` (removing any local `python_rest_api_template/.env` so no secrets exist).
  - Delete all Redis cache modules (`src/resources/cache/*`) and all example routers/models/services (`specific_router_group_*`, `models_example.py`, `example_item_service.py`).
  - Re-encode `backend/requirements.txt` as clean UTF-8 and pin runtime + partner + test/lint packages (`fastapi`, `uvicorn`, `pydantic>=2.11`, `python-multipart`, `python-dotenv`, `slowapi`, `pillow`, `httpx`, `cryptography`, `pyyaml`, `google-genai`, `openai`, `gradium`, `tavily-python`, `clickhouse-connect`, `pytest`, `pytest-asyncio`, `ruff`).
  - Replace every reference to `"REST API Template"`, `"template"`, `"example"`, `"specific_router_group"`, or `"subsection"` across `backend/` with **Repilot — Reonic Site Visit Copilot**.
  - Update `backend/.env.example` with well-documented placeholder variables for all Repilot integrations (`GEMINI_API_KEY`, `GEMINI_FAST_MODEL`, `GEMINI_REASONING_MODEL`, `NEBIUS_API_KEY`, `NEBIUS_BASE_URL`, `NEBIUS_VLM_MODEL`, `NEBIUS_LLM_MODEL`, `GRADIUM_API_KEY`, `GRADIUM_VOICE_ID`, `TAVILY_API_KEY`, `CLICKHOUSE_ENABLED`, `CLICKHOUSE_HOST`, `CLICKHOUSE_PORT`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_DATABASE`, `ALLOWED_ORIGINS`, `SERVER_PORT`, `LOG_LEVEL`) and remove legacy RSA/Postgres/Redis template vars that are unused.
  - Pre-populate `config_file.json` with all `/api/v1` endpoint route & rate-limit entries (`presets`, `visits`, `voice`, `followup`, `evals`) and least-privilege `ALLOWED_ORIGINS` CORS in `main.py` so downstream issues do not contend over `config_file.json`.
  - Update `GET /` in `root_endpoint.py` to return service health plus integration readiness flags (`gemini`, `nebius`, `gradium`, `tavily`, `clickhouse` — no `redis`).
- **Acceptance Criteria:**
  - [ ] `python_rest_api_template/` no longer exists and `backend/` contains zero references to `REST API Template`, `example_router`, `models_example`, `specific_router_group`, or `redis` (enforced by an automated test in `test_foundation_and_branding.py`).
  - [ ] `backend/requirements.txt` is valid UTF-8 (no null bytes) and installs cleanly on Python 3.12, and `backend/.env.example` documents all required/optional Repilot API keys with safe placeholders.
  - [ ] `GET /` returns HTTP 200 with `{"status": "ok", "service": "repilot-api", "integrations": {...}}` and CORS restricts origins to `ALLOWED_ORIGINS`.
  - [ ] `python -m ruff check backend/src backend/tests backend/main.py` and `python -m pytest backend/tests -q` exit 0.
- **Verification Command:** `python -m ruff check backend/src backend/tests backend/main.py && python -m pytest backend/tests/test_foundation_and_branding.py -q`

### [M1-02] Scaffold Mobile-First `frontend/` (React 19 + Vite 6 + TypeScript + Tailwind CSS v4 + Vitest)
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `M1-01`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#2`
- **Target Files:**
  - `frontend/package.json` (create)
  - `frontend/package-lock.json` (create)
  - `frontend/tsconfig.json` (create)
  - `frontend/vite.config.ts` (create)
  - `frontend/eslint.config.js` (create)
  - `frontend/index.html` (create)
  - `frontend/src/main.tsx` (create)
  - `frontend/src/index.css` (create)
  - `frontend/src/App.tsx` (create)
  - `frontend/src/types/checklist.types.ts` (create — exact copy of `documentation/challenge/images/image_jsons/checklist.types.ts`)
  - `frontend/src/test-setup.ts` (create)
  - `frontend/src/__tests__/App.test.tsx` (create)
- **Context & Requirements:**
  - Initialize the React 19 + Vite 6 + TypeScript + Tailwind CSS v4 SPA in `frontend/` with `lucide-react`, `vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`, and `eslint`.
  - Configure mobile-first viewport metadata (`width=device-width, initial-scale=1, viewport-fit=cover`) in `index.html`, `/api` dev proxy to `http://localhost:8000` in `vite.config.ts`, and Reonic brand theme variables in `src/index.css`.
  - Copy `checklist.types.ts` verbatim from `documentation/challenge/images/image_jsons/checklist.types.ts` into `frontend/src/types/checklist.types.ts`.
- **Acceptance Criteria:**
  - [ ] `frontend/src/types/checklist.types.ts` matches `documentation/challenge/images/image_jsons/checklist.types.ts` byte-for-byte.
  - [ ] `npm --prefix frontend run lint`, `npm --prefix frontend run test`, and `npm --prefix frontend run build` all exit 0.
- **Verification Command:** `npm --prefix frontend run lint && npm --prefix frontend run test && npm --prefix frontend run build`

### [M1-03] Add GitHub Actions CI Workflow for Backend & Frontend
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `M1-01, M1-02`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#3`
- **Target Files:**
  - `.github/workflows/ci.yml` (create)
- **Context & Requirements:**
  - Create a fast, parallelized GitHub Actions workflow triggered on `push` to `main` and `pull_request` with two jobs:
    - `backend`: Ubuntu latest, Python 3.12 (`pip` cache), runs `python -m compileall -q backend/src backend/main.py`, `python -m ruff check backend/src backend/tests backend/main.py`, and `python -m pytest backend/tests -q`.
    - `frontend`: Ubuntu latest, Node 22 (`npm` cache on `frontend/package-lock.json`), runs `npm --prefix frontend ci`, `npm --prefix frontend run lint`, `npm --prefix frontend run test`, and `npm --prefix frontend run build`.
- **Acceptance Criteria:**
  - [ ] `.github/workflows/ci.yml` is valid YAML with explicit least-privilege `permissions: contents: read`.
  - [ ] Both `backend` and `frontend` CI jobs run the exact verification commands from `.factory/TECH_STACK.md` and pass on GitHub Actions.
- **Verification Command:** `python -c "import yaml; yaml.safe_load(open('.github/workflows/ci.yml', encoding='utf-8'))" && python -m pytest backend/tests -q && npm --prefix frontend run test`

### [M1-04] Lock Shared Checklist, Visit, Trace & Evaluation Data Contracts + Local Visit Store
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `M1-03`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#4`
- **Target Files:**
  - `backend/src/models/checklist_models.py` (create)
  - `backend/src/models/visit_models.py` (create)
  - `backend/src/models/eval_models.py` (create)
  - `backend/src/resources/store/visit_store.py` (create)
  - `backend/tests/test_contracts_and_store.py` (create)
  - `frontend/src/types/visit.types.ts` (create)
  - `frontend/src/api/client.ts` (create)
- **Context & Requirements:**
  - Define strict Pydantic v2 models in `checklist_models.py` matching `checklist.types.ts` 1:1 (including all 11 discriminated `ChecklistItem` variants, `ConditionalAction`, and enums) and verify `documentation/challenge/images/image_jsons/checklist.example.en.json` parses cleanly.
  - Define `DomainPillar` (`customer_profile_consumption`, `roof_and_scaffolding`, `electrical_and_meter_cabinet`, `equipment_and_cable_routing`, `existing_heating_and_dhw`, `outdoor_hp_noise_condensate`), `VisitSession`, `PhotoAsset`, `QualityReport`, `TranscriptSegment`, `MeetingTranscript`, `EvidenceRef`, `ItemResult`, `FlagItem` (with optional `domainPillar`), and `StageTrace` in `visit_models.py` (and matching TypeScript types in `frontend/src/types/visit.types.ts`) plus `BenchmarkCase`, `BenchmarkScorecard`, and `TelemetryRecord` in `eval_models.py`.
  - Implement atomic path-confined JSON persistence in `visit_store.py` using `secure_file_io.py`, and typed REST client functions for all `/api/v1/*` endpoints in `frontend/src/api/client.ts`.
- **Acceptance Criteria:**
  - [ ] `checklist.example.en.json` and `transcript-1.json`..`transcript-3.json` validate against `checklist_models.py` and `visit_models.py` with zero errors in `test_contracts_and_store.py`.
  - [ ] `visit_store.py` atomically creates, loads, lists, updates, and rejects path-traversal `visit_id` inputs.
  - [ ] `npm --prefix frontend run build` passes with strict TypeScript checking across `visit.types.ts` and `client.ts`.
- **Verification Command:** `python -m pytest backend/tests/test_contracts_and_store.py -q && npm --prefix frontend run build`

---

## Milestone 2: Core Multi-Stage Pipeline, Model Failover & Partner Integrations
**Goal:** Build the deterministic Reonic conditional checklist engine, two-tier Gemini + Nebius VLM/LLM router, partner integrations (Tavily, Gradium, ClickHouse, Aikido upload security), and the 3-stage multimodal extraction & synthesis API.

### [M2-01] Implement Deterministic Checklist Engine & `ConditionalAction` Evaluator (Backend + Frontend)
- **Status:** `DONE`
- **Execution Mode:** `PARALLEL`
- **Depends On:** `M1-03, M1-04`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#5`
- **Target Files:**
  - `backend/src/services/checklist_engine.py` (create)
  - `backend/tests/test_checklist_engine.py` (create)
  - `frontend/src/utils/conditionalEngine.ts` (create)
  - `frontend/src/__tests__/conditionalEngine.test.ts` (create)
- **Context & Requirements:**
  - Implement pure functions in both Python and TypeScript to evaluate `ConditionalAction` (`action: "show" | "hide"`, `condition: { type: "partFilled", filled, itemId, partId }`) across `ChecklistBlock -> ChecklistSegment -> ChecklistItem`, enforcing `checklist.types.ts` rules: parts of a hidden item count as *not filled*, hidden blocks hide all child segments/items, and `Signature` items always initialize to `status: "needs_human"` with `value: null`.
  - Provide helpers to extract fillable items, build an `ImagePart` slot catalog for vision prompting, and calculate per-segment required task completion.
- **Acceptance Criteria:**
  - [ ] Nested `show` and `hide` cascades (block hiding segment hiding item whose `partFilled` triggers downstream conditions) behave identically in `test_checklist_engine.py` and `conditionalEngine.test.ts`.
  - [ ] `Signature`, `Title`, `Description`, and `h360Installation` display-only items are never marked fillable by AI.
- **Verification Command:** `python -m pytest backend/tests/test_checklist_engine.py -q && npm --prefix frontend exec -- vitest run src/__tests__/conditionalEngine.test.ts`

### [M2-02] Build Two-Tier Model Router (`Gemini` Primary + `Nebius Token Factory` Failover) & Upload Security Guard
- **Status:** `DONE`
- **Execution Mode:** `PARALLEL`
- **Depends On:** `M1-03, M1-04`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#6`
- **Target Files:**
  - `backend/src/services/integrations/gemini_client.py` (create)
  - `backend/src/services/integrations/nebius_client.py` (create)
  - `backend/src/services/integrations/model_router.py` (create)
  - `backend/src/utils/validators.py` (modify)
  - `backend/tests/test_model_router_and_security.py` (create)
- **Context & Requirements:**
  - Implement `gemini_client.py` (`google-genai` SDK) supporting `GEMINI_FAST_MODEL` (default `gemini-2.5-flash`) and `GEMINI_REASONING_MODEL` (default `gemini-2.5-pro`) with multimodal image bytes + structured JSON schema output.
  - Implement `nebius_client.py` (`openai` AsyncOpenAI client against `NEBIUS_BASE_URL`, default `https://api.studio.nebius.com/v1`, with `NEBIUS_VLM_MODEL` and `NEBIUS_LLM_MODEL`) supporting base64 image content + JSON schema parsing.
  - Implement `model_router.py` exposing `generate_structured_vision(...)` (`fast_vision` tier) and `generate_structured_reasoning(...)` (`deep_reasoning` tier) that tries Gemini first, automatically fails over to Nebius on HTTP 429 / 5xx / timeout / missing key, and returns `(parsed_model, StageTrace)`.
  - Extend `validators.py` with magic-byte file signature inspection (`JPEG`, `PNG`, `WEBP`, `PDF`, `WAV`, `WEBM`), max upload size enforcement, and filename sanitization.
- **Acceptance Criteria:**
  - [ ] Unit tests verify primary Gemini success, automatic failover to Nebius on simulated rate-limit/error with `fallbackUsed=True` in `StageTrace`, and deterministic error reporting when neither provider is configured.
  - [ ] Spoofed executables/scripts renamed to `.jpg` or `.wav` and oversized payloads are rejected by `validators.py` magic-byte checks.
- **Verification Command:** `python -m pytest backend/tests/test_model_router_and_security.py -q`

### [M2-03] Implement Tavily Regulatory Grounding, Gradium Voice Service & ClickHouse Telemetry Sink
- **Status:** `DONE`
- **Execution Mode:** `PARALLEL`
- **Depends On:** `M1-03, M1-04`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#7`
- **Target Files:**
  - `backend/src/services/integrations/tavily_service.py` (create)
  - `backend/src/services/integrations/gradium_service.py` (create)
  - `backend/src/resources/analytics/clickhouse_service.py` (create)
  - `backend/tests/test_partner_integrations.py` (create)
- **Context & Requirements:**
  - `tavily_service.py`: Queries `tavily-python` (with in-memory TTL cache) to attach concise regulatory citations (`title`, `summary`, `url`) onto `high`/`medium` flags (TRGS 519 asbestos, § 14a EnWG, TA Lärm, VDE-AR-N 4100), falling back cleanly to curated `domain_rules.json` references when `TAVILY_API_KEY` is unset.
  - `gradium_service.py`: Integrates the `gradium` SDK (`GRADIUM_API_KEY`, `GRADIUM_VOICE_ID`) for (a) STT transcription of uploaded voice notes with energy-domain keyword hints, and (b) `tts_stream` synthesis of concise hands-free gap/confirmation audio briefings (returning WAV/MP3 bytes + text transcript, with deterministic text-only fallback when `GRADIUM_API_KEY` is unset).
  - `clickhouse_service.py`: Appends every `TelemetryRecord` and `BenchmarkScorecard` to `backend/data/store/telemetry.jsonl`, and when `CLICKHOUSE_ENABLED=true`, connects via `clickhouse-connect`, ensures `visit_runs` & `eval_benchmarks` tables exist, and inserts/queries analytics metrics without ever crashing the request pipeline if ClickHouse is unreachable.
- **Acceptance Criteria:**
  - [ ] Mocked unit tests cover live SDK paths and unconfigured/offline fallback paths for Tavily, Gradium STT/TTS, and ClickHouse.
  - [ ] `clickhouse_service.py` persists and aggregates run latencies, confidence distributions, flag counts, and benchmark scores identically from local JSONL when `CLICKHOUSE_ENABLED=false`.
- **Verification Command:** `python -m pytest backend/tests/test_partner_integrations.py -q`

### [M2-04] Implement Stage A: Parallel Pixel-Only Vision & Photo Quality Inspector
- **Status:** `DONE`
- **Execution Mode:** `PARALLEL`
- **Depends On:** `M1-03, M2-01, M2-02`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#8`
- **Target Files:**
  - `backend/src/services/pipeline/vision_stage.py` (create)
  - `backend/tests/test_vision_and_quality.py` (create)
- **Context & Requirements:**
  - Implement bounded-concurrency (`asyncio.Semaphore`) per-photo inspection via `model_router.generate_structured_vision` sending raw image bytes + MIME type and the active checklist's `ImagePart` slot catalog—explicitly stripping/ignoring original filenames during model prompting so hash-named files like `Gemini_Generated_Image_*.jpeg` and user uploads are treated purely visually.
  - Extract per-photo `assignedSlots` (`itemId`, `partId`, `confidence`), `domainPillar`, structured observations across the industry visual pillars:
    - *Roof & Scaffolding:* roof shape (`Satteldach`/`Walmdach`/`Flachdach`/`Pultdach`), tile type (`Frankfurter Pfanne`/`Biberschwanz`/`Hohlpfanne`/`Flachziegel`/`Schiefer`/metal/bitumen), **corrugated fiber-cement `Welleternit` / old artificial slate asbestos suspicion**, cracked/sagging tiles, `Aufsparrendämmung` above-rafter insulation, obstructions (`Dachfenster`, `Gauben`, chimneys, satellite/trees), and `Gerüst` ground/access obstacles.
    - *Electrical & `Zählerschrank` (VDE-AR-N 4100):* wooden/Bakelite vs. steel cabinet, Diazed/Neozed porcelain screw-in fuses (`Schraubsicherungen`) vs. DIN-rail MCBs, `SLS-Schalter` & `Überspannungsschutz` (SPD) presence, spare `Zählerfelder` & DIN rows, meter serial & `1.8.0`/`2.8.0` readings, `Hausanschlusskasten` (`HAK`) seal/amperage (`35A` vs `63A`), and `Potentialausgleichsschiene` grounding.
    - *Equipment/Cables, Indoor Heating & Outdoor HP:* inverter/battery wall substrate & damp/frost risks, `Typenschild` boiler brand/model/kW/year, oil tank presence, `Fußbodenheizung` manifold vs. `Heizkörper` radiators & flow-temp gauges (`> 55°C`), `Warmwasserspeicher` tank vs. `Durchlauferhitzer`, `Einbringweg` tight doors/stairs, outdoor HP pad/airflow, R290 shaft clearance, `TA Lärm` neighbor window proximity, condensate drain, and `Kernbohrung` wall penetration spot.
  - Also extract `QualityReport` (`noReflections`, `correctBrightness`, `noFingersOrObstructions`, `issues`) and deterministically aggregate photo quality across the visit to evaluate any `Photo quality check` `CheckboxItem` parts and emit quality warning metadata.
- **Acceptance Criteria:**
  - [ ] Tests verify filenames are never passed as semantic hints to the VLM prompt, `ImagePart` `maxAttachments` limits are respected by confidence ranking, and finger-in-frame / glare / dark photos leave the corresponding `Photo quality check` checkbox parts unchecked while emitting quality evidence.
  - [ ] Concurrent batch inspection records a complete `StageTrace` (`stage="vision_quality"`).
- **Verification Command:** `python -m pytest backend/tests/test_vision_and_quality.py -q`

### [M2-05] Implement Stage B: Chronological Transcript, Voice & Email Claim Extractor
- **Status:** `DONE`
- **Execution Mode:** `PARALLEL`
- **Depends On:** `M1-03, M2-01, M2-02`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#9`
- **Target Files:**
  - `backend/src/services/pipeline/transcript_stage.py` (create)
  - `backend/tests/test_transcript_stage.py` (create)
- **Context & Requirements:**
  - Implement structured claim extraction over `MeetingTranscript` (`segments[]` with `timeSeconds`, `speaker`, `text`) plus optional transcribed voice notes and homeowner follow-up emails using `model_router.generate_structured_reasoning`, organized across the **6 Industry Site-Visit Pillars** (1. Customer profile, `Einfamilienhaus`/`Doppelhaushälfte`/`Reihenhaus` ownership, build/renovation history, annual electricity kWh & gas kWh / oil L, EV/wallbox/`Notstrom` backup, timeline, aesthetics, `Denkmalschutz`; 2. Roof pitch/insulation `Aufsparrendämmung` & scaffolding; 3. Electrical/`Zählerschrank`/§ 14a EnWG/active meters; 4. Inverter/battery/wallbox placement & `Kabelwege`/rodent conduit; 5. Existing heating, oil disposal, `Fußbodenheizung` vs `Heizkörper` `Vorlauftemperatur > 55°C`, `Warmwasserspeicher` vs `Durchlauferhitzer`, `Einbringweg` stairs/doors/ceiling height; 6. Outdoor HP placement, R290 shaft setback, `TA Lärm` neighbor distance, condensate & `Kernbohrung`).
  - Prompt and schema must track **chronological revisions** within the conversation: later verified measurements, drone inspections, or invoice readings (e.g., `35°` roofer invoice overriding earlier `40°` guess; tape-measured `3.60 m` overriding `6 m`; post-quote timeline `"In 4-6 months"` overriding initial `"As soon as possible"`; second active meter or balcony solar remembered mid-visit) supersede earlier rough statements while preserving segment indices, timestamps, speakers, and verbatim quotes as `EvidenceRef`s.
  - Support parsing spoken consultant field-correction commands (e.g., *"Set boiler doorway dimensions to 71 by 198 cm and meter cabinet replacement to Yes"*) into targeted item updates.
- **Acceptance Criteria:**
  - [ ] Unit tests using real excerpts from `transcript-1.json`, `transcript-2.json`, and `transcript-3.json` verify chronological self-correction resolution, exact `segmentIndex`/`timeSeconds`/`quote` grounding, and spoken field-override extraction.
  - [ ] Emits a `StageTrace` (`stage="transcript_extraction"`).
- **Verification Command:** `python -m pytest backend/tests/test_transcript_stage.py -q`

### [M2-06] Implement Stage C: Cross-Modal Synthesis, Conflict/Hazard Engine, Refinement & Follow-Up Services
- **Status:** `DONE`
- **Execution Mode:** `PARALLEL`
- **Depends On:** `M1-03, M2-03, M2-04, M2-05`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#10`
- **Target Files:**
  - `backend/src/services/pipeline/synthesis_stage.py` (create)
  - `backend/src/services/pipeline/orchestrator_pipeline.py` (create)
  - `backend/src/services/refinement_service.py` (create)
  - `backend/src/services/followup_service.py` (create)
  - `backend/tests/test_synthesis_and_pipeline.py` (create)
- **Context & Requirements:**
  - `synthesis_stage.py`: Reconciles Stage A visual findings + Stage B conversational claims against every visible fillable checklist item across all **6 Industry Pillars**. Assigns `status` (`filled` | `missing` | `conflict` | `needs_human`), `confidence`, `evidence[]`, `conflictOptions[]` (e.g., homeowner claims modern heating + small under-sink `Durchlauferhitzer` vs. boiler-room photo showing older oil/gas boiler + `Warmwasserspeicher` tank), and never hallucinates values when evidence is absent (`status="missing"`). Generates prioritized `FlagItem`s tagged with `domainPillar` covering:
    - *Asbestos (`Welleternit`):* corrugated grey fiber-cement / artificial slate roof -> **TRGS 519** drilling ban citation via Tavily.
    - *Meter Cabinet (`Zählerschrank` — VDE-AR-N 4100):* porcelain Diazed/Neozed screw-in fuses (`Schraubsicherungen`), wooden backing, missing `SLS-Schalter`/`Überspannungsschutz`, zero free `Zählerfelder` -> mandatory cabinet replacement flag.
    - *Missing Mandatory Photos:* e.g. `Zählerschrank` photographed without `Hausanschlusskasten` (`HAK`) or boiler photographed without `Typenschild` nameplate -> `missing` flag queued for Gradium voice prompt.
    - *Roof, Equipment & HP Feasibility:* cracked tiles, `Aufsparrendämmung` long-screw note, damp/unheated battery placement, `Vorlauftemperatur > 55°C` radiator check, oil tank disposal, `< 2.10 m` cellar ceiling / tight `Einbringweg`, R290 `< 1 m` shaft proximity, and `TA Lärm` `< 5 m` neighbor window setback.
  - `orchestrator_pipeline.py`: Runs Stages 1 -> A & B (concurrently) -> C -> Tavily regulatory enrichment -> `ConditionalAction` pass -> ClickHouse/local telemetry logging, saving `pipelineTrace[]` on the `VisitSession`.
  - `refinement_service.py` & `followup_service.py`: Handle user field edits, 1-tap conflict resolution, incremental new photo / voice-note / homeowner-email re-evaluation (preserving `userOverridden=True` items unless explicitly changed), and plain-English homeowner follow-up message generation for missing required items/photos.
- **Acceptance Criteria:**
  - [ ] Tests verify: (1) missing evidence yields `status="missing"` with `value=None`/`[]` (never invented), (2) photo-vs-transcript contradiction yields `status="conflict"` with both evidence refs and `conflictOptions`, (3) `Signature` items remain `needs_human`, (4) resolving a conflict or overriding an item updates `ConditionalAction` visibility and marks matching flags `resolved=True`, and (5) `followup_service.py` lists all missing required items/photos accurately.
- **Verification Command:** `python -m pytest backend/tests/test_synthesis_and_pipeline.py -q`

### [M2-07] Wire Visit, Demo Presets, Voice Copilot & Follow-Up FastAPI Routers
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `M1-03, M2-06`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#11`
- **Target Files:**
  - `backend/src/api_endpoints/routers/visits/visit_router.py` (create)
  - `backend/src/api_endpoints/routers/voice/voice_router.py` (create)
  - `backend/src/api_endpoints/routers/followup/followup_router.py` (create)
  - `backend/main.py` (modify)
  - `backend/tests/test_visits_api.py` (create)
- **Context & Requirements:**
  - Implement `/api/v1/presets`, `/api/v1/visits` (create blank, custom checklist, or preset visit; serve uploaded/preset photo thumbnails safely via `secure_file_io`), `/api/v1/visits/{visit_id}/photos`, `/api/v1/visits/{visit_id}/transcript`, `/api/v1/visits/{visit_id}/analyze`, `/api/v1/visits/{visit_id}/items/{item_id}` (`PATCH`), `/api/v1/visits/{visit_id}/voice-note`, `/api/v1/visits/{visit_id}/followup-draft`, and `/api/v1/visits/{visit_id}/ingest-message`.
  - Include 3 built-in 1-click Demo Presets referencing curated JPEGs from `documentation/challenge/images/images1/` and transcripts `transcript-1.json`..`transcript-3.json` with `checklist.example.en.json`.
  - Register all routers and SlowAPI rate limits in `backend/main.py`.
- **Acceptance Criteria:**
  - [ ] End-to-end FastAPI `TestClient` tests in `test_visits_api.py` verify preset loading, multipart photo + transcript upload, `POST /analyze`, `PATCH /items/{id}` refinement, `POST /voice-note` (audio/text -> item update + TTS response), and `POST /followup-draft` + `/ingest-message`.
  - [ ] Invalid file uploads return HTTP 400/422 and unknown `visit_id`s return HTTP 404.
- **Verification Command:** `python -m ruff check backend/src backend/tests backend/main.py && python -m pytest backend/tests/test_visits_api.py -q`

---

## Milestone 3: Mobile-First Consultant & Planner WebApp + Pipeline Trace UI
**Goal:** Deliver a responsive mobile-first React + Vite + Tailwind web application supporting on-site photo/voice capture, Reonic checklist review, 1-tap conflict resolution, evidence inspection, and backend Pipeline Trace visibility.

### [M3-01] Build Mobile-First Checklist Tree, Item Cards, 1-Tap Conflict Picker & Image Slot Dropzones
- **Status:** `DONE`
- **Execution Mode:** `PARALLEL`
- **Depends On:** `M1-03, M1-04, M2-01`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#12`
- **Target Files:**
  - `frontend/src/components/checklist/ChecklistTreeView.tsx` (create)
  - `frontend/src/components/checklist/ItemCard.tsx` (create)
  - `frontend/src/components/checklist/ImageSlotDropzone.tsx` (create)
  - `frontend/src/__tests__/ChecklistTreeView.test.tsx` (create)
- **Context & Requirements:**
  - Render any Reonic `Checklist` using its authentic `backgroundColor`/`textColor` block and segment headers, collapsible mobile accordions, segment completion counters, status filter pills (`All`, `Conflicts`, `Missing`, `Filled`), and live client-side `conditionalEngine.ts` visibility.
  - Render all item types: touch-friendly `Radio` (buttons or dropdown per `isDropdown`), `Checkbox` (per-part toggles), `Freetext` (inline editable single-line/multi-line), `Image` (`ImageSlotDropzone` per `ImagePart` showing sorted photo thumbnails, quality warning badges, and tap/camera/drag upload), `Signature` (clearly marked *"Human signature required — never AI-filled"*), and `Title`/`Description` context headers.
  - On `conflict` items, render a prominent 1-tap comparison card (*Use Photo Evidence* vs. *Use Spoken Statement* vs. custom edit) and clickable evidence chips (`Photo` / `Transcript @ mm:ss`).
- **Acceptance Criteria:**
  - [ ] Component tests verify rendering of `checklist.example.en.json`, status filtering, 1-tap conflict resolution callback, inline editing, `Signature` read-only protection, and dynamic hiding/showing of conditional items.
- **Verification Command:** `npm --prefix frontend exec -- vitest run src/__tests__/ChecklistTreeView.test.tsx && npm --prefix frontend run build`

### [M3-02] Build Flags Sheet/Sidebar, Zoomed Evidence Modal & Backend Pipeline Trace Inspector
- **Status:** `DONE`
- **Execution Mode:** `PARALLEL`
- **Depends On:** `M1-03, M1-04`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#13`
- **Target Files:**
  - `frontend/src/components/inspector/FlagsAndEvidenceSidebar.tsx` (create)
  - `frontend/src/components/inspector/EvidenceModal.tsx` (create)
  - `frontend/src/components/inspector/PipelineTracePanel.tsx` (create)
  - `frontend/src/__tests__/InspectorPanels.test.tsx` (create)
- **Context & Requirements:**
  - `FlagsAndEvidenceSidebar.tsx`: Renders prioritized `high`/`medium`/`low` flags (`hazard`, `conflict`, `missing`, `quality`, `regulatory`) with Tavily regulatory citation cards + source links, jump-to-item navigation, and an Unsorted/All Photos tray; adapts as a slide-up bottom sheet on mobile (`< lg`) and sticky side panel on desktop (`lg:`).
  - `EvidenceModal.tsx`: Opens full-resolution photo preview (with detected visual facts & quality check details) alongside the scrollable `MeetingTranscript` timeline with the cited segment highlighted at `mm:ss`.
  - `PipelineTracePanel.tsx`: Jury-oriented backend observability view displaying each `StageTrace` step (`checklist_index` -> `vision_quality` -> `transcript_extraction` -> `cross_modal_synthesis` -> `regulatory_grounding`), active provider/model badge (`Gemini` vs `Nebius` failover), millisecond latency bar, and expandable structured intermediate JSON.
- **Acceptance Criteria:**
  - [ ] Component tests verify flag severity ordering, Tavily citation rendering, jump-to-item callbacks, transcript segment highlighting in `EvidenceModal`, and provider/failover + stage JSON rendering in `PipelineTracePanel`.
- **Verification Command:** `npm --prefix frontend exec -- vitest run src/__tests__/InspectorPanels.test.tsx && npm --prefix frontend run build`

### [M3-03] Build Visit Upload/Preset Setup, Gradium Voice Copilot Widget & Homeowner Follow-Up Drawer
- **Status:** `DONE`
- **Execution Mode:** `PARALLEL`
- **Depends On:** `M1-03, M1-04`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#14`
- **Target Files:**
  - `frontend/src/components/upload/VisitSetupPanel.tsx` (create)
  - `frontend/src/components/voice/VoiceCopilotWidget.tsx` (create)
  - `frontend/src/components/followup/FollowupDrawer.tsx` (create)
  - `frontend/src/__tests__/VoiceAndSetup.test.tsx` (create)
- **Context & Requirements:**
  - `VisitSetupPanel.tsx`: Mobile camera/multi-photo picker (`accept="image/*" capture="environment"` optional), transcript JSON/text uploader, optional custom `Checklist` JSON uploader, and 1-click **Demo Visit Presets** cards with an animated multi-stage progress indicator while `/analyze` runs.
  - `VoiceCopilotWidget.tsx`: Browser `MediaRecorder` push-to-talk mic button + audio file upload + quick text-command fallback -> posts to `/voice-note`, displays Gradium STT transcript + updated checklist items, and auto-plays/controls the Gradium streaming TTS audio gap briefing.
  - `FollowupDrawer.tsx`: Generates the plain-language homeowner request for missing photos/answers (1-click copy) and provides an "Ingest Homeowner Reply / Email" box that calls `/ingest-message` to dynamically fill remaining gaps.
- **Acceptance Criteria:**
  - [ ] Component tests verify preset selection, photo/transcript staging, voice-note submission & TTS briefing display, and follow-up draft generation + email reply ingestion callbacks.
- **Verification Command:** `npm --prefix frontend exec -- vitest run src/__tests__/VoiceAndSetup.test.tsx && npm --prefix frontend run build`

### [M3-04] Assemble Responsive Mobile-First App Shell (`App.tsx`) & End-to-End Interactive Flows
- **Status:** `DONE`
- **Execution Mode:** `PARALLEL`
- **Depends On:** `M1-03, M2-07, M3-01, M3-02, M3-03`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#15`
- **Target Files:**
  - `frontend/src/App.tsx` (modify)
  - `frontend/src/index.css` (modify)
  - `frontend/src/__tests__/AppWorkspace.test.tsx` (create)
- **Context & Requirements:**
  - Connect `VisitSetupPanel`, `ChecklistTreeView`, `FlagsAndEvidenceSidebar`, `EvidenceModal`, `PipelineTracePanel`, `VoiceCopilotWidget`, and `FollowupDrawer` inside `App.tsx` against `frontend/src/api/client.ts`.
  - Implement a thumb-friendly mobile bottom action bar (`375px` viewport: Add Photo, Voice Copilot, Flags Sheet with count badge, Follow-Up, Pipeline Trace) that transitions cleanly at `lg:` into a side-by-side Planner & Inspector layout, plus health/integration status pills in the top header.
- **Acceptance Criteria:**
  - [ ] Integration tests in `AppWorkspace.test.tsx` (with mocked `/api/v1` responses) verify full user journey: load preset/upload -> run analysis -> inspect photo/transcript evidence -> resolve conflict / edit field / upload missing photo -> open Pipeline Trace.
  - [ ] `npm --prefix frontend run lint`, `npm --prefix frontend run test`, and `npm --prefix frontend run build` pass with zero warnings/errors.
- **Verification Command:** `npm --prefix frontend run lint && npm --prefix frontend run test && npm --prefix frontend run build`

---

## Milestone 4: Synthetic Evaluation Suite, ClickHouse Dashboard & Jury Documentation
**Goal:** Prove pipeline accuracy on coherent synthetic site-visit benchmarks with ClickHouse telemetry visualization, and deliver complete open-source repository & technical documentation for jury evaluation.

### [M4-01] Create Synthetic Benchmark Site Visits, Evaluation Service & `/api/v1/evals` Router
- **Status:** `DONE`
- **Execution Mode:** `PARALLEL`
- **Depends On:** `M1-03, M2-07`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#16`
- **Target Files:**
  - `backend/data/benchmarks/benchmark_visits.json` (create)
  - `backend/src/services/eval_service.py` (create)
  - `backend/src/api_endpoints/routers/evals/eval_router.py` (create)
  - `backend/main.py` (modify)
  - `backend/tests/test_eval_service.py` (create)
- **Context & Requirements:**
  - Author **4 complete, coherent ground-truth benchmark & demo site visits** in `benchmark_visits.json` (also exposed in `/api/v1/presets`) pairing real JPEGs from `documentation/challenge/images/images1/` with matched transcripts and expected ground-truth `ItemResult`s & `FlagItem`s directly demonstrating the **4 Signature Reonic Judging Scenarios**:
    1. *Scenario 1 — Homeowner vs. Photo Conflict & VDE-AR-N 4100 `Zählerschrank` Cost Driver:* Homeowner claims *"modern heating and a small heater under the sink"*, while boiler/electrical photos show an older boiler + `Warmwasserspeicher` tank (`status="conflict"`) and a porcelain Diazed screw-fuse `Zählerschrank` with zero free `Zählerfelder` (mandatory replacement under **VDE-AR-N 4100**).
    2. *Scenario 2 — Overlooked Asbestos (`Welleternit`) & Roof/Photo Quality Hazards:* Garage/roof `Welleternit` fiber-cement asbestos suspicion triggering **German TRGS 519** prohibition lookup via Tavily, cracked `Biberschwanz` tiles (`qsucfr...jpeg`), blurry finger-in-frame photo (`fyapcn...jpeg`), and obstructed conservatory `Gerüst` (`63anpk...jpeg`).
    3. *Scenario 3 — Missing Mandatory `HAK` / `Typenschild` Photo + Gradium Voice Prompt:* Consultant photographed `Zählerschrank` (`dick59...jpeg`) and cellar boiler (`dp3avy...jpeg`) but omitted the `Hausanschlusskasten` (`HAK`) and boiler `Typenschild` nameplate—triggering `status="missing"` slots and the Gradium hands-free voice check-in prompt, plus `< 5 m` `TA Lärm` neighbor setback (`3.60 m` measured vs `6 m` guessed) and `35°` roofer invoice override.
    4. *Scenario 4 — Clean Modern PV + Battery + Heat Pump Baseline:* Modern DIN-rail cabinet, clear roof/scaffolding photos, `Aufsparrendämmung` screw note, and high-confidence `filled` coverage verifying zero false-positive conflict flags.
  - Implement `eval_service.py` (plus a CLI/API helper to generate additional synthetic test cases via Gemini/Nebius) computing field accuracy, `ImagePart` slot precision/recall, conflict-detection recall, hazard-flag recall, and zero-hallucination rate on `missing` items—persisting every scorecard via `clickhouse_service.py`.
  - Expose `GET /api/v1/evals/benchmarks`, `POST /api/v1/evals/run`, and `GET /api/v1/evals/telemetry` in `eval_router.py` and register in `backend/main.py`.
- **Acceptance Criteria:**
  - [ ] All image file references in `benchmark_visits.json` exist on disk under `documentation/challenge/images/images1/` and every expected `itemId`/`partId` exists in `checklist.example.en.json` (verified by `test_eval_service.py`).
  - [ ] `eval_service.py` computes deterministic precision/recall/hallucination scorecards, logs them to `clickhouse_service.py`, and `/api/v1/evals/*` endpoints pass FastAPI integration tests.
- **Verification Command:** `python -m ruff check backend/src backend/tests backend/main.py && python -m pytest backend/tests/test_eval_service.py -q`

### [M4-02] Build Evaluation & ClickHouse Telemetry Dashboard (`EvalDashboard.tsx`)
- **Status:** `DONE`
- **Execution Mode:** `PARALLEL`
- **Depends On:** `M1-03, M3-04, M4-01`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#17`
- **Target Files:**
  - `frontend/src/components/evals/EvalDashboard.tsx` (create)
  - `frontend/src/App.tsx` (modify)
  - `frontend/src/__tests__/EvalDashboard.test.tsx` (create)
- **Context & Requirements:**
  - Build `EvalDashboard.tsx` for Demo Step 4 (*"How you know it works: your own test cases, edge cases, and where it still fails"*) showing: (a) 1-click benchmark runner & per-case scorecard table (field accuracy, slot accuracy, conflict & hazard recall, zero-hallucination score, item-by-item diff of expected vs. predicted), (b) ClickHouse / local telemetry aggregates (average latency per stage, Gemini vs. Nebius call share, confidence histogram, top triggered hazard flags, ClickHouse connection badge), and (c) documented edge-case/failure-mode callouts.
  - Wire the `Evals & Telemetry` tab into `frontend/src/App.tsx`.
- **Acceptance Criteria:**
  - [ ] Component tests verify scorecard rendering, benchmark trigger action, expected-vs-predicted item breakdown, and ClickHouse/local telemetry summary cards.
  - [ ] `npm --prefix frontend run lint`, `npm --prefix frontend run test`, and `npm --prefix frontend run build` all pass.
- **Verification Command:** `npm --prefix frontend run lint && npm --prefix frontend run test && npm --prefix frontend run build`

### [M4-03] Author Mermaid `.mmd` Sources & Rendered `.png` Architecture/Pipeline Flow Diagrams
- **Status:** `DONE`
- **Execution Mode:** `PARALLEL`
- **Depends On:** `M1-03, M4-01`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#18`
- **Target Files:**
  - `documentation/docs/diagrams/system_architecture.mmd` (create)
  - `documentation/docs/diagrams/system_architecture.png` (create)
  - `documentation/docs/diagrams/pipeline_flow.mmd` (create)
  - `documentation/docs/diagrams/pipeline_flow.png` (create)
  - `documentation/docs/diagrams/voice_and_refinement.mmd` (create)
  - `documentation/docs/diagrams/voice_and_refinement.png` (create)
- **Context & Requirements:**
  - Create dedicated architecture and workflow diagrams inside `documentation/docs/diagrams/` with both valid Mermaid (`.mmd`) source files and crisp, high-resolution `.png` diagrams (rendered via `@mermaid-js/mermaid-cli` or a clean Python `Pillow` / SVG-to-PNG diagram script so they work offline in GitHub, PDFs, and pitch slides):
    1. `system_architecture`: Mobile-first React/Vite client, FastAPI backend, Two-Tier Gemini + Nebius failover router, Gradium STT/TTS, Tavily regulatory grounding, ClickHouse + local JSONL telemetry, and Aikido security boundaries.
    2. `pipeline_flow`: Stage 1 (`ConditionalAction` Checklist Graph) -> Stage A (Parallel Pixel-Only Vision & Quality Gate) + Stage B (Chronological Transcript/Voice Extractor) -> Stage C (Cross-Modal Conflict & Hazard Synthesis + Tavily) -> Output `VisitSession`.
    3. `voice_and_refinement`: Sequence flow of consultant on-site Gradium voice note / spoken field edit + human conflict resolution -> incremental re-evaluation -> Gradium streaming TTS gap briefing.
- **Acceptance Criteria:**
  - [ ] All three `.mmd` files use valid supported Mermaid syntax (`flowchart` / `sequenceDiagram`) with quoted special-character labels.
  - [ ] All three `.png` files exist in `documentation/docs/diagrams/`, have valid PNG headers (`\x89PNG`), non-zero dimensions (`>= 1200px` wide), and match their `.mmd` counterparts.
- **Verification Command:** `python -c "from pathlib import Path; names=['system_architecture','pipeline_flow','voice_and_refinement']; assert all((Path('documentation/docs/diagrams')/f'{n}.mmd').is_file() and (Path('documentation/docs/diagrams')/f'{n}.png').read_bytes()[:4]==b'\x89PNG' for n in names); print('Diagrams verified')"`

### [M4-04] Write Open-Source Root `README.md` & Specialized Jury Documentation Folders
- **Status:** `DONE`
- **Execution Mode:** `PARALLEL`
- **Depends On:** `M1-03, M3-04, M4-01, M4-03`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **GitHub:** `#19`
- **Target Files:**
  - `README.md` (modify)
  - `documentation/docs/architecture/ARCHITECTURE_AND_PIPELINE.md` (create)
  - `documentation/docs/api/APIS_AND_INTEGRATIONS.md` (create)
  - `documentation/docs/evaluation/EVALUATION_AND_SECURITY.md` (create)
  - `documentation/docs/pitch/DEMO_AND_PITCH.md` (create)
- **Context & Requirements:**
  - Author a comprehensive, publication-grade open-source root `README.md` tailored for the Big Berlin Hack 2026 jury covering:
    1. Project explanation, installer/consultant/planner problem statement, and business value.
    2. Embedded Mermaid diagrams and links/embeds to `documentation/docs/diagrams/*.png` illustrating the system architecture and 4-stage pipeline.
    3. Complete step-by-step setup & installation instructions (Python `backend/` + Node/Vite `frontend/`, Docker Compose, `.env.example` -> `.env` setup with safe placeholders, running linters, unit tests, and benchmarks).
    4. Full catalog & documentation of **all APIs, frameworks, AI models, and partner tools used** (Google DeepMind Gemini fast/reasoning tiers, Nebius Token Factory NVIDIA VLM/LLM failover, Gradium STT/TTS, Tavily Search, ClickHouse analytics, Aikido security hardening, FastAPI, Pydantic v2, SlowAPI, React 19, Vite 6, TypeScript, Tailwind CSS v4).
    5. Navigation index into the specialized `documentation/docs/` folders and 5-minute demo summary.
  - Populate the specialized `documentation/docs/` subfolders (each embedding relevant Mermaid flows and linking `../diagrams/*.png`):
    - `architecture/ARCHITECTURE_AND_PIPELINE.md`: The **6-Pillar German Energy Site-Visit Domain Taxonomy**, exact JSON schemas, `ConditionalAction` evaluation rules, stage boundaries, chronological contradiction resolution, VDE-AR-N 4100 / TRGS 519 / TA Lärm hazard rules, and honest failure-mode analysis.
    - `api/APIS_AND_INTEGRATIONS.md`: Full `/api/v1/*` REST specifications (methods, payloads, error codes, rate limits) + external partner SDK contracts & graceful fallback matrix.
    - `evaluation/EVALUATION_AND_SECURITY.md`: Synthetic benchmark design across the 4 signature scenarios, ground-truth scoring formulas, ClickHouse table schemas, and Aikido security posture & scan verification guide.
    - `pitch/DEMO_AND_PITCH.md`: Step-by-step 5-minute live demo script built around the **4 Signature Reonic Judging Scenarios** (Homeowner vs. Photo Conflict, `Welleternit` Asbestos + Tavily TRGS 519, VDE-AR-N 4100 `Zählerschrank` Screw-Fuse Replacement, and Missing `HAK`/`Typenschild` + Gradium Voice Prompt) plus slide-by-slide pitch deck outline.
- **Acceptance Criteria:**
  - [ ] Root `README.md` and all four specialized `documentation/docs/<topic>/*.md` files exist, embed Mermaid diagrams and valid relative links to `documentation/docs/diagrams/*.png`, and contain zero `TODO` placeholders or hardcoded secrets.
  - [ ] Zero references to temporary planning notes or legacy `"REST API Template"` / `"example_router"` wording appear anywhere in the documentation, and all CLI commands match `.factory/TECH_STACK.md`.
- **Verification Command:** `python -c "from pathlib import Path; files=['README.md','documentation/docs/architecture/ARCHITECTURE_AND_PIPELINE.md','documentation/docs/api/APIS_AND_INTEGRATIONS.md','documentation/docs/evaluation/EVALUATION_AND_SECURITY.md','documentation/docs/pitch/DEMO_AND_PITCH.md']; assert all(Path(f).is_file() and len(Path(f).read_text(encoding='utf-8'))>1500 for f in files); print('Specialized docs verified')"`

---

## Follow-ups: Reonic + Frutiger Eco UI Revamp, Brand Assets, Polish Fixes & Past Inspections
**Goal:** Replace default branding with transparent Frutiger Eco logo/favicon assets (fixing backend `/favicon.ico` 404), fix tag underscores, auto-growing textareas, and Pretty/Raw JSON toggle, apply the Reonic + restrained Frutiger Eco design system with clear widget differentiation and a fixed collapsible Flags & Evidence Inspector, and expose Past Inspections in the UI.

### [F-01] Generate Transparent Frutiger Eco Logo & Favicon Assets + Fix Backend `/favicon.ico` 404
- **Status:** `DONE`
- **Execution Mode:** `PARALLEL`
- **Depends On:** `M1-03`
- **Conflicts With:** `None`
- **Type:** `BUGFIX`
- **Target Files:**
  - `frontend/public/repilot-logo.png` (create — 256×256 transparent circular emblem)
  - `frontend/public/favicon-32x32.png` (create — 32×32 transparent PNG)
  - `frontend/public/apple-touch-icon.png` (create — 180×180 transparent PNG)
  - `frontend/public/favicon.ico` (create — multi-size 16×16/32×32/48×48 ICO)
  - `frontend/index.html` (modify — wire favicon & apple-touch-icon links)
  - `backend/main.py` (modify — add `GET /favicon.ico` returning the icon with HTTP 200 instead of 404)
  - `backend/tests/test_foundation_and_branding.py` (modify — assert `GET /favicon.ico` returns 200)
- **Acceptance Criteria:**
  - [ ] All PNG/ICO assets are cleanly extracted from the circular Frutiger Eco emblem with true alpha transparency (no checkerboard background) and exact target dimensions.
  - [ ] `GET /favicon.ico` on FastAPI returns HTTP `200` with `image/x-icon` (or `image/png`) instead of `404 Not Found`.
- **Verification Command:** `python -m pytest backend/tests/test_foundation_and_branding.py -q && npm --prefix frontend run build`

### [F-02] Fix Tag Underscores, Auto-Growing Textareas & Pretty/Raw JSON Stage Viewer
- **Status:** `DONE`
- **Execution Mode:** `PARALLEL`
- **Depends On:** `M1-03, M3-04`
- **Conflicts With:** `None`
- **Type:** `BUGFIX`
- **Target Files:**
  - `frontend/src/utils/formatters.ts` (create — human-readable label formatter stripping `_` underscores)
  - `frontend/src/components/checklist/ImageSlotDropzone.tsx` (modify — format quality issue tags without underscores)
  - `frontend/src/components/checklist/ItemCard.tsx` (modify — auto-growing `Freetext` textareas + human-readable tags)
  - `frontend/src/components/inspector/PipelineTracePanel.tsx` (modify — Pretty View default + Raw JSON toggle + human-readable stage/metric labels)
  - `frontend/src/components/inspector/FlagsAndEvidenceSidebar.tsx` (modify — human-readable pillar & category tags)
  - `frontend/src/__tests__/ChecklistTreeView.test.tsx` (modify — verify auto-grow textarea & underscore-free tags)
  - `frontend/src/__tests__/InspectorPanels.test.tsx` (modify — verify Pretty View / Raw JSON toggle & underscore-free stage/pillar labels)
- **Acceptance Criteria:**
  - [ ] Zero raw `snake_case` underscore tags (`fingers_in_frame`, `checklist_index`, `needs_human`, etc.) appear in rendered pills/badges.
  - [ ] `Freetext` textareas dynamically grow with their text content without clipping into a cramped fixed-height scrollbar.
  - [ ] `PipelineTracePanel` defaults to a clean **Pretty View** (structured metric cards & readable lists) with a 1-click toggle to **Raw JSON**.
- **Verification Command:** `npm --prefix frontend run lint && npm --prefix frontend run test && npm --prefix frontend run build`

### [F-03] Apply Reonic + Frutiger Eco Visual Identity, Widget Separation & Fixed Collapsible Flags Inspector
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `F-01, F-02`
- **Conflicts With:** `F-04`
- **Type:** `FEATURE`
- **Target Files:**
  - `frontend/src/index.css` (modify — Frutiger Eco + Reonic color tokens, eco-mint canvas `#F4FBF9`, `tabular-nums`, glass utilities, crisp card separation)
  - `frontend/src/App.tsx` (modify — Frutiger Eco logo in header, Reonic + Frutiger Eco palette, distinct widget surfaces, fixed expandable/retractable right-edge Flags & Evidence Inspector rail on desktop)
  - `frontend/src/components/inspector/FlagsAndEvidenceSidebar.tsx` (modify — desktop collapsible/fixed rail support + distinct header/surface styling)
  - `frontend/src/components/checklist/ChecklistTreeView.tsx` (modify — refined Reonic + Frutiger Eco card differentiation & `tabular-nums`)
  - `frontend/src/components/upload/VisitSetupPanel.tsx` (modify — refined Reonic + Frutiger Eco visual polish)
  - `frontend/src/components/evals/EvalDashboard.tsx` (modify — refined Reonic + Frutiger Eco visual polish & `tabular-nums`)
  - `frontend/src/__tests__/AppWorkspace.test.tsx` (modify — verify fixed Flags Inspector expand/collapse toggle & header logo)
- **Acceptance Criteria:**
  - [ ] App uses the transparent Frutiger Eco logo in the header, `#F4FBF9` eco-mint canvas, `#0D9488` teal-emerald primary actions, `#0284C7`/`#CCFBF1` sky-aqua accents, `#D97706` solar/thermal accents, `tabular-nums`, and crisp `1.5px` widget borders so panels never blend together.
  - [ ] `Flags & Evidence Inspector` stays fixed at the right edge on desktop (`lg:`), can be expanded and retracted in one click, and displays a live unresolved count badge even when retracted.
- **Verification Command:** `npm --prefix frontend run lint && npm --prefix frontend run test && npm --prefix frontend run build`

### [F-04] Build Dedicated Past Inspections Screen, Delete Visit Endpoint & On-Site Mobile Field Mode Toggle
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `F-03`
- **Conflicts With:** `F-03`
- **Type:** `FEATURE`
- **Target Files:**
  - `backend/src/resources/store/visit_store.py` (modify — add safe `delete_visit(visit_id)` removing persisted JSON & visit uploads dir)
  - `backend/src/api_endpoints/routers/visits/visit_router.py` (modify — add `DELETE /api/v1/visits/{visit_id}` returning 200 `{deleted: true, visitId}` or 404)
  - `backend/tests/test_visits_api.py` (modify — test `DELETE /api/v1/visits/{visit_id}` success & 404)
  - `frontend/src/api/client.ts` (modify — add `deleteVisit(visitId)`)
  - `frontend/src/components/history/PastInspectionsView.tsx` (create — dedicated Past Inspections screen with search/filter, status & conflict/missing/photo badges, timestamps, refresh, 1-click Open Inspection, and Delete with confirmation)
  - `frontend/src/components/checklist/ImageSlotDropzone.tsx` (modify — add dedicated 1-tap rear-camera `capture="environment"` trigger alongside gallery picker)
  - `frontend/src/components/upload/VisitSetupPanel.tsx` (modify — add dedicated 1-tap rear-camera `capture="environment"` button alongside multi-photo picker)
  - `frontend/src/App.tsx` (modify — add `Past Inspections` top navigation tab, load `listVisits()` on mount & after analysis, open via `getVisit(id)`, delete via `deleteVisit(id)`, add **Mobile Field Mode / Desktop Mode** header toggle forcing mobile field ergonomics + bottom thumb bar & `capture="environment"` quick camera capture)
  - `frontend/src/__tests__/AppWorkspace.test.tsx` (modify — verify Past Inspections tab listing/reopen/delete and Mobile Field Mode toggle)
- **Acceptance Criteria:**
  - [ ] `DELETE /api/v1/visits/{visit_id}` safely removes the saved visit JSON and its uploaded photo directory (returning 404 if unknown).
  - [ ] Users have a dedicated **Past Inspections** screen in the top navigation bar listing all persisted inspections from `GET /api/v1/visits` (newest first) with search, status/conflict/missing/photo counts, 1-click reopen, and delete with confirmation.
  - [ ] A 1-click **Mobile Field Mode** button in the top header switches the workspace into an on-site phone layout (`max-w-[430px]` with sticky bottom thumb bar, Voice Copilot, Flags bottom sheet, and rear-camera `capture="environment"` capture) and toggles back to Desktop Planner Mode cleanly.
  - [ ] All backend and frontend lint, test, and build checks pass cleanly.
- **Verification Command:** `python -m ruff check backend/src backend/tests backend/main.py && python -m pytest backend/tests/test_visits_api.py -q && npm --prefix frontend run lint && npm --prefix frontend run test && npm --prefix frontend run build`

### [F-05] Build Product Landing Page, Pre-Proposal Readiness Gate & 1-Click Export Checklist JSON
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `F-04`
- **Conflicts With:** `F-06`
- **Type:** `FEATURE`
- **Target Files:**
  - `frontend/src/components/landing/LandingPage.tsx` (create — modern clean-energy SaaS landing page in Reonic + Frutiger Eco style with hero logo, "Launch Copilot" / "Try Demo Preset" CTAs, 4-pillar capability cards, tech-stack badges, and instant entry into workspace)
  - `frontend/src/utils/checklistExport.ts` (create — builds interoperable populated Checklist JSON export with values, confidence, evidence refs, and unresolved flags + triggers browser download)
  - `frontend/src/App.tsx` (modify — add Home/Landing view toggle via header logo, live **Pre-Proposal Technical Readiness Gate** pill/banner (`Blocked` / `Needs Evidence` / `Ready for Quote` + `%` + time saved), and 1-click **Export Checklist JSON** button)
  - `frontend/src/__tests__/AppWorkspace.test.tsx` (modify — verify Landing Page -> Launch Copilot transition, Pre-Proposal Gate status calculation, and Export Checklist JSON action)
- **Acceptance Criteria:**
  - [ ] Clean SaaS-style Product Landing Page introduces Repilot as an independent hackathon prototype in tune with installer workflows, with 1-click entry to the live workspace or demo presets (existing `App.test.tsx` & `AppWorkspace.test.tsx` remain green).
  - [ ] Active Visit header displays a live **Pre-Proposal Technical Readiness Gate** (`Blocked`, `Needs Evidence`, or `Ready for Quote`) that updates live when conflicts are resolved or fields are filled.
  - [ ] Clicking **Export Checklist JSON** downloads a clean, generically named interoperable checklist JSON payload containing filled answers, evidence citations, and unresolved flags.
- **Verification Command:** `npm --prefix frontend run lint && npm --prefix frontend run test && npm --prefix frontend run build`

### [F-06] Add Global Installer Template Switcher & Cellar Offline-Queue Resilience
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `F-05`
- **Conflicts With:** `F-05`
- **Type:** `FEATURE`
- **Target Files:**
  - `frontend/src/data/installerTemplates.ts` (create — alternative installer-defined checklist JSON templates such as LATAM Residential Solar + Wallbox & Commercial PV/Battery to demonstrate global zero-hardcode schema adaptability)
  - `frontend/src/utils/offlineQueue.ts` (create — browser `localStorage`/in-memory offline capture queue for cellar photos & voice notes with automatic sync when connection returns)
  - `frontend/src/components/upload/VisitSetupPanel.tsx` (modify — add 1-click **"Load Alternative Installer Template"** selector proving any installer's checklist JSON works out of the box)
  - `frontend/src/App.tsx` (modify — wire live `online`/`offline` listener + optional **"Offline Cellar Mode"** simulation toggle in Mobile Field Mode showing queued items and auto-syncing on reconnect)
  - `frontend/src/__tests__/AppWorkspace.test.tsx` (modify — verify alternative template selection and offline queue + reconnect auto-sync)
- **Acceptance Criteria:**
  - [ ] Users can load an alternative global installer checklist JSON template in 1 click inside `VisitSetupPanel` without changing any backend code.
  - [ ] When offline (real `navigator.onLine === false` or simulated Offline Cellar toggle), captured notes/photos queue cleanly with a **"Queued for Auto-Sync"** indicator and flush automatically upon reconnecting.
- **Verification Command:** `npm --prefix frontend run lint && npm --prefix frontend run test && npm --prefix frontend run build`

### [F-07] Update All Documentation & 2-Minute Demo Script for Follow-Up Features (`F-01`–`F-06`)
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `F-06`
- **Conflicts With:** `None`
- **Type:** `DOCS`
- **Target Files:**
  - `README.md` (modify — reflect Landing Page, Past Inspections + Delete, Mobile Field Mode + rear camera, Pre-Proposal Readiness Gate, Export Checklist JSON, Global Installer Templates, and Cellar Offline-Queue)
  - `documentation/docs/pitch/DEMO_AND_PITCH.md` (modify — weave in Zero-Click Site Capture, Pre-Proposal Readiness Gate, Export Checklist JSON, Global Template proof, and Cellar Offline-Queue into the 3-min raw -> 2-min final script)
  - `documentation/docs/architecture/ARCHITECTURE_AND_PIPELINE.md` (modify — document `DELETE /api/v1/visits/{id}`, Offline Cellar Queue, and generic Checklist JSON export)
  - `documentation/docs/api/APIS_AND_INTEGRATIONS.md` (modify — document `GET /favicon.ico` and `DELETE /api/v1/visits/{visit_id}`)
  - `documentation/run_stack/END_TO_END_USER_TESTING.md` (modify — add user test steps for Landing Page, Past Inspections + Delete, Mobile Field Mode, Pre-Proposal Gate, Export Checklist JSON, Global Templates, and Offline Cellar Queue)
- **Acceptance Criteria:**
  - [ ] All documentation files accurately reflect the full shipped feature set with zero references to `ui-revamp.md`, `zexample_to_change/`, `initial_idea.md`, or `TODO` placeholders.
- **Verification Command:** `python -c "from pathlib import Path; files=['README.md','documentation/docs/pitch/DEMO_AND_PITCH.md','documentation/docs/architecture/ARCHITECTURE_AND_PIPELINE.md','documentation/docs/api/APIS_AND_INTEGRATIONS.md','documentation/run_stack/END_TO_END_USER_TESTING.md']; assert all(Path(f).is_file() and len(Path(f).read_text(encoding='utf-8'))>1500 for f in files); print('All follow-up docs verified')"`

### [F-08] Remediate Aikido Security Dependency Vulnerabilities in `backend/requirements.txt`
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `F-07`
- **Conflicts With:** `None`
- **Type:** `BUGFIX`
- **PR:** `#46`
- **Target Files:**
  - `backend/requirements.txt` (modify — bump minimum versions of `starlette`, `pillow`, `cryptography`, `python-multipart`, and `fastapi` to Aikido-verified patched releases)
- **Context & Requirements:**
  - Remediate all 5 dependency vulnerability groups flagged by Aikido Security (77 CVEs total) by raising minimum version floors in `backend/requirements.txt`:
    - `starlette`: `>=0.40.0` → `>=1.3.1` (8 CVEs incl. Critical `CVE-2026-48710`)
    - `pillow`: `>=11.0.0` → `>=13.0.0` (55 CVEs incl. Critical `CVE-2026-112398`, `CVE-2026-112403`)
    - `cryptography`: `>=44.0.0` → `>=50.0.0` (6 CVEs incl. High `CVE-2026-69247`, `GHSA-537c-gmf6-5ccf`)
    - `python-multipart`: `>=0.0.20` → `>=0.0.31` (7 CVEs incl. High `CVE-2026-24486`, `CVE-2026-42561`, `CVE-2026-53539`)
    - `fastapi`: `>=0.115.0` → `>=0.163.2` (1 High CVE `GHSA-f56c-v883-vx8r`)
  - Verify clean `pip install --upgrade -r backend/requirements.txt` resolution and green `compileall`, `ruff`, and `pytest` across the entire backend suite.
- **Acceptance Criteria:**
  - [ ] All 5 vulnerable package floors in `backend/requirements.txt` meet or exceed Aikido's patched target versions.
  - [ ] `python -m pip install --upgrade -r backend/requirements.txt` resolves without conflicts.
  - [ ] `python -m compileall -q backend/src backend/main.py`, `python -m ruff check backend/src backend/tests backend/main.py`, and `python -m pytest backend/tests -q` all exit 0.
- **Verification Command:** `python -m compileall -q backend/src backend/main.py && python -m ruff check backend/src backend/tests backend/main.py && python -m pytest backend/tests -q`

### [F-09] Remediate Remaining Medium-Risk Aikido Dependency Findings (`pytest`, `python-dotenv`)
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `F-08`
- **Conflicts With:** `None`
- **Type:** `BUGFIX`
- **PR:** `#47`
- **Target Files:**
  - `backend/requirements.txt` (modify — bump minimum versions of `pytest` and `python-dotenv` to Aikido-verified patched releases)
- **Context & Requirements:**
  - Remediate the 2 remaining Medium-Risk dependency findings reported by Aikido Security by raising minimum version floors in `backend/requirements.txt`:
    - `pytest`: `>=8.3.0` -> `>=9.0.3`
    - `python-dotenv`: `>=1.1.0` -> `>=1.2.2` (`CVE-2026-28684`)
  - Verify clean `python -m pip install --upgrade -r backend/requirements.txt` resolution and green `compileall`, `ruff`, and `pytest` across the entire backend suite.
  - Never commit or reference `aikkido.md`.
- **Acceptance Criteria:**
  - [ ] `backend/requirements.txt` specifies `pytest>=9.0.3` and `python-dotenv>=1.2.2`.
  - [ ] `python -m pip install --upgrade -r backend/requirements.txt` resolves without conflicts.
  - [ ] `python -m compileall -q backend/src backend/main.py`, `python -m ruff check backend/src backend/tests backend/main.py`, and `python -m pytest backend/tests -q` all exit 0, and both GitHub Actions CI jobs (`Backend` and `Frontend`) pass.
- **Verification Command:** `python -m compileall -q backend/src backend/main.py && python -m ruff check backend/src backend/tests backend/main.py && python -m pytest backend/tests -q`

### [F-10] Harden `actions/checkout@v4` with `persist-credentials: false` in `.github/workflows/ci.yml`
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `F-09`
- **Conflicts With:** `None`
- **Type:** `BUGFIX`
- **Target Files:**
  - `.github/workflows/ci.yml` (modify — explicitly set `persist-credentials: false` on both `actions/checkout@v4` steps)
- **Context & Requirements:**
  - Remediate Aikido Security SAST finding (`actions/checkout` persisting `GITHUB_TOKEN` by default) on both `backend` and `frontend` CI jobs in `.github/workflows/ci.yml`.
- **Acceptance Criteria:**
  - [x] Every `actions/checkout@v4` step in `.github/workflows/ci.yml` explicitly sets `with: { persist-credentials: false }`.
  - [x] `.github/workflows/ci.yml` parses cleanly as valid YAML and GitHub Actions CI remains green.
- **Verification Command:** `python -c "import yaml; d=yaml.safe_load(open('.github/workflows/ci.yml', encoding='utf-8')); assert all(s.get('with',{}).get('persist-credentials') is False for j in d['jobs'].values() for s in j['steps'] if str(s.get('uses','')).startswith('actions/checkout')); print('CI checkout hardening verified')"`

### [F-11] Add Non-Blocking Async Analysis with Live Stage Progress (#5) & Concurrent Benchmark Suite (#6)
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `F-10`
- **Conflicts With:** `F-12`
- **Type:** `FEATURE`
- **PR:** `#48`
- **Target Files:**
  - `backend/src/models/visit_models.py` (modify — add optional `currentStage: Optional[str] = None` to `VisitSession` for live stage progress)
  - `backend/src/services/pipeline/orchestrator_pipeline.py` (modify — persist live `currentStage` updates via `store.save(...)` at each stage boundary when `persist=True`)
  - `backend/src/api_endpoints/routers/visits/visit_router.py` (modify — support optional `async_mode: bool = False` query param on `POST /api/v1/visits/{visit_id}/analyze` returning `202 Accepted` with background `asyncio.create_task` execution while keeping sync default 100% backwards-compatible)
  - `backend/src/services/eval_service.py` (modify — run independent benchmark cases concurrently via `asyncio.gather` + `asyncio.Semaphore(4)` while preserving deterministic case order)
  - `backend/tests/test_visits_api.py` (modify — test `async_mode=true` 202 response + background completion + `currentStage`)
  - `backend/tests/test_eval_service.py` (modify — test concurrent benchmark execution preserves order and metrics)
  - `frontend/src/types/visit.types.ts` (modify — add optional `currentStage?: string | null`)
  - `frontend/src/api/client.ts` (modify — support `async_mode=true` + polling loop on `analyzeVisit` with optional `onProgress` callback, transparently handling both 200 sync and 202 async responses)
  - `frontend/src/App.tsx` & `frontend/src/components/upload/VisitSetupPanel.tsx` (modify — wire real live `currentStage` into the pulsing pipeline progress banner with time-based fallback)
- **Context & Requirements:**
  - **Zero LLM quality impact:** Does NOT alter any prompt, model, or guardrail — strictly improves transport/UX reliability (no cloud reverse-proxy timeouts, real per-stage progress dots) and benchmark suite wall-clock throughput (~3–4× faster).
  - Keep default `POST /api/v1/visits/{visit_id}/analyze` (without `async_mode=true`) synchronous HTTP 200 so all existing API callers and tests remain 100% backwards-compatible.
- **Acceptance Criteria:**
  - [ ] `POST /api/v1/visits/{visit_id}/analyze?async_mode=true` returns HTTP `202` immediately with `analysisStatus: "running"`, completes in the background, updates `currentStage` cleanly, and ends with `analysisStatus: "completed"` (or `"failed"` on error).
  - [ ] `run_benchmark_suite` executes cases concurrently with bounded concurrency (`Semaphore(4)`) and returns cases in the exact input order with identical deterministic scores.
  - [ ] Frontend polls cleanly during `async_mode=true` analysis and drives the live pulsing stage dots from real backend `currentStage`.
  - [ ] All backend (`compileall`, `ruff`, `pytest`) and frontend (`lint`, `test`, `build`) checks pass, and GitHub Actions CI is green.
- **Verification Command:** `python -m compileall -q backend/src backend/main.py && python -m ruff check backend/src backend/tests backend/main.py && python -m pytest backend/tests -q && npm --prefix frontend run lint && npm --prefix frontend run test && npm --prefix frontend run build`

### [F-12] Parallelize Stage D Tavily Regulatory Grounding & Persist Citation Cache (#4)
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `F-11`
- **Conflicts With:** `F-11`
- **Type:** `FEATURE`
- **PR:** `#49`
- **Target Files:**
  - `backend/src/services/integrations/tavily_service.py` (modify — parallelize topic lookups via `asyncio.gather` and persist citation cache atomically to `backend/data/store/tavily_cache.json` via `secure_file_io`)
  - `backend/tests/test_partner_integrations.py` (modify — verify concurrent lookup & persistent disk cache hit without repeat network calls)
- **Context & Requirements:**
  - **Zero LLM quality impact:** Identical Tavily queries and citations; eliminates sequential network waits and persists resolved regulatory citations (`TRGS 519`, `VDE-AR-N 4100`, `TA Lärm`, `§ 14a EnWG`, `R290`) across restarts.
- **Acceptance Criteria:**
  - [ ] Multiple regulatory topics in Stage D are fetched concurrently via `asyncio.gather`.
  - [ ] Resolved citations persist to `backend/data/store/tavily_cache.json` via `secure_file_io` and reload cleanly on startup.
  - [ ] All backend lint & pytest checks and GitHub Actions CI pass.
- **Verification Command:** `python -m ruff check backend/src backend/tests backend/main.py && python -m pytest backend/tests -q`

### [F-13] Empirically Benchmark-Gated Stage C Parallelization (#2) & Fast-Tier / Thinking-Budget Knobs (#1)
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `F-12`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **PR:** `#50`
- **Target Files:**
  - `backend/src/services/integrations/gemini_client.py` (modify — support optional `GEMINI_THINKING_BUDGET` env knob)
  - `backend/src/services/pipeline/transcript_stage.py` (modify — support optional `STAGE_B_USE_FAST_MODEL` env knob)
  - `backend/src/services/pipeline/synthesis_stage.py` (modify — optional parallel block synthesis with full shared evidence context and deterministic flag deduplication)
  - `backend/.env.example` (modify — document optional tuning knobs)
- **Context & Requirements:**
  - **Strict Quality Gate:** Only enable faster defaults if a live 4-scenario benchmark run confirms `Zero-Hallucination Rate == 100.0%` and zero regression on `Field Accuracy`, `Hazard Recall`, and `Conflict Recall`. Otherwise keep safe quality-first defaults and expose the knobs as opt-in env flags.
- **Acceptance Criteria:**
  - [ ] All knobs are clean, tested, and documented in `backend/.env.example`.
  - [ ] Live benchmark gate verifies zero quality/hallucination regression before flipping any default.
- **Verification Command:** `python -m ruff check backend/src backend/tests backend/main.py && python -m pytest backend/tests -q`

### [F-14] Add `+ Add Note` Action & Gradium STT `Dictate` Mic Button on Consultation Transcript
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `F-13`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **PR:** `#51`
- **Target Files:**
  - `backend/src/models/visit_models.py` (modify — add `TranscribeAudioResponse` with `transcriptText` and `provider`)
  - `backend/src/api_endpoints/routers/voice/voice_router.py` (modify — add `POST /api/v1/voice/transcribe` accepting multipart `audio`, magic-byte validated via `validate_uploaded_file`, calling `gradium_service.transcribe_audio(...)` and returning `TranscribeAudioResponse`)
  - `backend/tests/test_voice_and_followup_api.py` (modify — add unit/integration test for `POST /api/v1/voice/transcribe` including valid audio & spoofed/invalid file rejection)
  - `frontend/src/api/client.ts` (modify — add `transcribeAudio(audio: Blob | File)` calling `POST /api/v1/voice/transcribe`)
  - `frontend/src/components/upload/VisitSetupPanel.tsx` (modify — add a `Dictate` mic button right next to `Upload Transcript JSON` that records audio via `MediaRecorder`, transcribes via Gradium `POST /api/v1/voice/transcribe`, and appends text into the Consultation Transcript box with a clean status badge)
  - `frontend/src/components/voice/VoiceCopilotWidget.tsx` (modify — accept optional `autoFocusText?: boolean` prop to focus the typed note input when opened via `+ Add Note`)
  - `frontend/src/App.tsx` (modify — add a `+ Add Note` button right beside `Add Photo` on the active `Reonic Checklist Canvas` header opening `VoiceCopilotWidget` with `autoFocusText=true`)
  - `frontend/src/__tests__/VoiceAndSetup.test.tsx` (modify — test `Dictate` mic button in `VisitSetupPanel` and `autoFocusText` in `VoiceCopilotWidget`)
  - `frontend/src/__tests__/AppWorkspace.test.tsx` (modify — test `+ Add Note` button beside `Add Photo` opening the note/voice overlay)
- **Context & Requirements:**
  - Reuse the existing `gradium_service.transcribe_audio` adapter (Semantic VAD + German energy-domain STT) so consultants can dictate consultation transcripts hands-free before clicking Analyze.
  - Keep all existing routes, rate limits, magic-byte MIME validation, and frontend/backend tests 100% green.
- **Acceptance Criteria:**
  - [ ] `POST /api/v1/voice/transcribe` validates audio via magic bytes, calls `gradium_service.transcribe_audio`, and returns `{ transcriptText, provider }` (400 on invalid/empty audio).
  - [ ] `VisitSetupPanel` shows a crisp **Dictate** mic button beside **Upload Transcript JSON** that records audio, transcribes via Gradium STT, and appends the text into the Consultation Transcript box.
  - [ ] Active Visit workspace shows a **`+ Add Note`** button right beside **`Add Photo`** that opens the note/voice drawer focused on the typed note input.
  - [ ] All backend (`compileall`, `ruff`, `pytest`) and frontend (`lint`, `test`, `build`) checks and GitHub Actions CI pass.
- **Verification Command:** `python -m compileall -q backend/src backend/main.py && python -m ruff check backend/src backend/tests backend/main.py && python -m pytest backend/tests -q && npm --prefix frontend run lint && npm --prefix frontend run test && npm --prefix frontend run build`

### [F-15] Add Hidden Double-Tap Frutiger Eco UI Theme Mode on Header Logo
- **Status:** `DONE`
- **Execution Mode:** `SERIAL`
- **Depends On:** `F-14`
- **Conflicts With:** `None`
- **Type:** `FEATURE`
- **PR:** `#52`
- **Target Files:**
  - `frontend/src/App.tsx` (modify — add hidden double-click / double-tap handler on the top-left Repilot logo toggling `html.frutiger-eco` persisted in `localStorage`, defaulting to `false`, plus a brief 2.5s confirmation toast; preserve single-click Overview navigation)
  - `frontend/src/index.css` (modify — add comprehensive `html.frutiger-eco` styling in both light and dark modes: sunlit sky-to-dew bokeh canvas, frosted aero-glass cards with specular top highlights, glossy Frutiger Eco gel buttons/tabs, and strict contrast guardrails keeping 100% text legibility and zero layout/stacking changes)
  - `frontend/src/__tests__/AppWorkspace.test.tsx` (modify — add unit test verifying default UI is unchanged, double-clicking the header logo activates `html.frutiger-eco`, and double-clicking again reverts cleanly to default UI)
- **Context & Requirements:**
  - Default UI must remain **100% identical** until the hidden switch is triggered.
  - Strictly mobile-first (`375px+`) and desktop responsive with zero component overlap, zero z-index collisions, and guaranteed high-contrast text legibility in both Light and Dark mode.
  - Visually verify rendered mobile (`390x844`) and desktop (`1280x800`) screenshots via Playwright before opening the PR (do not commit scratch screenshots).
- **Acceptance Criteria:**
  - [ ] Double-clicking or double-tapping (within 380ms) the top-left Repilot logo toggles `html.frutiger-eco` on and off cleanly and persists the state in `localStorage`.
  - [ ] Single-clicking the logo still navigates to `Overview` as before.
  - [ ] Frutiger Eco mode transforms the styling into authentic glossy translucent glass, sky-to-emerald bokeh wash, and gel buttons while keeping the exact layout structure, palette harmony, and crisp text contrast across mobile & desktop (Light & Dark).
  - [ ] `npm --prefix frontend run lint`, `npm --prefix frontend run test`, `npm --prefix frontend run build`, and GitHub Actions CI all pass.
- **Verification Command:** `npm --prefix frontend run lint && npm --prefix frontend run test && npm --prefix frontend run build`
