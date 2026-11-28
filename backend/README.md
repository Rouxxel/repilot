# Repilot Backend — Reonic Site Visit Copilot

FastAPI backend powering **Repilot (Reonic Site Visit Copilot)** — a multi-stage multimodal pipeline for residential solar (PV), battery storage, and heat pump site visits.

## Core Capabilities

- **Two-Tier Multimodal Routing**: Google Gemini (`google-genai` fast vision + deep reasoning) with automatic failover to **Nebius Token Factory** OpenAI-compatible NVIDIA VLM/LLM endpoints.
- **Pixel-Only Vision & Quality Gate**: Concurrent photo slot sorting, nameplate/meter OCR, hazard inspection, and photo quality verification.
- **Chronological Transcript & Voice Copilot**: Resolves late self-corrections across meeting transcripts, follow-up messages, and **Gradium** STT/TTS voice notes.
- **Regulatory Grounding**: Enriches technical and safety flags (`TRGS 519`, `§ 14a EnWG`, `TA Lärm`, `VDE-AR-N 4100`) via **Tavily** search with curated local fallbacks in `src/core_specs/data/domain_rules.json`.
- **Telemetry & Evaluation**: Persists visit sessions atomically via `src/utils/secure_file_io.py` and exports pipeline/benchmark metrics to **ClickHouse** (`clickhouse-connect`) with a local JSONL mirror.

## Directory Layout

```text
backend/
├── main.py                                    # FastAPI entry point, CORS, SlowAPI limiter, lifespan
├── requirements.txt                           # UTF-8 Python runtime, partner SDK, lint & test packages
├── pyproject.toml                             # Pytest & Ruff configuration
├── DOCKERFILE                                 # Multi-stage non-root Python 3.12 container
├── docker-compose.yml                         # Container orchestration for Repilot API
├── .env.example                               # Safe environment variable placeholders
├── src/
│   ├── api_endpoints/
│   │   ├── root_endpoint.py                   # GET / health + partner integration readiness
│   │   └── routers/                           # /api/v1 routers (visits, voice, followup, evals)
│   ├── core_specs/
│   │   ├── configuration/
│   │   │   ├── config_file.json               # Route prefixes, rate limits, upload caps, model defaults
│   │   │   └── config_loader.py               # Path-safe loader for config_file.json
│   │   └── data/
│   │       ├── domain_rules.json              # Hazard heuristics & regulatory reference catalog
│   │       └── data_loader.py                 # Path-safe loader for domain_rules.json
│   ├── models/                                # Pydantic v2 contracts
│   ├── resources/                             # Atomic local store & ClickHouse analytics sink
│   └── utils/                                 # Path-confined file I/O, SlowAPI limiter, logger, validators
└── tests/                                     # Offline deterministic pytest suite
```

## Quick Start (From Repository Root)

1. **Install dependencies**:
   ```bash
   python -m pip install -r backend/requirements.txt
   ```

2. **Configure environment**:
   ```bash
   cp backend/.env.example backend/.env
   ```

3. **Run verification checks**:
   ```bash
   python -m compileall -q backend/src backend/main.py
   python -m ruff check backend/src backend/tests backend/main.py
   python -m pytest backend/tests -q
   ```

4. **Start the development server**:
   ```bash
   uvicorn main:app --app-dir backend --host 0.0.0.0 --port 8000 --reload
   ```

## Health & Readiness Endpoint

- `GET /` — Returns `{"status": "ok", "service": "repilot-api", "version": "1.0.0", "integrations": {"gemini": bool, "nebius": bool, "gradium": bool, "tavily": bool, "clickhouse": bool}}`.
- Interactive OpenAPI docs: `http://localhost:8000/docs`
