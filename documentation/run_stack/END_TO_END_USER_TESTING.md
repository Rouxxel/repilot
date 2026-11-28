# End-to-End User Testing Playbook

Use this walkthrough to test the **entire Repilot system end to end as a real user** (on-site energy consultant on mobile + back-office planner on desktop), verifying every core workflow, partner integration, guardrail, and edge case.

---

## 0. Start the Stack

Before testing, start both servers locally (see [LOCAL_RUN_GUIDE.md](LOCAL_RUN_GUIDE.md)) or open your deployed URLs:

```bash
# Terminal 1 — Backend
uvicorn main:app --app-dir backend --reload --port 8000

# Terminal 2 — Frontend
npm --prefix frontend run dev
```

Open **`http://localhost:5173`** in your browser.

---

## Phase 1 — Startup Health & Partner Readiness

1. Inspect the **top navigation bar** of Repilot.
2. **Expected:**
   - Partner readiness pills appear (`Gemini`, `Nebius`, `Gradium`, `Tavily`, `ClickHouse`). Active keys show green/ready; unset keys show graceful fallback status without crashing the UI.
   - The **Visit Setup Panel** loads automatically with the bundled **1-Click Demo Presets** cards.

---

## Phase 2 — Load a 1-Click Preset & Run Full Multimodal Analysis

1. Select a bundled **Demo Visit Preset** (e.g., *Preset 1: Legacy Meter Cabinet & Heating Conflict*) and click **Load & Analyze Visit**.
2. **Expected:**
   - An animated multi-stage progress indicator runs while `POST /api/v1/visits/{id}/analyze` executes Stage 1 -> Stage A (Vision) + Stage B (Transcript) -> Stage C (Cross-Modal Synthesis) -> Stage D (Tavily + Telemetry).
   - Once finished, the workspace opens the **Reonic Color-Coded Checklist Tree** (`ChecklistTreeView`) alongside the **Flags & Evidence Sidebar**.

### Optional: Test Custom Upload Flow
1. Click **New Visit / Presets** -> choose **Custom Upload**.
2. Upload 3–5 unsorted JPEGs from `documentation/challenge/images/images1/` (notice their hash filenames like `Gemini_Generated_Image_1l7ird1l7ird1l7i.jpeg` carry zero semantic hints).
3. Upload `documentation/challenge/images/image_jsons/transcript-1.json` (or paste raw conversation text).
4. Optionally upload `documentation/challenge/images/image_jsons/checklist.example.en.json` to prove generic schema support.
5. Click **Create & Analyze Visit** and confirm photos are sorted purely by pixel content into exact `ImagePart` slots.

---

## Phase 3 — Checklist Tree, Pixel-Only Photo Sorting & Photo Quality Gate

1. Scroll through the color-coded blocks and segments in `ChecklistTreeView`.
2. Test the **status filter pills** (`All`, `Conflicts`, `Missing`, `Filled`) and verify the visible items filter immediately.
3. Expand an `Image` item (e.g., *Open meter cabinet* or *Roof overview*):
   - **Expected:** Sorted photo thumbnails appear inside their matching `ImagePart` dropzones respecting `maxAttachments`.
   - Photos with glare, poor lighting, or fingers in frame (such as `Gemini_Generated_Image_fyapcnfyapcnfyap.jpeg`) display a **Quality Warning** badge, and the corresponding `Photo quality check` checkbox parts remain unchecked.
4. Scroll to the **Signature** item:
   - **Expected:** Strictly read-only, badged `needs_human` with **"Human signature required — never AI-filled"** and zero AI-generated value.

---

## Phase 4 — Clickable Evidence, 1-Tap Conflict Resolution & `ConditionalAction`

1. Click any **Conflict** filter pill (or click **Jump to Item** on a conflict flag in the Flags sidebar).
2. Click an evidence chip (`Photo` or `Transcript @ mm:ss`):
   - **Expected:** `EvidenceModal` opens showing the full-resolution site photo (with extracted visual facts & quality report) alongside the scrollable `MeetingTranscript` scrolled directly to the cited timestamped segment.
3. Close the modal and click a **1-tap conflict resolution button** (e.g., **Use Photo Evidence**):
   - **Expected:** `PATCH /api/v1/visits/{id}/items/{itemId}` fires, the item switches to `filled` with a **`User Overridden`** badge, and the matching conflict flag marks as **Resolved**.
4. Toggle a `Radio` or `Checkbox` item that controls conditional follow-up fields (e.g., *Meter cabinet replacement: Yes/No* or *Roof covering*):
   - **Expected:** Dependent items/segments dynamically **show or hide** immediately via `conditionalEngine.ts`.

---

## Phase 5 — 6-Pillar Hazards & Live Tavily Regulatory Grounding

1. Open the **Flags & Evidence Sidebar** (sticky right column on desktop, bottom sheet on mobile).
2. **Expected:**
   - Flags are sorted by severity (`High` -> `Medium` -> `Low`) and tagged by domain pillar.
   - High/medium regulatory flags (**VDE-AR-N 4100** porcelain screw-fuse `Zählerschrank`, **TRGS 519** `Welleternit` asbestos suspicion, **TA Lärm** `< 5 m` neighbor setback) display attached **Tavily regulatory citation cards** with clickable external source links (or curated `domain_rules.json` citations when offline).
   - Missing mandatory photos (`Hausanschlusskasten` / `HAK`, boiler `Typenschild`) appear as `missing` flags—never hallucinated.

---

## Phase 6 — Hands-Free Voice Copilot (Gradium STT + Streaming TTS)

1. Open the **Voice Copilot Widget** (sticky bottom bar on mobile or right panel on desktop).
2. **Test A — Live Microphone (if `GRADIUM_API_KEY` is set):**
   - Hold/tap **Record Voice Note**, speak:
     > *"Set cellar doorway width to 71 by 198 centimeters and confirm meter cabinet replacement is Yes."*
   - Release to submit `POST /api/v1/visits/{id}/voice-note`.
3. **Test B — Quick Text Command Fallback (works with or without mic):**
   - Enter the same command into the quick text box and click **Send Command**.
4. **Expected:**
   - The transcript and updated item IDs appear immediately in the widget and reflect in `ChecklistTreeView`.
   - The **Gradium Streaming TTS** audio player plays (or displays in text-only fallback mode) a concise spoken gap briefing reminding the consultant to capture any remaining missing mandatory photos (`HAK`, `Typenschild`).

---

## Phase 7 — Homeowner Follow-Up Draft & Email Reply Ingestion

1. Open the **Follow-Up Drawer** (`Follow-Up` button).
2. Click **Generate Follow-Up Draft** (`POST /api/v1/visits/{id}/followup-draft`):
   - **Expected:** A plain-English homeowner message is generated listing every remaining missing required item, missing mandatory photo, and blurry retake photo, with a 1-click **Copy** button.
3. Paste a simulated homeowner reply into **Ingest Homeowner Reply / Email**, e.g.:
   > *"Hi! Our annual electricity usage is 4,800 kWh and our gas boiler is a Viessmann Vitodens 200 from 2014."*
4. Click **Ingest Reply** (`POST /api/v1/visits/{id}/ingest-message`):
   - **Expected:** Missing fields are updated with email evidence while previously `User Overridden` fields remain untouched.

---

## Phase 8 — Pipeline Trace Inspector & Synthetic Benchmarks (`EvalDashboard`)

1. Switch to the **Pipeline Trace** tab (`PipelineTracePanel`):
   - **Expected:** Every executed stage (`checklist_index` -> `vision_quality` -> `transcript_extraction` -> `cross_modal_synthesis` -> `regulatory_grounding`) is listed with its active provider/model badge (`gemini-2.5-flash`, `gemini-2.5-pro`, or `Nebius` failover), millisecond latency bar, and expandable structured intermediate JSON.
2. Switch to the **Evals & Telemetry** tab (`EvalDashboard`):
   - Confirm the **4 Signature Reonic Judging Scenarios** are listed.
   - Click **Run Benchmark Suite** (`POST /api/v1/evals/run`).
   - **Expected:** KPI cards populate (**Field Accuracy**, **Image Slot Precision/Recall**, **Conflict Recall**, **Hazard Recall**, **Zero-Hallucination Rate**), per-case rows expand to show expected-vs-predicted item diffs, and the **ClickHouse / Local Telemetry** panel shows stage latency bars, provider share, confidence histogram, and ClickHouse connection status.

---

## Phase 9 — Security & Mobile Ergonomics Checks

### Security Negative Tests (Aikido Guardrails)
1. **Spoofed File Upload:** Rename a plain `.txt` file to `fake_roof.jpg` and upload it via the photo picker (or `curl -F "files=@fake_roof.jpg" http://localhost:8000/api/v1/visits/<id>/photos`).
   - **Expected:** Rejected with **HTTP `400`** by magic-byte inspection (`validators.py`).
2. **Unknown Visit ID:** Request `GET http://localhost:8000/api/v1/visits/does-not-exist`.
   - **Expected:** Clean **HTTP `404`**.
3. **Signature Immutability:** Attempt `PATCH /api/v1/visits/<id>/items/<signature-item-id>` with a value.
   - **Expected:** Rejected with **HTTP `400`** (human signatures can never be overwritten via AI/patch).

### Mobile Field Ergonomics (`375×844` Viewport)
1. Open browser DevTools -> Device Toolbar -> `375×844`.
2. Confirm there is **no horizontal overflow**, all touch targets (`Radio`, `Checkbox`, conflict buttons) are comfortably tappable, and the **5-action bottom bar** (`Add Photo`, `Voice`, `Flags` with badge, `Follow-Up`, `Trace`) stays fixed at the bottom.

---

## Phase 10 — Automated Full-Stack Verification Commands

To run all 128 automated backend + frontend tests and linters in one pass:

```powershell
# Windows PowerShell
python -m compileall -q backend/src backend/tests backend/main.py; if ($LASTEXITCODE -eq 0) { python -m ruff check backend/src backend/tests backend/main.py }; if ($LASTEXITCODE -eq 0) { python -m pytest backend/tests -q }; if ($LASTEXITCODE -eq 0) { npm --prefix frontend run lint }; if ($LASTEXITCODE -eq 0) { npm --prefix frontend run test }; if ($LASTEXITCODE -eq 0) { npm --prefix frontend run build }
```

```bash
# macOS / Linux
python -m compileall -q backend/src backend/tests backend/main.py \
  && python -m ruff check backend/src backend/tests backend/main.py \
  && python -m pytest backend/tests -q \
  && npm --prefix frontend run lint \
  && npm --prefix frontend run test \
  && npm --prefix frontend run build
```
