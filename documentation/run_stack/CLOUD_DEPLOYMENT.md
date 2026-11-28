# Cloud Deployment Guide (Vercel, Render, Railway & Docker)

Repilot uses a clean **decoupled SPA + REST API** architecture so the frontend can be deployed to any global edge CDN (**Vercel**, **Netlify**, **Cloudflare Pages**) while the Python FastAPI backend runs on any container or Python PaaS (**Render**, **Railway**, **Fly.io**).

```mermaid
flowchart LR
    User["Consultant Mobile / Planner Browser"] -->|"HTTPS"| FE["Frontend Static SPA (Vercel / Netlify)"]
    FE -->|"HTTPS + CORS (VITE_API_BASE_URL)"| BE["FastAPI Backend (Render / Railway / Fly.io)"]
    BE -->|"HTTPS"| AI["Gemini 2.5 + Nebius Failover"]
    BE -->|"HTTPS / WS"| Partners["Gradium Voice + Tavily Search"]
    BE -->|"HTTPS :8443"| CH["ClickHouse Cloud"]
```

---

## 1. Deploy the Backend First (Render or Railway)

Repilot includes ready-to-use platform configs at the repository root:
- **`render.yaml`** (Render Blueprint — auto-configures build/start commands, Python `3.12.5`, healthcheck `/`, and env var keys)
- **`railway.json`** (Railway config-as-code — auto-configures Nixpacks build, `--proxy-headers`, and healthcheck `/`)
- **`frontend/vercel.json`** (Vercel SPA rewrites, Vite build settings, and security headers)

Deploy the FastAPI backend first so you have its public HTTPS URL (e.g. `https://repilot-api.onrender.com`) ready for the frontend's `VITE_API_BASE_URL`.

> **Important Repository-Root Tip:** Always configure the backend service with **Root Directory = `.` (repository root)** rather than `backend/`. That keeps `documentation/challenge/images/` accessible on disk so all 1-click Demo Presets and the 4-scenario Synthetic Benchmark Suite work out of the box in production.

### Option A — Deploy Backend on Render

1. Go to [dashboard.render.com](https://dashboard.render.com) -> **New +** -> **Web Service** -> connect your GitHub repository (`repilot`).
2. Configure the service settings:
   - **Runtime:** `Python 3` (set `PYTHON_VERSION=3.12.5` in Environment Variables)
   - **Root Directory:** *(leave blank / repo root)*
   - **Build Command:**
     ```bash
     pip install -r backend/requirements.txt
     ```
   - **Start Command:**
     ```bash
     uvicorn main:app --app-dir backend --host 0.0.0.0 --port $PORT
     ```
   - **Health Check Path:** `/`
3. Add **Environment Variables** in Render (copy keys from `backend/.env.example`):
   - `PYTHON_VERSION=3.12.5`
   - `GEMINI_API_KEY=<your-key>`
   - `GEMINI_FAST_MODEL=gemini-2.5-flash`
   - `GEMINI_REASONING_MODEL=gemini-2.5-pro`
   - `NEBIUS_API_KEY=<your-key>` *(optional failover)*
   - `NEBIUS_BASE_URL=https://api.studio.nebius.com/v1`
   - `NEBIUS_VLM_MODEL=Qwen/Qwen2.5-VL-72B-Instruct`
   - `NEBIUS_LLM_MODEL=meta-llama/Llama-3.3-70B-Instruct`
   - `GRADIUM_API_KEY=<your-key>` *(optional live STT/TTS)*
   - `GRADIUM_VOICE_ID=default`
   - `TAVILY_API_KEY=<your-key>` *(optional live regulatory citations)*
   - `CLICKHOUSE_ENABLED=true` *(or `false` for local JSONL fallback)*
   - `CLICKHOUSE_HOST=<your-service>.clickhouse.cloud`
   - `CLICKHOUSE_PORT=8443`
   - `CLICKHOUSE_USER=default`
   - `CLICKHOUSE_PASSWORD=<your-password>`
   - `CLICKHOUSE_DATABASE=default`
   - `ALLOWED_ORIGINS=https://<your-vercel-app>.vercel.app,http://localhost:5173`
   - `LOG_LEVEL=info`
4. Click **Create Web Service**. Once live, verify `GET https://<your-render-service>.onrender.com/` returns `"status": "ok"`.

*(Optional Persistence: Attach a Render Persistent Disk mounted at `/opt/render/project/src/backend/data` if you want uploaded photos and JSON visit sessions to survive container restarts.)*

---

### Option B — Deploy Backend on Railway

1. Go to [railway.app](https://railway.app) -> **New Project** -> **Deploy from GitHub Repo** -> select `repilot`.
2. In **Settings -> Service**:
   - **Root Directory:** `/` (repo root)
   - **Custom Build Command:**
     ```bash
     pip install -r backend/requirements.txt
     ```
   - **Custom Start Command:**
     ```bash
     uvicorn main:app --app-dir backend --host 0.0.0.0 --port $PORT
     ```
   - **Healthcheck Path:** `/`
3. Under **Variables**, add the exact same backend environment variables listed in Option A (including `ALLOWED_ORIGINS` pointing to your Vercel URL).
4. Under **Settings -> Networking**, click **Generate Domain** to get `https://<your-app>.up.railway.app`.

---

### Option C — Deploy Backend via Docker (Fly.io / Cloud Run / VPS)

Repilot includes a non-root multi-stage `backend/DOCKERFILE` (`python:3.12-slim`) with a built-in `HEALTHCHECK`:

```bash
# Build & run locally to verify container
docker build -f backend/DOCKERFILE -t repilot-api:latest backend
docker run --rm -p 8000:8000 --env-file backend/.env repilot-api:latest
```

When deploying to **Google Cloud Run** or **Fly.io**, set `SERVER_PORT=8000` (or match the platform's `PORT`) and pass all secrets via the platform's Secret Manager—never bake `.env` into the container image.

---

## 2. Deploy the Frontend (Vercel)

1. Go to [vercel.com/new](https://vercel.com/new) and import your `repilot` GitHub repository.
2. Configure **Project Settings**:
   - **Framework Preset:** `Vite`
   - **Root Directory:** `frontend`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Add **Environment Variable**:
   - **Key:** `VITE_API_BASE_URL`
   - **Value:** `https://<your-backend-domain>` *(e.g. `https://repilot-api.onrender.com` — **no trailing slash**)*
   - **Security Rule:** Do **NOT** add `GEMINI_API_KEY`, `GRADIUM_API_KEY`, `TAVILY_API_KEY`, or `CLICKHOUSE_PASSWORD` to Vercel. All secrets stay strictly on the backend.
4. Click **Deploy**.
5. Copy your live Vercel URL (e.g. `https://repilot.vercel.app`), return to **Render / Railway**, and update `ALLOWED_ORIGINS` to include that exact origin (no trailing slash), then redeploy/restart the backend.

### Alternative Static Hosts (Netlify / Cloudflare Pages)

| Setting | Value |
| :--- | :--- |
| **Base / Root Directory** | `frontend` |
| **Build Command** | `npm run build` |
| **Publish / Output Directory** | `dist` |
| **Node Version** | `22` |
| **Environment Variable** | `VITE_API_BASE_URL=https://<your-backend-domain>` |

---

## 3. Post-Deployment Production Verification

Run these quick checks after both frontend and backend are live:

1. **Backend Health:**
   ```bash
   curl https://<your-backend-domain>/
   ```
   Confirm `"status": "ok"` and your expected partner flags are `true`.
2. **Presets Endpoint:**
   ```bash
   curl https://<your-backend-domain>/api/v1/presets
   ```
   Confirm the built-in site-visit presets return HTTP `200`.
3. **CORS & Browser End-to-End Check:**
   - Open `https://<your-vercel-app>.vercel.app`.
   - Confirm the top header shows green partner health pills and zero CORS errors in DevTools Console.
   - Load a 1-click preset, run **Analyze Visit**, and confirm photos render cleanly from `/api/v1/visits/{id}/photos/{photo_id}`.
4. **ClickHouse Cloud Verification (if enabled):**
   - Switch to **Evals & Telemetry** -> click **Run Benchmark Suite** -> confirm the ClickHouse badge displays **ClickHouse Cloud Connected** and telemetry aggregates update.
