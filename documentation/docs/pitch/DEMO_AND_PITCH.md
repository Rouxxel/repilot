# 5-Minute Live Hackathon Demo Script & Pitch Deck Outline

This guide provides a crisp, battle-tested **5-minute live demo script** centered on the **4 Signature Reonic Judging Scenarios** plus the **Evaluation & Telemetry Dashboard**, followed by a slide-by-slide pitch deck structure for the Big Berlin Hack 2026 jury.

---

## 1. Pre-Demo Checklist (30 Seconds Before Going on Stage)

1. Start the backend and frontend locally:
   ```bash
   uvicorn main:app --app-dir backend --reload --port 8000
   npm --prefix frontend run dev
   ```
2. Verify `GET http://localhost:8000/` returns `"status": "ok"` and confirm which live partner badges (`gemini`, `nebius`, `gradium`, `tavily`, `clickhouse`) are active.
3. Open `http://localhost:5173` in a clean browser window (toggle DevTools mobile viewport `390x844` briefly to show mobile-first field ergonomics, then switch to full desktop split-pane for planner review).

---

## 2. Step-by-Step 5-Minute Live Demo Script

### Step 0 — Hook & Context (`0:00 – 0:30`)
- **Say:** *"Residential solar and heat pump installers don't lack customers—they lose hours per visit manually sorting cellar photos into Reonic checklists, and a single missed porcelain fuse box or asbestos roof turns a profitable install into a cancelled truck roll. Meet **Repilot**—an inspectable, mobile-first Site Visit Copilot."*
- **Show:** The Repilot landing workspace (`VisitSetupPanel`), noting it accepts **any** Reonic `Checklist` JSON (`checklist.types.ts`) plus unsorted raw photos and diarized transcripts.

### Step 1 — 1-Click Site Visit & Cross-Modal Conflict + VDE-AR-N 4100 (`0:30 – 1:45`)
- **Action:** Click a bundled preset (or load **Scenario 1: Homeowner vs. Photo Conflict & VDE-AR-N 4100 Meter Cabinet**) and click **Analyze Visit**.
- **Show on Screen:**
  1. **Reonic Color-Coded Checklist Tree (`ChecklistTreeView`):** Unsorted photos are sorted pixel-first (filenames ignored) into exact `ImagePart` slots (`Open meter cabinet`, `Current heating system`).
  2. **Signature Scenario 1 — Homeowner vs. Photo Conflict:** Point to the red **Conflict** pill on Domestic Hot Water. Click it to open `EvidenceModal`: the homeowner said *"just a small instantaneous heater under the sink"* at `0:56`, while the cellar photo clearly shows a `Warmwasserspeicher` storage tank. Tap **Use Photo Evidence** to resolve the conflict in one tap—watch `userOverridden` lock and the flag resolve immediately.
  3. **Signature Scenario 3 — Overlooked Cost Driver (`Zählerschrank` — VDE-AR-N 4100):** Point to the **High** regulatory flag on the meter cabinet: Stage A vision spotted legacy Diazed porcelain screw-in fuses (`Schraubsicherungen`) and zero spare `Zählerfelder`, automatically selecting `Meter cabinet replacement: Yes` and attaching a **VDE-AR-N 4100** citation.

### Step 2 — Asbestos Hazard (`Welleternit` + Tavily TRGS 519) & Photo Quality Gate (`1:45 – 2:30`)
- **Action:** Highlight **Signature Scenario 2** in the Flags & Evidence sidebar (`FlagsAndEvidenceSidebar`).
- **Show on Screen:**
  1. **Asbestos Red Flag:** Corrugated grey fiber-cement (`Welleternit`) on the garage roof triggers a **High Hazard** flag enriched by **Tavily Search** with the live **German TRGS 519** drilling prohibition citation and lab-test recommendation.
  2. **Photo Quality Gate:** Point to the `Photo quality check` checkboxes automatically reflecting glare/blur/finger-in-frame detection (`QualityReport`), preventing unusable photos from reaching the back office.

### Step 3 — Missing Mandatory Photo (`HAK`/`Typenschild`) + Gradium Hands-Free Voice Copilot (`2:30 – 3:45`)
- **Action:** Show **Signature Scenario 4**: the consultant photographed the meter cabinet but forgot the `Hausanschlusskasten` (`HAK`) and boiler `Typenschild` nameplate—Repilot keeps both slots strictly **`missing`** (zero hallucination) and leaves `Signature` strictly **`needs_human`**.
- **Action:** Tap the sticky **Voice Copilot** button (`VoiceCopilotWidget`) and speak (or submit via text fallback):
  > *"Set cellar doorway width to 71 by 198 centimeters and confirm meter cabinet replacement is Yes."*
- **Show on Screen:**
  1. **Gradium STT** transcribes the spoken update and `RefinementService` updates the checklist items and re-evaluates `ConditionalAction` visibility in `< 3 seconds`.
  2. **Gradium Streaming TTS** plays back a concise spoken briefing: *"Updated cellar doorway dimensions and meter cabinet replacement. Before leaving the site, please photograph the Hausanschlusskasten (HAK) and the boiler Typenschild."*
  3. Briefly open **Follow-Up Drawer (`FollowupDrawer`)** to show the 1-click plain-language homeowner email draft for any gaps discovered after leaving the site.

### Step 4 — Pipeline Trace Inspector & "How We Know It Works" (`EvalDashboard`) (`3:45 – 5:00`)
- **Action:** Switch to the **Pipeline Trace** tab (`PipelineTracePanel`):
  - Show Stage 1 (`checklist_index`), Stage A (`gemini-2.5-flash` fast VLM tier), Stage B (`gemini-2.5-pro` reasoning tier), Stage C (`cross_modal_synthesis`), and Stage D (`tavily` regulatory grounding), noting automatic **Nebius Token Factory** failover if Gemini rate-limits.
- **Action:** Switch to the **Evals & Telemetry** tab (`EvalDashboard`) and click **Run Synthetic Benchmark**:
  - Show live scorecards across all **4 Signature Scenarios**: **Field Accuracy**, **Image Slot F1**, **Conflict Recall**, **Hazard Recall**, and **100% Zero-Hallucination Rate**, alongside **ClickHouse + local JSONL** latency and provider telemetry.
- **Close (`4:50 – 5:00`):** *"Zero hallucinated fields, 100% clickable photo and transcript evidence, hands-free voice guidance on site, and measurable benchmark accuracy—ready for Reonic's real-world checklists today."*

---

## 3. Pitch Deck Slide-by-Slide Outline (7 Slides)

| Slide | Title | Key Message & Visual |
| --- | --- | --- |
| **1** | **Repilot — Reonic Site Visit Copilot** | Tagline, mobile + desktop screenshot, Big Berlin Hack 2026 badge. |
| **2** | **The Installer Bottleneck** | 30–45 min dark-cellar visits -> hours of manual Reonic checklist entry -> costly missed `Zählerschrank` upgrades, `Welleternit` asbestos roofs, and return truck rolls. |
| **3** | **Meet Repilot (End-to-End Flow)** | Visual of unsorted photos + diarized transcript + generic `Checklist` JSON -> evidence-backed checklist + conflict/hazard flags + Gradium voice check-in. |
| **4** | **Inside the 4-Stage Pipeline** | Embed `pipeline_flow.png`: Pixel-only Stage A (`gemini-2.5-flash`) + Chronological Stage B (`gemini-2.5-pro`) + Cross-Modal Stage C + Tavily Stage D + Nebius automatic failover. |
| **5** | **Built for German Energy Compliance** | The 6-Pillar Domain Taxonomy & 4 Signature Scenarios (Homeowner vs. Photo Conflict, TRGS 519 `Welleternit`, VDE-AR-N 4100 `Zählerschrank`, `TA Lärm` `< 5 m` & missing `HAK`). |
| **6** | **How We Know It Works (Evals & Security)** | Screenshot of `EvalDashboard` (synthetic benchmark precision/recall/zero-hallucination + ClickHouse telemetry) + Aikido security controls (magic-byte MIME, path confinement, SlowAPI, 0 vulnerabilities). |
| **7** | **What's Next for Reonic** | Direct Reonic ERP webhook sync, offline-first PWA photo queuing for zero-signal basements, and continuous active learning from planner overrides stored in ClickHouse. |
