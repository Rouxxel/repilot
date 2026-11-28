# Running Repilot Locally (Backend & Frontend)

This guide explains how to install dependencies, configure environment variables, and start both the **FastAPI backend** and the **mobile-first React/Vite frontend** on Windows, macOS, or Linux.

---

## 1. Prerequisites

| Tool | Minimum Version | Check Command |
| :--- | :--- | :--- |
| **Python** | `3.12+` | `python --version` |
| **Node.js** | `22.x` | `node --version` |
| **npm** | `10+` | `npm --version` |
| **Docker** *(optional)* | `24+` | `docker --version` |

---

## 2. Clone & Install Dependencies

From the repository root (`repilot/`):

```bash
# 1. Install Python backend dependencies
python -m pip install -r backend/requirements.txt

# 2. Install React/Vite frontend dependencies
npm --prefix frontend ci
```

> **Tip (Python Virtual Environment):** Using a virtual environment is recommended:
> - **Windows PowerShell:** `python -m venv .venv; .\.venv\Scripts\Activate.ps1; python -m pip install -r backend/requirements.txt`
> - **macOS / Linux:** `python3 -m venv .venv && source .venv/bin/activate && pip install -r backend/requirements.txt`

---

## 3. Configure Environment Variables

Copy the template files (never commit real `.env` files):

```powershell
# Windows PowerShell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

```bash
# macOS / Linux
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

### Backend (`backend/.env`)

Open `backend/.env` and fill in your credentials. **Every partner integration degrades gracefully if unset**, so you can start testing immediately even with only `GEMINI_API_KEY` (or `NEBIUS_API_KEY`):

| Key | Purpose | If Left Unset |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | Primary multimodal AI (`gemini-4-hydrogen` + `gemini-4-carbon`) | Automatically fails over to Nebius Token Factory |
| `NEBIUS_API_KEY` | Automatic failover VLM/LLM (`Nemotron-3.5-Super-VL` + `gpt-oss-120b`) | Failover disabled; Gemini used directly |
| `GRADIUM_API_KEY` | Live STT voice notes + streaming TTS gap briefings | Falls back to `fallback_text` command parsing & text-only briefing |
| `TAVILY_API_KEY` | Live German regulatory search (`TRGS 519`, `VDE-AR-N 4100`, `TA Lärm`, `§ 14a EnWG`) | Uses curated regulatory citations in `backend/src/config/domain_rules.json` |
| `CLICKHOUSE_ENABLED` | Set `true` + `CLICKHOUSE_HOST` / `PORT=8443` / `USER` / `PASSWORD` for ClickHouse Cloud | Mirrors all telemetry & benchmark scorecards to `backend/data/store/telemetry.jsonl` |
| `ALLOWED_ORIGINS` | Comma-separated CORS allowlist (default `http://localhost:5173,http://127.0.0.1:5173`) | Allows local Vite dev server by default |

### Frontend (`frontend/.env`, Optional)

Leave `VITE_API_BASE_URL=` **empty** for local development. Vite's dev proxy automatically forwards `/api/*` requests to `http://localhost:8000`. **Never put secret API keys in `frontend/.env`.**

---

## 4. Start the Backend (FastAPI)

Run from the **repository root** so the backend can serve built-in demo presets and benchmark images from `documentation/challenge/images/`:

```bash
uvicorn main:app --app-dir backend --reload --port 8000
```

- **API Base URL:** `http://localhost:8000`
- **Interactive Swagger Docs:** `http://localhost:8000/docs`
- **Health & Partner Readiness Check:**
  ```bash
  curl http://localhost:8000/
  ```
  You should see `"status": "ok"` along with boolean readiness flags for `gemini`, `nebius`, `gradium`, `tavily`, and `clickhouse`.

### Alternative: Run Backend via Docker Compose

```bash
docker compose -f backend/docker-compose.yml up --build
```

> **Note:** `backend/docker-compose.yml` builds from `backend/DOCKERFILE` using `backend/` as context. For full demo presets & benchmark image access inside Docker, run the native `uvicorn` command above or mount `../documentation/challenge:/app/documentation/challenge:ro`.

---

## 5. Start the Frontend (React 19 + Vite 6)

Open a **second terminal** in the repository root:

```bash
npm --prefix frontend run dev
```

- **Local WebApp URL:** `http://localhost:5173`
- **Mobile-First Field View:** Open Chrome/Edge DevTools (`F12`) -> Toggle Device Toolbar (`Ctrl+Shift+M`) -> select `iPhone 14 Pro (390×844)` to experience the thumb-friendly mobile bottom action bar, or view full-width desktop (`>= 1024px`) for the split-pane Planner & Inspector layout.

### Production Build Preview (Optional)

```bash
npm --prefix frontend run build
npm --prefix frontend run preview
```

---

## 6. Local Troubleshooting

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| `CORS policy` error in browser | Frontend origin not in `ALLOWED_ORIGINS` | Add your frontend URL (e.g. `http://localhost:5173`) to `ALLOWED_ORIGINS` in `backend/.env` and restart Uvicorn. |
| `Address already in use` on port `8000` | Another process is bound to `8000` | Stop the existing process or pass `--port 8001` and update `frontend/vite.config.ts` / `VITE_API_BASE_URL`. |
| `ClickHouse` badge shows Local JSONL | `CLICKHOUSE_ENABLED=false` or port/host mismatch | Set `CLICKHOUSE_ENABLED=true`, `CLICKHOUSE_PORT=8443`, and use your ClickHouse Cloud HTTPS hostname (`*.clickhouse.cloud`). |
| Voice button returns text-only briefing | `GRADIUM_API_KEY` is unset | Expected graceful fallback; add a valid `GRADIUM_API_KEY` in `backend/.env` to enable live audio STT/TTS. |
