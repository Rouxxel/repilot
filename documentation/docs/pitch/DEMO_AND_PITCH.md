# 2-Minute Demo Video Script & Pitch Deck Outline

This guide provides a tight, high-impact **2-minute (120-second) demo video script** centered on the **4 Signature Reonic Judging Scenarios** plus the **Pipeline Trace & Evaluation Dashboard**, followed by a slide-by-slide pitch deck structure for the Big Berlin Hack 2026 jury.

---

## 1. Pre-Recording Checklist (30 Seconds Before Hitting Record)

1. Start the backend and frontend locally (or open your deployed Vercel + Render/Railway URLs):
   ```bash
   uvicorn main:app --app-dir backend --reload --port 8000
   npm --prefix frontend run dev
   ```
2. Verify `GET http://localhost:8000/` returns `"status": "ok"` and confirm active partner badges (`gemini`, `nebius`, `gradium`, `tavily`, `clickhouse`).
3. Record at **1920×1080 (1080p)** with a clean browser window (hide bookmarks bar & extensions). Pre-load one analyzed visit in a second tab if you want zero waiting time during the 2-minute cut, or show a quick 2-second cut of the **Analyze Visit** progress indicator.
4. Briefly show a **mobile viewport (`390×844`)** for the on-site voice check-in moment, and full desktop split-pane for planner review.

---

## 2. Second-by-Second 2-Minute Demo Video Script (`0:00 – 2:00`)

### Beat 1 — Hook & Value Prop (`0:00 – 0:15` · 15s)
- **Screen:** Repilot landing workspace (`VisitSetupPanel`) showing 1-click presets, unsorted site photos, diarized transcript, and generic Reonic `Checklist` JSON support.
- **Voiceover:**
  > *"Solar and heat pump installers lose hours per visit sorting cellar photos into Reonic checklists—and one missed porcelain fuse box or asbestos roof turns a job into a cancelled truck roll. Meet **Repilot**: a mobile-first, inspectable Site Visit Copilot."*

### Beat 2 — Pixel-Only Sorting, Homeowner vs. Photo Conflict & VDE-AR-N 4100 (`0:15 – 0:45` · 30s)
- **Screen:** Click a bundled preset -> **Analyze Visit** -> cut immediately to the populated **Reonic Color-Coded Checklist Tree (`ChecklistTreeView`)**:
  1. Show raw hash-named photos sorted purely by pixels into exact `ImagePart` slots (`Open meter cabinet`, `Current heating system`).
  2. Click the red **Conflict** pill on Domestic Hot Water -> open **`EvidenceModal`**: homeowner said *"small heater under the sink"* at `0:56`, while the cellar photo shows a `Warmwasserspeicher` tank. Click **Use Photo Evidence** -> 1-tap resolution locks `User Overridden` and resolves the flag.
  3. Point to the **High** flag on `Zählerschrank`: legacy Diazed porcelain screw fuses + zero free `Zählerfelder` -> **VDE-AR-N 4100** mandatory cabinet replacement flagged automatically.
- **Voiceover:**
  > *"Repilot ignores filenames and sorts raw photos into exact Reonic slots. Here it catches a direct conflict—the homeowner claimed an under-sink heater, but the cellar photo proves a storage tank. One tap resolves it with clickable evidence. On the meter cabinet, vision spots porcelain screw fuses with zero spare slots and flags a mandatory VDE-AR-N 4100 replacement."*

### Beat 3 — Overlooked Asbestos (`Welleternit` + Tavily TRGS 519) & Photo Quality Gate (`0:45 – 1:10` · 25s)
- **Screen:** Scroll to the **Flags & Evidence Sidebar (`FlagsAndEvidenceSidebar`)**:
  1. Hover/highlight the **High Hazard** flag on corrugated grey `Welleternit` garage roof panels with the live **Tavily Search** **TRGS 519** drilling-ban citation card.
  2. Show a blurry/finger-in-frame photo badged with a **Quality Warning** leaving `Photo quality check` checkboxes unchecked.
- **Voiceover:**
  > *"For safety hazards, Repilot spots suspected `Welleternit` asbestos panels on the garage roof and pulls the live German TRGS 519 drilling ban via Tavily—while our photo quality gate catches glare and finger obstructions before the consultant leaves."*

### Beat 4 — Missing Mandatory Photos (`HAK`/`Typenschild`) + Gradium Voice Copilot (`1:10 – 1:35` · 25s)
- **Screen:** Highlight strictly **`missing`** slots (`Hausanschlusskasten` / `Typenschild`) and read-only **`needs_human`** `Signature`. Tap **Voice Copilot (`VoiceCopilotWidget`)**, submit a quick voice/text command: *"Set doorway to 71 by 198 cm and confirm meter cabinet replacement is Yes."* Show updated items + **Gradium Streaming TTS** gap briefing audio playing.
- **Voiceover:**
  > *"When mandatory photos like the HAK or boiler Typenschild are missing, Repilot never hallucinates—and never pre-fills signatures. Instead, consultants speak quick measurements via Gradium Voice, updating the checklist live while Gradium TTS reads back which photos to capture before driving off."*

### Beat 5 — Pipeline Trace, Synthetic Benchmarks & ClickHouse Evals (`1:35 – 2:00` · 25s)
- **Screen:**
  1. Flash **Pipeline Trace (`PipelineTracePanel`)** showing Stage A (`gemini-2.5-flash`), Stage B (`gemini-2.5-pro`), Stage C synthesis, Stage D (`tavily`), and automatic **Nebius Token Factory** failover.
  2. Switch to **Evals & Telemetry (`EvalDashboard`)**, click **Run Benchmark Suite**, and highlight the 4-scenario scorecard (**Field Accuracy**, **Slot Precision/Recall**, **Conflict & Hazard Recall**, **100% Zero-Hallucination Rate**) and **ClickHouse** latency/telemetry charts.
- **Voiceover:**
  > *"Every stage is inspectable—Gemini 2.5 Flash and Pro with automatic Nebius failover—and proven against our 4-scenario synthetic benchmark suite with ClickHouse telemetry: measurable accuracy, zero hallucinated fields, and ready for real Reonic checklists today."*

---

## 3. Pitch Deck Slide-by-Slide Outline (7 Slides)

| Slide | Title | Key Message & Visual |
| :--- | :--- | :--- |
| **1** | **Repilot — Reonic Site Visit Copilot** | Tagline, mobile + desktop screenshot, Big Berlin Hack 2026 badge. |
| **2** | **The Installer Bottleneck** | 30–45 min dark-cellar visits -> hours of manual Reonic checklist entry -> costly missed `Zählerschrank` upgrades, `Welleternit` asbestos roofs, and return truck rolls. |
| **3** | **Meet Repilot (End-to-End Flow)** | Visual of unsorted photos + diarized transcript + generic `Checklist` JSON -> evidence-backed checklist + conflict/hazard flags + Gradium voice check-in. |
| **4** | **Inside the 4-Stage Pipeline** | Embed `pipeline_flow.png`: Pixel-only Stage A (`gemini-2.5-flash`) + Chronological Stage B (`gemini-2.5-pro`) + Cross-Modal Stage C + Tavily Stage D + Nebius automatic failover. |
| **5** | **Built for German Energy Compliance** | The 6-Pillar Domain Taxonomy & 4 Signature Scenarios (Homeowner vs. Photo Conflict, TRGS 519 `Welleternit`, VDE-AR-N 4100 `Zählerschrank`, `TA Lärm` `< 5 m` & missing `HAK`). |
| **6** | **How We Know It Works (Evals & Security)** | Screenshot of `EvalDashboard` (synthetic benchmark precision/recall/zero-hallucination + ClickHouse telemetry) + Aikido security controls (magic-byte MIME, path confinement, SlowAPI, 0 vulnerabilities). |
| **7** | **What's Next for Reonic** | Direct Reonic ERP webhook sync, offline-first PWA photo queuing for zero-signal basements, and continuous active learning from planner overrides stored in ClickHouse. |
