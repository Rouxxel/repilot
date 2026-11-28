# 2-Minute Demo Video Script (3-Minute Raw Cut) & Pitch Deck Outline

This guide is designed for a **3-minute natural-pace recording edited/sped up to a crisp 2-minute final video** for the Big Berlin Hack 2026 jury. It presents **Repilot — AI Site Visit Copilot** (an independent Big Berlin Hack 2026 prototype deeply aligned with residential energy installer workflows and Reonic's checklist JSON schema) through a live walkthrough of the **4 Signature Judging Scenarios**, follow-up field features, and a clear explanation of **every technology used—what it is, why we chose it, how it works, and its concrete impact**.

---

## 1. Recording & Speed-Up Tips (3:00 Raw -> 2:00 Final)

1. **Start both services & pre-warm:**
   ```bash
   uvicorn main:app --app-dir backend --reload --port 8000
   npm --prefix frontend run dev
   ```
   Verify `GET http://localhost:8000/` returns `"status": "ok"` and confirm active partner badges (`gemini`, `nebius`, `gradium`, `tavily`, `clickhouse`).
2. **How to hit exactly 2:00 without sounding rushed:**
   - **Record naturally at ~2:50–3:00** at 1920×1080 (1080p) with a clean browser window.
   - **Best edit trick:** Speed up UI clicks, scrolling, and API wait times by **2×–3×** (or cut dead air), and speed up your voiceover track by only **1.15×–1.25×** with pitch preservation enabled (CapCut, DaVinci Resolve, Premiere, or `ffmpeg -filter:a "atempo=1.2"`). That keeps your voice crystal-clear while packing 3 minutes of technical depth into 2:00.
3. **Have `documentation/docs/diagrams/pipeline_flow.png` open in a browser tab** so you can flash the 4-stage architecture diagram for 10 seconds while explaining the inner workings.

---

## 2. Technology Cheat Sheet (What / Why / How / Impact)

Keep this table visible on a second monitor while recording so every technology callout answers **what, why, how, and usefulness**:

| Technology | Why We Chose It | How It Is Used in Repilot | Concrete Value to the System |
| :--- | :--- | :--- | :--- |
| **Google Gemini 4 (`Flash` + `Pro`)** | Best multimodal price/latency/reasoning split via structured JSON output. | **Two-tier routing:** `gemini-4-hydrogen` runs Stage A pixel-only vision & quality checks in parallel; `gemini-4-carbon` runs Stage B chronological transcript resolution & Stage C cross-modal conflict synthesis. | Fast parallel photo sorting (< seconds) without sacrificing deep reasoning on late-visit corrections & contradictions. |
| **Nebius Token Factory (`Nemotron-3.5-Super-VL` + `gpt-oss-120b`)** | Production resilience—field visits cannot fail on a single provider's 429/5xx. | Automatic OpenAI-compatible failover inside `model_router.py`, logged transparently in `StageTrace.fallbackUsed`. | Zero single-point-of-failure during live site visits or high-concurrency demo loads. |
| **Gradium Voice AI (STT + Streaming TTS)** | Consultants in dark cellars have their hands full with ladders, flashlights, and tape measures. | While Stage B ingests the installer's existing diarized meeting transcript directly, `POST /voice-note` uses Gradium STT for quick 5-second hands-free consultant updates -> updates checklist -> plays a streaming Gradium TTS missing-photo reminder. | Turns Repilot into a true hands-free field copilot that catches missing `HAK`/`Typenschild` photos *before* the consultant drives away. |
| **Tavily Search** | German energy compliance rules (`TRGS 519`, `VDE-AR-N 4100`, `TA Lärm`, `§ 14a EnWG`) need authoritative, verifiable citations—not LLM memory. | Stage D queries Tavily (with TTL cache + `domain_rules.json` fallback) to attach live regulatory summaries & URLs onto `high`/`medium` flags. | Gives planners and homeowners trusted legal backing when explaining why an asbestos roof or legacy fuse box blocks installation. |
| **ClickHouse Cloud (+ Local JSONL Mirror)** | AI pipelines need measurable accuracy and latency observability, not guesswork. | Logs every `TelemetryRecord` (per-stage latency, provider share, confidence, flags) and `BenchmarkScorecard` into `visit_runs` & `eval_benchmarks` tables. | Powers `EvalDashboard` so teams track real-world accuracy, failover rate, and regressions over time. |
| **Aikido Security-by-Design** | Site visits handle homeowner PII, photos, and audio uploads. | Magic-byte MIME validation (`validators.py`), path-confined atomic I/O (`secure_file_io.py`), SlowAPI rate limits, strict CORS, `Signature` immutability, non-root Docker, `0` npm vulnerabilities. | Prevents spoofed file uploads, path traversal, and accidental AI overwrites of legally binding customer signatures. |
| **FastAPI + Pydantic v2 / React 19 + Tailwind v4** | Strict contract parity with Reonic's canonical `checklist.types.ts` on both backend and mobile-first frontend. | Shared `ConditionalAction` engine (`checklist_engine.py` + `conditionalEngine.ts`), **Pre-Proposal Readiness Gate**, generic **Export Checklist JSON**, **Cellar Offline-Queue**, and **Global Installer Templates** (DACH, LATAM Solar+Wallbox, Commercial PV+BESS). | Works out of the box with any installer's custom checklist JSON across 13+ markets—zero hardcoding. |

---

## 3. 3-Minute Raw Recording Script (`0:00–3:00` Raw -> `0:00–2:00` Final)

### Beat 1 — Landing Page, Problem & Inner Workings (`0:00 – 0:40` raw · `~0:00 – 0:27` final)
- **Screen:** Open on the clean-energy **Product Landing Page** (`Overview` tab / `#home`) -> click **Launch Copilot** -> briefly flash `pipeline_flow.png`.
- **Voiceover:**
  > *"Residential solar and heat pump installers don't lack demand—they lose hours per visit manually sorting cellar photos into complex checklists, and one missed porcelain fuse box or asbestos roof turns an install into a cancelled truck roll. **Repilot** is an independent AI Site Visit Copilot built for Big Berlin Hack 2026 on FastAPI, Pydantic v2, and React 19, deeply aligned with installer workflows and Reonic's canonical `checklist.types.ts` JSON schema.*
  > *Let's launch the copilot. Under the hood, Stage 1 deterministically indexes any checklist's blocks, segments, image slots, and `ConditionalAction` rules. Then Stage A and Stage B run in parallel: Stage A sends raw photo bytes—with filenames stripped—to **Gemini 4 Hydrogen** for pixel-only slot sorting and quality checks. Since installers already record the customer meeting, Stage B ingests the existing diarized transcript directly using **Gemini 4 Carbon** so later consultant measurements override early homeowner guesses—while **Gradium Voice** handles quick hands-free consultant updates and spoken missing-photo reminders. Stage C fuses both modalities without hallucinating missing fields or touching signatures, with automatic **Nebius Token Factory** failover."*

### Beat 2 — Live Demo: Pixel Sorting, Conflict, Readiness Gate & VDE-AR-N 4100 (`0:40 – 1:25` raw · `~0:27 – 0:57` final)
- **Screen:** Load a 1-click preset -> show the **Pre-Proposal Technical Readiness Gate** banner (`Blocked for Proposal`) above the **Color-Coded Checklist Tree (`ChecklistTreeView`)**:
  1. Show hash-named photos sorted purely by pixels into `ImagePart` slots (`Open meter cabinet`, `Current heating system`).
  2. Click the red **Conflict** pill on Domestic Hot Water -> open **`EvidenceModal`**: homeowner said *"small heater under the sink"* at `0:56`, while the cellar photo proves a `Warmwasserspeicher` tank. Tap **Use Photo Evidence** -> 1-tap resolution locks `User Overridden`, resolves the flag, and visibly updates the **Pre-Proposal Readiness Gate** (`readiness %` & time saved).
  3. Point to **Export Checklist JSON** for 1-click interoperable handoff, and highlight the **High** flag on `Zählerschrank`: legacy Diazed porcelain screw-in fuses (`Schraubsicherungen`) and zero free `Zählerfelder` -> mandatory **VDE-AR-N 4100** replacement flagged automatically.
- **Voiceover:**
  > *"Let's see it live. Every photo is sorted purely from pixels into exact checklist slots. At the top, our **Pre-Proposal Technical Readiness Gate** immediately flags this visit as `Blocked for Proposal` and tracks estimated planning time saved. Here, Stage C catches a cross-modal conflict: the homeowner claimed a small under-sink heater at `0:56`, but the cellar photo shows a full `Warmwasserspeicher` tank. Clicking the evidence chip jumps straight to both sources, and one tap resolves it—updating dependent `ConditionalAction` fields and lifting the readiness gate live. Once ready, one click on **Export Checklist JSON** hands off a clean, structured JSON to any quoting or ERP tool. Next, vision spots legacy Diazed screw-in fuses with zero spare meter slots and flags a mandatory **VDE-AR-N 4100** cabinet replacement."*

### Beat 3 — Asbestos (`Welleternit`) + Tavily Grounding & Photo Quality Gate (`1:25 – 1:55` raw · `~0:57 – 1:17` final)
- **Screen:** Highlight the fixed, collapsible **Flags & Evidence Inspector**:
  1. Show the **High Hazard** flag on corrugated grey `Welleternit` garage roof panels with the live **Tavily Search** **TRGS 519** regulatory citation card & source URL.
  2. Show a blurry/finger-in-frame photo badged with a **Quality Warning**, leaving `Photo quality check` checkboxes unchecked.
- **Voiceover:**
  > *"Rather than trusting LLM memory on German safety regulations, Stage D uses **Tavily Search** to attach live, clickable regulatory citations inside our collapsible **Flags & Evidence Inspector**. When vision detects suspected `Welleternit` asbestos panels on the garage roof, Repilot pulls the **TRGS 519** drilling ban automatically. Meanwhile, our automated photo quality gate flags glare and finger-in-frame shots immediately so unusable photos never reach the back office."*

### Beat 4 — Mobile Field Mode, Offline-Queue, Global Templates & Gradium Voice (`1:55 – 2:30` raw · `~1:17 – 1:40` final)
- **Screen:**
  1. Show strictly **`missing`** slots (`Hausanschlusskasten` / `Typenschild`) and read-only **`needs_human`** `Signature`.
  2. Click the **Mobile Field Mode** toggle (`430px` phone frame + sticky 5-action thumb bar) and briefly point to the **Cellar Offline-Queue** badge (for zero-signal basements) and the **Global Installer Templates** switcher (`LATAM Solar + Wallbox` / `Commercial PV + BESS`).
  3. Open **Voice Copilot (`VoiceCopilotWidget`)**, submit a quick 5-second spoken/text update (*"Set doorway to 71 by 198 cm and confirm meter cabinet replacement is Yes"*), and show updated items + **Gradium Streaming TTS** missing-photo reminder.
- **Voiceover:**
  > *"When mandatory photos like the `Hausanschlusskasten` or boiler `Typenschild` are missing, Repilot keeps them strictly `missing`—zero hallucination—and leaves signatures strictly `needs_human`. On site, one click switches to **Mobile Field Mode** with rear-camera capture and a **Cellar Offline-Queue** that buffers photos and voice notes in dead-zone basements and auto-syncs on reconnect. And because Repilot has zero hardcoded checklists, our **Global Installer Templates** switch seamlessly from DACH heat pumps to LATAM Solar + Wallbox or Commercial PV + BESS across 13+ markets. Finally, **Gradium Voice AI** handles quick 5-second consultant updates and reads back a spoken reminder of any missing photos before leaving the driveway."*

### Beat 5 — Pipeline Trace (Pretty View), ClickHouse Evals & Aikido Security (`2:30 – 3:00` raw · `~1:40 – 2:00` final)
- **Screen:**
  1. Open **Pipeline Trace (`PipelineTracePanel`)** showing **Pretty View** (with **Raw JSON** toggle), per-stage latencies, and `gemini-4-hydrogen` / `gemini-4-carbon` / Nebius failover badges.
  2. Open **Evals & Telemetry (`EvalDashboard`)**, click **Run Benchmark Suite**, and highlight the 4-scenario scorecard (**Field Accuracy**, **Slot Precision/Recall**, **Conflict & Hazard Recall**, **100% Zero-Hallucination Rate**) and **ClickHouse Cloud** telemetry charts.
- **Voiceover:**
  > *"Finally, every run is fully inspectable in **Pipeline Trace**—with both a human-readable Pretty View and Raw JSON—and logged to **ClickHouse Cloud** with automatic local JSONL mirroring. Our 4-scenario synthetic benchmark verifies field accuracy, slot F1, conflict and hazard recall, and a 100% zero-hallucination rate on missing fields. Under the hood, Aikido security guardrails enforce magic-byte file inspection, path-confined storage, and SlowAPI rate limits with zero npm vulnerabilities. That's **Repilot**: inspectable, resilient, and built for real-world solar and heat pump site visits."*

---

## 4. Pitch Deck Slide-by-Slide Outline (7 Slides)

| Slide | Title | Key Message & Visual |
| :--- | :--- | :--- |
| **1** | **Repilot — AI Site Visit Copilot** | Tagline, Overview landing page + desktop/mobile field mode screenshot, independent Big Berlin Hack 2026 prototype badge. |
| **2** | **The Installer Bottleneck** | 30–45 min dark-cellar visits -> hours of manual checklist entry -> costly missed `Zählerschrank` upgrades, `Welleternit` asbestos roofs, and return truck rolls. |
| **3** | **Meet Repilot (End-to-End Flow)** | Unsorted photos + existing diarized meeting transcript + any `checklist.types.ts` JSON -> evidence-backed checklist + **Pre-Proposal Readiness Gate** + **Export Checklist JSON** + Gradium hands-free voice check-in. |
| **4** | **Inside the 4-Stage Pipeline & Tech Stack** | Embed `pipeline_flow.png`: Pixel-only Stage A (`gemini-4-hydrogen`) + Chronological Stage B (`gemini-4-carbon`) + Cross-Modal Stage C + Tavily Stage D + Nebius automatic failover + Pretty/Raw Trace. |
| **5** | **DACH Compliance Depth + Global Template Scale** | The 6-Pillar German Energy Taxonomy (`TRGS 519`, `VDE-AR-N 4100`, `TA Lärm`, `§ 14a EnWG`) + **Global Installer Templates** (`LATAM Solar + Wallbox`, `Commercial PV + BESS`) + **Cellar Offline-Queue**. |
| **6** | **How We Know It Works (Evals & Security)** | Screenshot of `EvalDashboard` (4-scenario synthetic benchmark precision/recall/zero-hallucination + ClickHouse telemetry) + Aikido security controls (magic-byte MIME, path confinement, SlowAPI, 0 vulnerabilities). |
| **7** | **What's Next** | Direct webhook/ERP sync from exported checklist JSON, native iOS/Android camera calibration for automatic roof-pitch/distance measurement, and continuous active learning from planner overrides in ClickHouse. |
