# 2-Minute Demo Video Script (3-Minute Raw Cut) & Pitch Deck Outline

This guide is designed for a **3-minute natural-pace recording edited/sped up to a crisp 2-minute final video** for the Big Berlin Hack 2026 jury. It balances a live walkthrough of the **4 Signature Reonic Judging Scenarios** with a clear, concise explanation of **Repilot's inner workings and every technology used—what it is, why we chose it, how it works, and its concrete impact**.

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
| **Google Gemini 2.5 (`Flash` + `Pro`)** | Best multimodal price/latency/reasoning split via structured JSON output. | **Two-tier routing:** `gemini-2.5-flash` runs Stage A pixel-only vision & quality checks in parallel; `gemini-2.5-pro` runs Stage B chronological transcript resolution & Stage C cross-modal conflict synthesis. | Fast parallel photo sorting (< seconds) without sacrificing deep reasoning on late-visit corrections & contradictions. |
| **Nebius Token Factory (`Qwen2.5-VL-72B` + `Llama-3.3-70B`)** | Production resilience—field visits cannot fail on a single provider's 429/5xx. | Automatic OpenAI-compatible failover inside `model_router.py`, logged transparently in `StageTrace.fallbackUsed`. | Zero single-point-of-failure during live site visits or high-concurrency demo loads. |
| **Gradium Voice AI (STT + Streaming TTS)** | Consultants in dark cellars have their hands full with ladders, flashlights, and tape measures. | `POST /voice-note` transcribes spoken measurements via Gradium STT -> updates checklist -> plays a streaming Gradium TTS gap briefing. | Turns Repilot into a true hands-free field copilot that catches missing `HAK`/`Typenschild` photos *before* the consultant drives away. |
| **Tavily Search** | German energy compliance rules (`TRGS 519`, `VDE-AR-N 4100`, `TA Lärm`, `§ 14a EnWG`) need authoritative, verifiable citations—not LLM memory. | Stage D queries Tavily (with TTL cache + `domain_rules.json` fallback) to attach live regulatory summaries & URLs onto `high`/`medium` flags. | Gives planners and homeowners trusted legal backing when explaining why an asbestos roof or legacy fuse box blocks installation. |
| **ClickHouse Cloud (+ Local JSONL Mirror)** | AI pipelines need measurable accuracy and latency observability, not guesswork. | Logs every `TelemetryRecord` (per-stage latency, provider share, confidence, flags) and `BenchmarkScorecard` into `visit_runs` & `eval_benchmarks` tables. | Powers `EvalDashboard` so teams track real-world accuracy, failover rate, and regressions over time. |
| **Aikido Security-by-Design** | Site visits handle homeowner PII, photos, and audio uploads. | Magic-byte MIME validation (`validators.py`), path-confined atomic I/O (`secure_file_io.py`), SlowAPI rate limits, strict CORS, `Signature` immutability, non-root Docker, `0` npm vulnerabilities. | Prevents spoofed file uploads, path traversal, and accidental AI overwrites of legally binding customer signatures. |
| **FastAPI + Pydantic v2 / React 19 + Tailwind v4** | Strict contract parity with Reonic's canonical `checklist.types.ts` on both backend and mobile-first frontend. | Shared `ConditionalAction` engine (`checklist_engine.py` + `conditionalEngine.ts`) dynamically evaluates `show`/`hide` rules on **any** Reonic checklist JSON. | Works out of the box with any installer's custom Reonic checklist—zero hardcoding. |

---

## 3. 3-Minute Raw Recording Script (`0:00–3:00` Raw -> `0:00–2:00` Final)

### Beat 1 — Problem, Architecture & Inner Workings (`0:00 – 0:40` raw · `~0:00 – 0:27` final)
- **Screen:** Start on Repilot (`VisitSetupPanel`), then switch briefly to `pipeline_flow.png`.
- **Voiceover:**
  > *"Residential solar and heat pump installers don't lack demand—they lose hours per visit manually sorting cellar photos into Reonic checklists, and one missed porcelain fuse box or asbestos roof turns an install into a cancelled truck roll. **Repilot** is a mobile-first Site Visit Copilot built on FastAPI, Pydantic v2, and React 19 that works with **any** Reonic checklist JSON (`checklist.types.ts`).*
  > *Here is how it works under the hood: Stage 1 deterministically indexes the checklist's blocks, segments, image slots, and `ConditionalAction` rules. Then Stage A and Stage B run in parallel—Stage A sends raw photo bytes, with filenames completely stripped, to **Gemini 2.5 Flash** for fast pixel-only slot sorting and quality checks, while Stage B uses **Gemini 2.5 Pro** to extract chronological claims from the transcript so later tape measurements override early homeowner guesses. Stage C fuses both modalities to detect conflicts and hazards—never hallucinating missing fields and never touching human signatures. If Gemini ever rate-limits, our `model_router` fails over automatically to **Nebius Token Factory**."*

### Beat 2 — Live Demo: Pixel-Only Sorting, Conflict & VDE-AR-N 4100 (`0:40 – 1:25` raw · `~0:27 – 0:57` final)
- **Screen:** Load a 1-click preset -> show **Reonic Color-Coded Checklist Tree (`ChecklistTreeView`)**:
  1. Show hash-named photos sorted purely by pixels into `ImagePart` slots (`Open meter cabinet`, `Current heating system`).
  2. Click the red **Conflict** pill on Domestic Hot Water -> open **`EvidenceModal`**: homeowner said *"small heater under the sink"* at `0:56`, while the cellar photo proves a `Warmwasserspeicher` tank. Tap **Use Photo Evidence** -> 1-tap resolution locks `User Overridden` and resolves the flag.
  3. Point to the **High** flag on `Zählerschrank`: legacy Diazed porcelain screw-in fuses (`Schraubsicherungen`) and zero free `Zählerfelder` -> mandatory **VDE-AR-N 4100** replacement flagged automatically.
- **Voiceover:**
  > *"Let's see it live. Every photo is sorted purely from pixels into exact Reonic slots. Here, Stage C catches a direct cross-modal conflict: the homeowner claimed a small under-sink heater at `0:56`, but the cellar photo shows a full `Warmwasserspeicher` tank. Clicking the evidence chip jumps straight to the photo and transcript timestamp, and one tap resolves it while dynamically updating dependent `ConditionalAction` fields. Next, vision spots legacy Diazed screw-in fuses with zero spare meter slots and flags a mandatory **VDE-AR-N 4100** cabinet replacement—preventing a major installation-day cost surprise."*

### Beat 3 — Asbestos (`Welleternit`) + Tavily Grounding & Photo Quality Gate (`1:25 – 1:55` raw · `~0:57 – 1:17` final)
- **Screen:** Highlight **Flags & Evidence Sidebar (`FlagsAndEvidenceSidebar`)**:
  1. Show the **High Hazard** flag on corrugated grey `Welleternit` garage roof panels with the live **Tavily Search** **TRGS 519** regulatory citation card & source URL.
  2. Show a blurry/finger-in-frame photo badged with a **Quality Warning**, leaving `Photo quality check` checkboxes unchecked.
- **Voiceover:**
  > *"Rather than trusting LLM memory on German safety regulations, Stage D uses **Tavily Search** to attach live, clickable regulatory citations. When vision detects suspected `Welleternit` asbestos panels on the garage roof, Repilot pulls the **TRGS 519** drilling ban automatically. Meanwhile, our automated photo quality gate flags glare and finger-in-frame shots immediately so unusable photos never reach the back office."*

### Beat 4 — Missing Photos (`HAK`/`Typenschild`) + Gradium Hands-Free Voice (`1:55 – 2:30` raw · `~1:17 – 1:40` final)
- **Screen:** Show strictly **`missing`** slots (`Hausanschlusskasten` / `Typenschild`) and read-only **`needs_human`** `Signature`. Switch briefly to mobile viewport (`390×844`), tap **Voice Copilot (`VoiceCopilotWidget`)**, submit a spoken/text command (*"Set doorway to 71 by 198 cm and confirm meter cabinet replacement is Yes"*), and show updated items + **Gradium Streaming TTS** gap briefing.
- **Voiceover:**
  > *"When mandatory photos like the `Hausanschlusskasten` or boiler `Typenschild` are missing, Repilot keeps them strictly `missing`—zero hallucination—and leaves signatures strictly `needs_human`. On site, consultants have their hands full, so we integrated **Gradium Voice AI**: low-latency STT turns spoken measurements into instant checklist updates, and streaming TTS reads back exactly which missing photos to capture before leaving the driveway—plus a 1-click homeowner follow-up email draft for anything discovered later."*

### Beat 5 — Pipeline Trace, ClickHouse Evals & Aikido Security (`2:30 – 3:00` raw · `~1:40 – 2:00` final)
- **Screen:**
  1. Open **Pipeline Trace (`PipelineTracePanel`)** showing per-stage latencies, `gemini-2.5-flash` / `gemini-2.5-pro` / Nebius failover badges, and expandable intermediate JSON.
  2. Open **Evals & Telemetry (`EvalDashboard`)**, click **Run Benchmark Suite**, and highlight the 4-scenario scorecard (**Field Accuracy**, **Slot Precision/Recall**, **Conflict & Hazard Recall**, **100% Zero-Hallucination Rate**) and **ClickHouse Cloud** telemetry charts.
- **Voiceover:**
  > *"Finally, every run is fully inspectable in **Pipeline Trace** and logged to **ClickHouse Cloud**—with automatic local JSONL mirroring—so we can prove reliability quantitatively. Our 4-scenario synthetic benchmark verifies field accuracy, slot F1, conflict and hazard recall, and a 100% zero-hallucination rate on missing fields. Under the hood, Aikido security guardrails enforce magic-byte file inspection, path-confined storage, and SlowAPI rate limits with zero npm vulnerabilities. That's **Repilot**: inspectable, resilient, and ready for real Reonic site visits today."*

---

## 4. Pitch Deck Slide-by-Slide Outline (7 Slides)

| Slide | Title | Key Message & Visual |
| :--- | :--- | :--- |
| **1** | **Repilot — Reonic Site Visit Copilot** | Tagline, mobile + desktop screenshot, Big Berlin Hack 2026 badge. |
| **2** | **The Installer Bottleneck** | 30–45 min dark-cellar visits -> hours of manual Reonic checklist entry -> costly missed `Zählerschrank` upgrades, `Welleternit` asbestos roofs, and return truck rolls. |
| **3** | **Meet Repilot (End-to-End Flow)** | Visual of unsorted photos + diarized transcript + generic `Checklist` JSON -> evidence-backed checklist + conflict/hazard flags + Gradium voice check-in. |
| **4** | **Inside the 4-Stage Pipeline & Tech Stack** | Embed `pipeline_flow.png`: Pixel-only Stage A (`gemini-2.5-flash`) + Chronological Stage B (`gemini-2.5-pro`) + Cross-Modal Stage C + Tavily Stage D + Nebius automatic failover. |
| **5** | **Built for German Energy Compliance** | The 6-Pillar Domain Taxonomy & 4 Signature Scenarios (Homeowner vs. Photo Conflict, TRGS 519 `Welleternit`, VDE-AR-N 4100 `Zählerschrank`, `TA Lärm` `< 5 m` & missing `HAK`). |
| **6** | **How We Know It Works (Evals & Security)** | Screenshot of `EvalDashboard` (synthetic benchmark precision/recall/zero-hallucination + ClickHouse telemetry) + Aikido security controls (magic-byte MIME, path confinement, SlowAPI, 0 vulnerabilities). |
| **7** | **What's Next for Reonic** | Direct Reonic ERP webhook sync, offline-first PWA photo queuing for zero-signal basements, and continuous active learning from planner overrides stored in ClickHouse. |
