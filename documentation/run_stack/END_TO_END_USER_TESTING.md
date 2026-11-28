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

## Phase 1 — Product Landing Page (`#home`), Startup Health & Partner Readiness

1. Open `http://localhost:5173` and verify the **Overview (`#home`) Product Landing Page** renders with the clean-energy Reonic-aligned + restrained Frutiger Eco visual identity, transparent Repilot brand logo, and clean browser tab favicon (`GET /favicon.ico` returns `200 OK` `image/x-icon` with zero `404` console noise).
2. Inspect the **top navigation bar** of Repilot.
3. **Expected:**
   - Partner readiness pills appear (`Gemini`, `Nebius`, `Gradium`, `Tavily`, `ClickHouse`). Active keys show green/ready; unset keys show graceful fallback status without crashing the UI.
   - Clicking **Launch Copilot** navigates directly to the **Visit Setup Panel** with the bundled **1-Click Demo Presets** and **Global Installer Templates**.

---

## Phase 2 — Load a 1-Click Preset, Global Installer Templates & Full Multimodal Analysis

1. Select a bundled **Demo Visit Preset** (e.g., *Preset 1: Legacy Meter Cabinet & Heating Conflict*) and click **Load & Analyze Visit**.
2. **Expected:**
   - An animated multi-stage progress indicator runs while `POST /api/v1/visits/{id}/analyze` executes Stage 1 -> Stage A (Vision) + Stage B (Transcript) -> Stage C (Cross-Modal Synthesis) -> Stage D (Tavily + Telemetry).
   - Once finished, the workspace opens the **Pre-Proposal Technical Readiness Gate**, the **Color-Coded Checklist Tree** (`ChecklistTreeView`), and the fixed, collapsible desktop **Flags & Evidence Inspector**.

### Optional: Test Global Installer Templates & Custom Upload Flow
1. Click **New Visit / Presets** and test the **Global Installer Template Switcher**:
   - Switch to **LATAM Solar + Wallbox** or **Commercial PV + BESS** (alongside the DACH default) and create a visit to confirm zero-hardcode rendering of non-DACH blocks, segments, and `ConditionalAction` rules.
2. Choose **Custom Upload**:
   - Upload 3–5 unsorted JPEGs from `documentation/challenge/images/images1/` (their hash filenames carry zero semantic hints).
   - Upload `documentation/challenge/images/image_jsons/transcript-1.json` (or paste raw conversation text).
   - Optionally upload `documentation/challenge/images/image_jsons/checklist.example.en.json` to prove generic schema support.
   - Click **Create & Analyze Visit** and confirm photos are sorted purely by pixel content into exact `ImagePart` slots.

---

## Phase 2B — Dedicated Past Inspections Tab (Search, Reopen & Delete)

1. Switch to the **Past Inspections** tab (`GET /api/v1/visits`).
2. **Expected:**
   - Previously created visits appear newest-first with status, filled/missing counts, and unresolved flag badges.
   - Typing in the **Search** input filters visits by name or ID in real time.
   - Clicking **Open** reloads the full `VisitSession` (`GET /api/v1/visits/{id}`) into the active workspace.
   - Clicking **Delete** shows an inline confirmation; confirming calls `DELETE /api/v1/visits/{id}` (`200 OK` `{"deleted": true, "visitId": "..."}`) and removes the visit cleanly from the list.

---

## Phase 3 — Checklist Tree, Pixel-Only Photo Sorting, Auto-Growing Freetext & Photo Quality Gate

1. Scroll through the color-coded blocks and segments in `ChecklistTreeView`.
2. Verify all domain/category/status tags render as **human-readable formatted labels** (no raw snake_case identifiers) and confirm `Freetext` textareas **auto-grow** vertically as multi-line notes are typed.
3. Test the **status filter pills** (`All`, `Conflicts`, `Missing`, `Filled`) and verify the visible items filter immediately.
4. Expand an `Image` item (e.g., *Open meter cabinet* or *Roof overview*):
   - **Expected:** Sorted photo thumbnails appear inside their matching `ImagePart` dropzones respecting `maxAttachments`.
   - Photos with glare, poor lighting, or fingers in frame (such as `Gemini_Generated_Image_fyapcnfyapcnfyap.jpeg`) display a **Quality Warning** badge, and the corresponding `Photo quality check` checkbox parts remain unchecked.
5. Scroll to the **Signature** item:
   - **Expected:** Strictly read-only, badged `needs_human` with **"Human signature required — never AI-filled"** and zero AI-generated value.

---

## Phase 4 — Pre-Proposal Readiness Gate, 1-Tap Conflict Resolution, `ConditionalAction` & Export Checklist JSON

1. Inspect the **Pre-Proposal Technical Readiness Gate** banner above the checklist tree:
   - **Expected:** Displays `Blocked for Proposal` (when high flags or conflicts exist), `Needs Evidence` (when missing/human items remain), or `Ready for Quote`, together with readiness `%` and estimated planning minutes saved.
2. Click any **Conflict** filter pill (or click **Jump to Item** on a conflict flag in the Flags Inspector).
3. Click an evidence chip (`Photo` or `Transcript @ mm:ss`):
   - **Expected:** `EvidenceModal` opens showing the full-resolution site photo (with extracted visual facts & quality report) alongside the scrollable `MeetingTranscript` scrolled directly to the cited timestamped segment.
4. Close the modal and click a **1-tap conflict resolution button** (e.g., **Use Photo Evidence**):
   - **Expected:** `PATCH /api/v1/visits/{id}/items/{itemId}` fires, the item switches to `filled` with a **`User Overridden`** badge, the matching conflict flag marks as **Resolved**, and the **Pre-Proposal Readiness Gate** recalculates immediately.
5. Toggle a `Radio` or `Checkbox` item that controls conditional follow-up fields (e.g., *Meter cabinet replacement: Yes/No* or *Roof covering*):
   - **Expected:** Dependent items/segments dynamically **show or hide** immediately via `conditionalEngine.ts`.
6. Click **Export Checklist JSON**:
   - **Expected:** Downloads a structured `.json` file (`schemaVersion: "1.0.0"`) containing the populated checklist blocks/segments/items, `readinessGate` metrics, `items` evidence map, and `unresolvedFlags`.

---

## Phase 5 — Fixed Collapsible Flags & Evidence Inspector & Live Tavily Grounding

1. Inspect the **Flags & Evidence Inspector** (fixed right column on desktop, bottom sheet on mobile).
2. Click the **Collapse / Expand** toggle on desktop:
   - **Expected:** The inspector retracts cleanly to free full horizontal width for the checklist tree and expands back without losing scroll or filter state.
3. **Expected:**
   - Flags are sorted by severity (`High` -> `Medium` -> `Low`) and tagged with human-readable domain pillar labels.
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

## Phase 8 — Pipeline Trace Inspector (Pretty View / Raw JSON) & Synthetic Benchmarks (`EvalDashboard`)

1. Switch to the **Pipeline Trace** tab (`PipelineTracePanel`):
   - **Expected:** Every executed stage (`checklist_index` -> `vision_quality` -> `transcript_extraction` -> `cross_modal_synthesis` -> `regulatory_grounding`) is listed with its active provider/model badge (`gemini-4-hydrogen`, `gemini-4-carbon`, or `Nebius` failover) and millisecond latency bar.
   - Expand any stage and toggle between **Pretty View** (human-readable formatted summary cards/tables) and **Raw JSON** to verify full pipeline inspectability.
2. Switch to the **Evals & Telemetry** tab (`EvalDashboard`):
   - Confirm the **4 Signature Judging Scenarios** are listed.
   - Click **Run Benchmark Suite** (`POST /api/v1/evals/run`).
   - **Expected:** KPI cards populate (**Field Accuracy**, **Image Slot Precision/Recall**, **Conflict Recall**, **Hazard Recall**, **Zero-Hallucination Rate**), per-case rows expand to show expected-vs-predicted item diffs, and the **ClickHouse / Local Telemetry** panel shows stage latency bars, provider share, confidence histogram, and ClickHouse connection status.

---

## Phase 9 — Security, Mobile Field Mode, Rear-Camera Capture & Cellar Offline-Queue

### Security Negative Tests (Aikido Guardrails)
1. **Spoofed File Upload:** Rename a plain `.txt` file to `fake_roof.jpg` and upload it via the photo picker (or `curl -F "files=@fake_roof.jpg" http://localhost:8000/api/v1/visits/<id>/photos`).
   - **Expected:** Rejected with **HTTP `400`** by magic-byte inspection (`validators.py`).
2. **Unknown Visit ID:** Request `GET http://localhost:8000/api/v1/visits/does-not-exist` and `DELETE http://localhost:8000/api/v1/visits/does-not-exist`.
   - **Expected:** Clean **HTTP `404`** for both.
3. **Signature Immutability:** Attempt `PATCH /api/v1/visits/<id>/items/<signature-item-id>` with a value.
   - **Expected:** Rejected with **HTTP `400`** (human signatures can never be overwritten via AI/patch).

### Mobile Field Mode Toggle, Rear-Camera Capture & Cellar Offline-Queue Auto-Sync
1. On desktop, click the **Mobile Field Mode** toggle in the header:
   - **Expected:** Switches seamlessly into a `430px` phone frame with a sticky **5-action bottom thumb bar** (`Add Photo`, `Voice`, `Flags` with badge, `Follow-Up`, `Trace`) and zero horizontal overflow (also verifiable in DevTools Device Toolbar at `375×844`).
2. Tap **Add Photo** and inspect the file input attribute:
   - **Expected:** Uses direct rear-camera capture (`accept="image/*" capture="environment"`) for fast cellar/roof photography on phones.
3. **Cellar Offline-Queue Test:**
   - Open DevTools -> **Network** -> switch throttling to **Offline**.
   - Queue a photo upload or quick voice command; confirm the **Cellar Offline-Queue** indicator increments without losing the capture.
   - Switch DevTools Network back to **No throttling (Online)**; confirm the queued items auto-sync to the backend and clear the pending counter.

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
