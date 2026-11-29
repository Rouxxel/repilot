# REST API Specification & Partner Integrations

This document is the complete reference for the **Repilot FastAPI REST API (`/api/v1/*`)**, its multipart upload contracts, SlowAPI rate limits, HTTP error semantics, external partner SDK contracts, and offline fallback matrix.

---

## 1. API Conventions & Guardrails

- **Base URL (Local Dev):** `http://localhost:8000` (proxied automatically via Vite `/api` from `http://localhost:5173`).
- **Interactive OpenAPI Docs:** `GET /docs` (Swagger UI) and `GET /openapi.json`.
- **Strict Validation:** All Pydantic v2 request/response models enforce `ConfigDict(extra="forbid")` with camelCase JSON keys matching `frontend/src/types/visit.types.ts` 1:1.
- **CORS:** Restricted to the `ALLOWED_ORIGINS` allowlist (default `http://localhost:5173,http://127.0.0.1:5173`).
- **Rate Limiting:** Enforced per client IP via **SlowAPI** (`429 Too Many Requests` JSON error handler), configured centrally in `backend/src/core_specs/configuration/config_file.json`.
- **Upload Limits:** Max `20 MiB` (`20,971,520` bytes) per file, max `60` photos per visit, strict magic-byte MIME verification (`detect_magic_mime`), and dangerous extension rejection.

---

## 2. Endpoint Reference

### Health & Partner Readiness

| Method & Path | Rate Limit | Status Codes | Description |
| --- | --- | --- | --- |
| `GET /` | `60/minute` | `200`, `429` | Returns service health and boolean configuration readiness for `gemini`, `nebius`, `gradium`, `tavily`, and `clickhouse`. |
| `GET /favicon.ico` | Exempt | `200` | Serves the Repilot brand icon (`image/x-icon`, `Cache-Control: public, max-age=86400`) with a built-in ICO fallback for backend-only deployments. |

**Example Response (`200 OK`):**
```json
{
  "status": "ok",
  "service": "repilot-api",
  "version": "1.0.0",
  "integrations": {
    "gemini": true,
    "nebius": true,
    "gradium": true,
    "tavily": true,
    "clickhouse": false
  }
}
```

---

### Demo Presets & Site Visits (`/api/v1`)

| Method & Path | Rate Limit | Content-Type | Status Codes | Description |
| --- | --- | --- | --- | --- |
| `GET /api/v1/presets` | `60/minute` | `application/json` | `200`, `429` | Lists built-in 1-click demo presets (`VisitPresetSummary[]`) backed by verified challenge photos and transcripts. |
| `GET /api/v1/visits` | `60/minute` | `application/json` | `200`, `429` | Lists all persisted `VisitSession` objects ordered newest to oldest. |
| `POST /api/v1/visits` | `60/minute` | `application/json` | `201`, `404`, `422`, `429` | Creates a blank visit, a visit from a custom Reonic `Checklist` JSON, or a 1-click preset (`presetId`). |
| `GET /api/v1/visits/{visit_id}` | `60/minute` | `application/json` | `200`, `404`, `429` | Retrieves a single persisted `VisitSession`. |
| `DELETE /api/v1/visits/{visit_id}` | `60/minute` | `application/json` | `200`, `404`, `429` | Permanently deletes a persisted `VisitSession` and its path-confined uploaded photos, returning `{"deleted": true, "visitId": "..."}` or `404 Not Found`. |
| `POST /api/v1/visits/{visit_id}/photos` | `60/minute` | `multipart/form-data` | `200`, `400`, `404`, `429` | Uploads 1..N site-visit photos using multipart field **`files`**. Magic-byte validated for `image/jpeg`, `image/png`, `image/webp`. |
| `GET /api/v1/visits/{visit_id}/photos/{photo_id}` | `60/minute` | Binary image | `200`, `403`, `404`, `429` | Serves a stored or preset photo safely with strict directory confinement and magic-byte `Content-Type`. |
| `POST /api/v1/visits/{visit_id}/transcript` | `60/minute` | `application/json` | `200`, `404`, `422`, `429` | Attaches or replaces the diarized `MeetingTranscript` (`meetingName`, `segments[]`). |
| `POST /api/v1/visits/{visit_id}/analyze` | `15/minute` | `application/json` | `200`, `202`, `404`, `429`, `503` | Runs the full multi-stage pipeline (Stage 1 -> Parallel Stage A/B -> Parallel Per-Block Stage C -> Concurrent Cached Stage D Tavily + Visibility + ClickHouse). Supports optional `?async_mode=true` returning HTTP `202 Accepted` immediately with live `currentStage` updates persisted for polling, while defaulting to synchronous HTTP `200`. |
| `PATCH /api/v1/visits/{visit_id}/items/{item_id}` | `60/minute` | `application/json` | `200`, `400`, `404`, `422`, `429` | Manually overrides an item's `value` / `status` / `note` or resolves a conflict (`resolveRelatedFlags: true`), sets `userOverridden: true`, and re-evaluates `ConditionalAction` visibility. |

#### Key Request Schemas

- **`POST /api/v1/visits` (`CreateVisitRequest`):**
  ```json
  {
    "name": "Family Weber — Site Visit",
    "presetId": "preset-hp-pv-standard",
    "checklist": null
  }
  ```
- **`POST /api/v1/visits/{visit_id}/transcript` (`MeetingTranscript`):**
  ```json
  {
    "meetingName": "Site Visit — Family Weber",
    "segments": [
      { "timeSeconds": 18.0, "speaker": "Homeowner", "text": "We want 10 to 15 kWp of PV in 2 to 3 months." }
    ]
  }
  ```
- **`PATCH /api/v1/visits/{visit_id}/items/{item_id}` (`PatchItemRequest`):**
  ```json
  {
    "value": ["9bf40ee2-5231-49c2-af35-8b44eccbd5eb"],
    "status": "filled",
    "note": "Confirmed Warmwasserspeicher tank visually in cellar.",
    "resolveRelatedFlags": true
  }
  ```

---

### Voice Copilot (`/api/v1/visits/{visit_id}/voice-note`)

| Method & Path | Rate Limit | Content-Type | Status Codes | Description |
| --- | --- | --- | --- | --- |
| `POST /api/v1/visits/{visit_id}/voice-note` | `30/minute` | `multipart/form-data` | `200`, `400`, `404`, `429`, `503` | Accepts multipart **`audio`** (`audio/wav`, `audio/webm`, `audio/ogg`, `audio/mpeg`) and/or form field **`fallback_text`**. Runs Gradium STT -> spoken override parser -> `RefinementService` -> Gradium streaming TTS gap briefing. |

**Response Schema (`VoiceNoteResponse`):**
```json
{
  "transcriptText": "Set boiler doorway to 71 by 198 cm and mark meter cabinet replacement Yes.",
  "appliedUpdates": ["Cellar doorway dimensions", "Meter cabinet replacement required"],
  "briefingText": "Updated 2 items. Before leaving the site, please photograph the HAK and boiler Typenschild.",
  "audioBase64": "<base64-encoded-audio-or-null>",
  "audioMimeType": "audio/wav",
  "provider": "gradium",
  "visit": { "...": "Updated VisitSession" }
}
```

---

### Homeowner Follow-Up & Reply Ingestion

| Method & Path | Rate Limit | Content-Type | Status Codes | Description |
| --- | --- | --- | --- | --- |
| `POST /api/v1/visits/{visit_id}/followup-draft?language=en\|de` | `30/minute` | `application/json` | `200`, `404`, `429` | Generates a plain-language homeowner outreach email (`FollowupDraftResponse`: `subject`, `messageBody`, `missingItemIds[]`, `missingPhotoSlots[]`) covering all visible `missing` items and required photos. |
| `POST /api/v1/visits/{visit_id}/ingest-message` | `30/minute` | `application/json` | `200`, `400`, `404`, `422`, `429`, `503` | Ingests a homeowner reply (`IngestMessageRequest`: `sender`, `messageText`), appends a `SupplementalNote` (`kind: "email"`), and incrementally re-synthesizes affected checklist items and flags. |

---

### Synthetic Benchmarks & Telemetry (`/api/v1/evals`)

| Method & Path | Rate Limit | Content-Type | Status Codes | Description |
| --- | --- | --- | --- | --- |
| `GET /api/v1/evals/benchmarks` | `30/minute` | `application/json` | `200`, `429`, `500` | Lists the bundled ground-truth `BenchmarkCase[]` dataset (`backend/data/benchmarks/benchmark_visits.json`). |
| `POST /api/v1/evals/run` | `30/minute` | `application/json` | `200`, `429`, `500`, `503` | Executes the automated evaluation suite across all benchmark cases, persists the `BenchmarkScorecard` to ClickHouse + local JSONL, and returns detailed per-case scores. |
| `GET /api/v1/evals/telemetry` | `30/minute` | `application/json` | `200`, `429` | Returns `TelemetrySummaryResponse` (`clickhouseEnabled`, `clickhouseConnected`, `totalRuns`, `averageDurationMs`, `averageConfidence`, `providerBreakdown`, `flagCategoryBreakdown`, `recentRuns[]`, `latestScorecard`). |

---

## 3. Voice Copilot & Interactive Refinement Flow

![Repilot Voice Copilot & Refinement Sequence](../diagrams/voice_and_refinement.png)

```mermaid
sequenceDiagram
    autonumber
    participant C as "On-Site Consultant"
    participant UI as "Mobile WebApp (VoiceCopilotWidget / ItemCard)"
    participant API as "FastAPI (/voice-note & PATCH /items/{id})"
    participant GSTT as "Gradium STT"
    participant Parser as "Transcript Stage Spoken Override Parser"
    participant Ref as "Refinement Service"
    participant GTTS as "Gradium Streaming TTS"

    Note over C,GTTS: Flow 1 — Hands-Free On-Site Voice Note & Gap Briefing
    C->>UI: Hold-to-Speak ("Set boiler doorway to 71x198 cm, meter cabinet replacement Yes")
    UI->>API: POST /api/v1/visits/{id}/voice-note (audio/webm or audio/wav)
    API->>GSTT: Stream audio (Semantic VAD + energy-domain keyword boost)
    GSTT-->>API: Timestamped transcript text
    API->>Parser: Extract spoken field overrides & new measurements
    Parser-->>API: Structured SpokenOverride[] & VoiceNoteEvidence
    API->>Ref: Apply overrides (preserve userOverridden=True, resolve conflicts)
    Ref->>Ref: Re-evaluate ConditionalAction visibility & remaining critical gaps
    Ref-->>API: Updated VisitSession + critical gap summary (missing HAK & Typenschild)
    API->>GTTS: Synthesize concise hands-free gap briefing
    GTTS-->>API: Streaming TTS audio (base64 / audio stream)
    API-->>UI: Return updated VisitSession + TTS audio payload
    UI-->>C: Play audio ("Updated doorway. Please photograph HAK and boiler Typenschild.")

    Note over C,Ref: Flow 2 — Direct Touch Edit or 1-Tap Conflict Resolution
    C->>UI: Tap ItemCard to edit value or pick conflict option
    UI->>API: PATCH /api/v1/visits/{id}/items/{item_id}
    API->>Ref: Set userOverridden=True, resolve linked conflict flag, re-run ConditionalAction
    Ref-->>API: Updated VisitSession (item status, visibility & flags)
    API-->>UI: 200 OK (VisitSession JSON)
    UI-->>C: Instant checklist tree & flag badge update
```

---

## 4. External Partner SDK Contracts & Offline Fallback Matrix

Repilot is engineered so every partner integration delivers live production capability when configured while degrading cleanly without crashing in offline CI or keyless local demos:

| Partner | Backend Module | SDK & Auth Env Var | Live Behavior | Graceful Offline / Error Fallback |
| --- | --- | --- | --- | --- |
| **Google Gemini** | `gemini_client.py` + `model_router.py` | `google-genai` (`GEMINI_API_KEY`) | Primary two-tier inference: `gemini-4-hydrogen` (Stage A parallel vision) & `gemini-4-carbon` (Stage B/C reasoning). | On `429`/`5xx`/timeout or missing key, `model_router.py` automatically fails over to **Nebius Token Factory** and marks `fallbackUsed: true` in `StageTrace`. |
| **Nebius Token Factory** | `nebius_client.py` + `model_router.py` | `openai` / HTTPS (`NEBIUS_API_KEY`, `NEBIUS_BASE_URL`) | Secondary structured VLM (`nvidia/Nemotron-3.5-Super-VL`) & LLM (`openai/gpt-oss-120b`). | If both Gemini and Nebius are unconfigured, live `/analyze` returns `503 ModelUnavailableError`; `/evals/run` falls back to the deterministic offline evaluator. |
| **Gradium Voice AI** | `gradium_service.py` | `gradium` (`GRADIUM_API_KEY`, `GRADIUM_VOICE_ID`) | Low-latency STT with Semantic VAD for spoken notes/corrections + streaming TTS audio (`base64`) for gap briefings. | Accepts `fallback_text` directly (or returns text-only `briefingText` with `audioBase64: null` and `provider: "deterministic"`). |
| **Tavily Search** | `tavily_service.py` | `tavily-python` (`TAVILY_API_KEY`) | Live search grounding for TRGS 519, VDE-AR-N 4100, TA Lärm, and § 14a EnWG with in-memory query caching. | Serves curated, accurate German regulatory summaries from `backend/src/core_specs/data/domain_rules.json`. |
| **ClickHouse Cloud** | `clickhouse_service.py` | `clickhouse-connect` (`CLICKHOUSE_ENABLED=true`, `CLICKHOUSE_HOST/PORT/USER/PASSWORD/DATABASE`) | Auto-creates `visit_runs` & `eval_benchmarks` `MergeTree` tables over HTTPS (`8443`) and inserts every pipeline/eval run. | Every write is always mirrored to `backend/data/store/telemetry.jsonl` via `secure_file_io.py`; `/api/v1/evals/telemetry` seamlessly serves local aggregates when ClickHouse is disabled or unreachable. |
