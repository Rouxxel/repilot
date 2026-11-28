# Tech Stack & Verification Commands

## 1. Stack & Key Dependencies
- **Language / Runtime:**
  - **Backend:** Python `3.12+` (`3.12.5` verified locally)
  - **Frontend:** TypeScript `5.x` on Node.js `22.x` (`v22.15.0` & `npm 11.6.2` verified locally)
- **Framework & Libraries:**
  - **Backend Core (`backend/requirements.txt`):** `fastapi`, `uvicorn`, `pydantic>=2.11`, `python-multipart` (photo/audio uploads), `python-dotenv`, `slowapi` (rate limiting), `pillow` (image validation/thumbnails), `httpx`
  - **AI & Partner Integrations:**
    - `google-genai` — Primary multimodal provider: configurable two-tier routing (`GEMINI_FAST_MODEL` for parallel per-photo vision/quality triage, `GEMINI_REASONING_MODEL` for transcript self-correction resolution & cross-modal conflict synthesis)
    - `openai` (or `httpx` against `https://api.studio.nebius.com/v1`) — **Nebius Token Factory** automatic fallback/secondary provider for NVIDIA VLM (`NEBIUS_VLM_MODEL`) & LLM (`NEBIUS_LLM_MODEL`) structured inference
    - `gradium` — Gradium Realtime Voice SDK (Semantic VAD STT for voice notes & spoken field corrections + ultra-low-latency streaming TTS gap briefings)
    - `tavily-python` — Tavily Search SDK for grounding technical/regulatory flags (TRGS 519, § 14a EnWG, TA Lärm, VDE-AR-N 4100)
    - `clickhouse-connect` — ClickHouse HTTP/Cloud analytics client (paired with zero-config local JSONL fallback when `CLICKHOUSE_ENABLED=false`)
  - **Backend Quality & Testing:** `pytest`, `pytest-asyncio`, `ruff`
  - **Frontend (`frontend/package.json`):** `react` (`^19.0.0`), `react-dom`, `vite` (`^6.0.0`), `@tailwindcss/vite` + `tailwindcss` (`^4.0.0`, mobile-first responsive layout), `lucide-react` (icons)
  - **Frontend Quality & Testing:** `typescript`, `vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`, `eslint`
- **Database / Infra:**
  - Local path-confined JSON store (`backend/data/store/`) + local file uploads (`backend/data/uploads/`) via hardened `secure_file_io.py` (Redis cache layer from starter template is removed)
  - **ClickHouse Cloud** (or self-hosted ClickHouse) via `clickhouse-connect` for pipeline telemetry & benchmark scorecards (`CLICKHOUSE_ENABLED=true`), with automatic local JSONL mirror (`backend/data/store/telemetry.jsonl`)
  - Multi-stage non-root Docker setup + least-privilege `ALLOWED_ORIGINS` CORS
  - **GitHub Actions CI** (`.github/workflows/ci.yml`) + **Aikido Security** repository scanning

## 2. Canonical CLI Commands
- **Install:**
  - Backend: `python -m pip install -r backend/requirements.txt`
  - Frontend: `npm --prefix frontend ci` (or `npm --prefix frontend install` when updating `package-lock.json`)
- **Build / Typecheck:**
  - Backend syntax/import check: `python -m compileall -q backend/src backend/main.py`
  - Frontend typecheck & production bundle: `npm --prefix frontend run build` (runs `tsc -b && vite build`)
- **Lint / Format:**
  - Backend: `python -m ruff check backend/src backend/tests backend/main.py`
  - Frontend: `npm --prefix frontend run lint`
- **Test (Single File/Slice):**
  - Backend: `python -m pytest backend/tests/<test_file>.py -q`
  - Frontend: `npm --prefix frontend exec -- vitest run src/__tests__/<test_file>.test.ts`
- **Test (Full Suite):**
  - Backend: `python -m pytest backend/tests -q`
  - Frontend: `npm --prefix frontend run test` (runs `vitest run`)
