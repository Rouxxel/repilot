# Repilot — 5-Minute Finals Pitch & Technical Q&A Cheat Sheet

A crisp, stage-ready reference covering the **5-minute presentation arc**, **end-to-end architecture**, **ClickHouse deep dive**, **every partner technology implementation**, and **high-impact judge Q&A soundbites**.

---

## 1. The 5-Minute Presentation Arc

- **0:00–0:45 — The Problem:** Residential solar + heat pump installers don't lack homeowner demand — they lose hours on post-visit manual data entry and lose thousands on installation-day surprises (porcelain Diazed fuses violating **VDE-AR-N 4100**, suspected **TRGS 519** asbestos roofs, **TA Lärm** neighbor-window setbacks, or homeowner vs. photo contradictions).
- **0:45–1:45 — End-to-End Architecture:** Walk through how Repilot turns unsorted raw photos + a consultation transcript + *any* Reonic `checklist.types.ts` JSON into a populated, evidence-backed checklist in **~54 seconds** via a deterministic-plus-multimodal 4-stage pipeline.
- **1:45–3:30 — Core Product Flow:** Show unsorted photos auto-sorted purely from pixels → 1-tap Cross-Modal Conflict resolution (`EvidenceModal`) → live **Pre-Proposal Readiness Gate** → **Flags & Evidence** with live **Tavily** legal citations → hands-free **Gradium** Voice/Dictate & **Offline Cellar** mode → **Export JSON**.
- **3:30–4:30 — Proof It Works (Evals & ClickHouse):** Show **Pipeline Trace** (`~54s/visit`, **3× faster** after parallelization) and **Evals & Telemetry** (**100.0% Zero-Hallucination**, **86.3%–88.1% Field Accuracy**, **87.5% Hazard Recall**, **68.2% Image Slot F1**) backed by **ClickHouse Cloud**.
- **4:30–5:00 — Production Readiness & Close:** Zero-hardcode global installer templates (DACH, LATAM, Commercial), **0 open Aikido Security findings**, `109` backend + `51` frontend automated tests passing in CI.

---

## 2. How the System Works End-to-End (30-Second Mental Model)

1. **Frontend (React 19 + Vite 6 + TypeScript + Tailwind v4):** Mobile-first web app with rear-camera capture, Gradium **Dictate**, **`+ Add Note`**, **Offline Cellar** queue, deterministic `ConditionalAction` visibility engine, and non-blocking **HTTP `202` polling** so reverse proxies never time out.
2. **Backend API (FastAPI + Pydantic v2):** Validates uploads by **magic bytes** (not filenames), enforces per-route **SlowAPI** rate limits, stores visits atomically via `secure_file_io.py`, and launches the 4-stage pipeline in the background while persisting live `currentStage` updates.
3. **4-Stage Multimodal Pipeline (`backend/src/services/pipeline/orchestrator_pipeline.py`):**
   - **Stage 1 — Checklist Index (`~2 ms`, deterministic):** Walks *any* Reonic checklist JSON (`Blocks → Segments → Items → Parts`) and builds exact option UUID catalogs + `ConditionalAction` rules.
   - **Stage A + Stage B (Concurrent via `asyncio.gather`, `~14s`):**
     - **Stage A (Vision):** Sends **raw image bytes only** (filenames stripped!) to `gemini-4-hydrogen` to sort photos into `ImagePart` slots, run OCR/hazard checks, and flag glare/blur/fingers.
     - **Stage B (Transcript):** Sends the diarized transcript + voice/email notes to `gemini-4-hydrogen` (`STAGE_B_USE_FAST_MODEL=true`) to extract timestamped claims and let **later verified measurements override earlier guesses**.
   - **Stage C — Parallel Per-Block Synthesis (`~37s`):** Splits checklist items by top-level block (PV, Heat Pump, Grid Registration) and runs `gemini-4-carbon` (`GEMINI_THINKING_BUDGET=1024`) concurrently with **full shared Stage A+B evidence**, detecting photo-vs.-speech conflicts, enforcing **100% zero-hallucination** (unobserved → `missing`), locking `Signature` as `needs_human`, and deduplicating flags.
   - **Stage D — Grounding, Visibility & Telemetry (`< 2s` cached):** Enriches flags concurrently via **Tavily**, runs the final deterministic `ConditionalAction` visibility pass, and logs metrics to **ClickHouse Cloud**.

---

## 3. Deep Dive: ClickHouse (First-Time Presenter Guide)

### What is ClickHouse (in 1 sentence)?
ClickHouse is a **column-oriented OLAP (analytical) database** — instead of storing data row-by-row like Postgres (great for updating one user's profile), it stores data **column-by-column**, which makes aggregating millions of telemetry events (averages, histograms, breakdowns by provider or hazard category) **orders of magnitude faster**.

### How We Implemented ClickHouse in Repilot
All ClickHouse logic lives in one clean adapter: `backend/src/resources/analytics/clickhouse_service.py`.

1. **Connection:** Uses the official Python SDK (`clickhouse-connect`) over TLS (`CLICKHOUSE_PORT=8443`, `secure=True`) using credentials from `backend/.env` (`CLICKHOUSE_HOST`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_DATABASE=repilot`).
2. **Two `MergeTree` Tables (Auto-Created on Startup):**
   - `MergeTree` is ClickHouse's core storage engine — optimized for high-throughput append-only inserts and fast sorted range scans (`ORDER BY (created_at, run_id)`).
   - **Table 1 — `visit_runs`:** Logs every analyzed site visit (`run_id`, `visit_id`, `total_duration_ms`, `photo_count`, `filled_count`, `missing_count`, `conflict_count`, `flag_count`, `average_confidence`, `primary_provider`, `fallback_used`, `flag_categories_json`).
   - **Table 2 — `eval_benchmarks`:** Logs every 4-scenario benchmark scorecard (`run_id`, `overall_field_accuracy`, `overall_slot_accuracy`, `overall_conflict_recall`, `overall_hazard_recall`, `overall_zero_hallucination_rate`, `scorecard_json`).
3. **Dual-Write Resilient Architecture (ClickHouse + Local JSONL Mirror):**
   - Every time a visit finishes (Stage D3) or a benchmark suite finishes (`eval_service.py`), Repilot writes to **ClickHouse Cloud** AND atomically appends to `backend/data/store/telemetry.jsonl`.
   - **Why?** If ClickHouse Cloud is ever unreachable or disabled locally, the site-visit analysis **never fails** and the **Evals & Telemetry** dashboard still works seamlessly.
4. **What Powers the Dashboard (`GET /api/v1/evals/telemetry`):**
   - Total analyzed runs, average pipeline latency, average model confidence, **Gemini vs. Nebius failover mix**, **confidence distribution histogram**, **top triggered hazard categories**, and the latest **benchmark scorecard**.

> **Judge Soundbite — *"Why ClickHouse instead of Postgres/SQLite?"***
> *"We keep operational visit state in our atomic `VisitStore`, and stream append-only pipeline runs and benchmark scorecards into ClickHouse `MergeTree` tables. At installer scale — tens of thousands of site visits across Europe — you want fast analytical rollups over latency, model failover rates, confidence drift, and recurring hazard types without slowing down the operational app."*

---

## 4. Every Other Technology (Implementation Cheat Sheet)

| Technology | Where It Lives | How We Implemented It |
| :--- | :--- | :--- |
| **Google Gemini 4** (`gemini-4-hydrogen` / `gemini-4-carbon`) | `backend/src/services/integrations/gemini_client.py`, `model_router.py` | Official `google-genai` SDK with strict Pydantic structured outputs (`response_schema`). Two-tier split: fast `gemini-4-hydrogen` for concurrent vision (Stage A) + transcript extraction (Stage B); `gemini-4-carbon` with `GEMINI_THINKING_BUDGET=1024` for parallel per-block synthesis (Stage C). |
| **Nebius Token Factory** (`nvidia/Nemotron-3.5-Super-VL` / `openai/gpt-oss-120b`) | `backend/src/services/integrations/nebius_client.py`, `model_router.py` | OpenAI-compatible HTTPS client wired as **automatic transparent failover**: if Gemini returns `429`, timeout, or `5xx`, `ModelRouter` retries on Nebius and tags `fallbackUsed: true` in `StageTrace` & ClickHouse. |
| **Gradium Voice AI** (STT + Streaming TTS) | `backend/src/services/integrations/gradium_service.py`, `voice_router.py` | Powers two flows: (1) **Dictate** (`POST /api/v1/voice/transcribe`) for hands-free consultation notes before analysis, and (2) **Voice Copilot** (`POST /api/v1/visits/{id}/voice-note`) for incremental spoken form updates + a spoken TTS briefing of remaining missing photos/fields. |
| **Tavily Search** | `backend/src/services/integrations/tavily_service.py` | Stage D1 deduplicates regulatory topics and runs concurrent `asyncio.gather` searches for German norms (**TRGS 519**, **VDE-AR-N 4100**, **TA Lärm**, **§ 14a EnWG**, **R290**), persisting live citations to `tavily_cache.json` (`< 5 ms` repeat hits) with curated offline fallbacks. |
| **Aikido Security** | `backend/src/utils/validators.py`, `secure_file_io.py`, `.github/workflows/ci.yml` | Magic-byte MIME checks (never trusting headers/extensions), path-confined atomic file I/O (`Path.resolve().is_relative_to`), SlowAPI rate limits, `extra="forbid"` schemas, `persist-credentials: false` in GitHub Actions, all CVEs patched → **0 open Aikido findings**. |

---

## 5. Top 4 Judge Q&A Soundbites

1. **"Why a 4-stage pipeline instead of one giant multimodal prompt?"**
   *Separating pixel-only Vision (Stage A) from Transcript (Stage B) before Synthesis (Stage C) lets us enforce pixel-only sorting (zero filename bias), track chronological self-corrections cleanly, run blocks in parallel (**3× faster**), and inspect every stage's latency, provider, and JSON contract in **Pipeline Trace**.*
2. **"How do you prevent hallucinations?"**
   *Three layers: (1) strict evidence-grounding rules requiring every filled field to cite a `photoId` or `claimId`, (2) deterministic post-processing that resets ungrounded fields to `missing` and locks `Signature` items as `needs_human`, and (3) our 4-scenario benchmark suite proving **100.0% Zero-Hallucination Rate**.*
3. **"What if the consultant is in a concrete German cellar with no signal?"**
   *The frontend has a **Cellar Offline-Queue** (`frontend/src/utils/offlineQueue.ts`) that buffers photos and voice notes locally whenever `navigator.onLine` drops (or Offline Cellar mode is toggled) and auto-flushes them the moment connectivity returns.*
4. **"How fast is it in real life?"**
   *We profiled our own ClickHouse telemetry, saw Stages B & C were 95% of latency, and applied 5 optimizations (async `202` polling, parallel benchmarks, concurrent disk-cached Tavily, fast-tier Stage B, and parallel per-block Stage C with a `1024`-token thinking budget) — cutting per-visit time **3×** (`~54.4s`) and the full 4-scenario benchmark suite from `201.6s` → **`62.2s`** while passing a strict `≤ 3%` quality gate.*
