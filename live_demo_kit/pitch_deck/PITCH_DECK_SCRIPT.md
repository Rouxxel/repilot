# Repilot — 5-Minute Pitch Deck Script & Keyword Cues

Open [REPILOT_PITCH_DECK.html](file:///C:/Users/Acer/Documents/GitHub/repilot/live_demo_kit/pitch_deck/REPILOT_PITCH_DECK.html) in Chrome/Edge:
- **`←` / `→`** or **`Space`**: Navigate slides
- **`N`**: Toggle on-screen Speaker Notes
- **`F`**: Fullscreen presentation mode
- **`PDF` button (or `Ctrl+P`)**: Export to a clean 8-page widescreen PDF (enable *Background graphics*)

---

## Slide 1 — Title & Hook (`0:00 – 0:20`)
**Memory Keywords:** `Reonic checklist.types.ts` · `Multimodal` · `100% Zero-Hallucination` · `~54s` · `0 CVEs`

> "Hi everyone — I built **Repilot**, an AI Site Visit Copilot for renewable energy installers. It turns messy on-site photos, recorded conversations, and hands-free voice notes into schema-validated, evidence-backed Reonic inspection checklists in under a minute."

---

## Slide 2 — The Problem (Reonic Challenge) (`0:20 – 0:55`)
**Memory Keywords:** `45–60 min admin` · `Opaque filenames` · `VDE-AR-N 4100` · `§14a EnWG` · `TRGS 519` · `TA Lärm` · `Photo vs. Speech Conflicts`

> "As Reonic's challenge highlights, solar and heat pump installers don't have a demand problem — they have an execution bottleneck. After every home visit, consultants spend **45 to 60 minutes** manually sorting opaque photos like `IMG_4821.jpg` and typing notes into 100+ field nested checklists. Even worse, missed hazards — like legacy porcelain fuses violating **VDE-AR-N 4100**, suspected **TRGS 519** asbestos roofs, **TA Lärm** noise setbacks, or contradictions between what a homeowner claims and what the photo shows — turn into expensive installation-day surprises."

---

## Slide 3 — Our Solution: Repilot (`0:55 – 1:40`)
**Memory Keywords:** `Any Reonic JSON` · `Pixel-Only Sorting` · `getUserMedia Camera` · `Gradium Dictate (en,de)` · `Async HTTP 202` · `Export JSON + A4 PDF`

> "With Repilot, the consultant drops in raw photos — or snaps them live with our desktop & mobile camera — attaches a transcript or dictates live with **Gradium STT**, and selects *any* Reonic `checklist.types.ts` JSON template. Zero hardcoded field IDs. In **~54 seconds**, Repilot returns a populated checklist where every single answer is backed by clickable evidence, unobserved fields stay `missing`, signatures stay locked for human sign-off, and the result exports cleanly to Reonic JSON or a styled **A4 PDF inspection report**."

---

## Slide 4 — Explanation of Solution: 4-Stage Multimodal Pipeline (`1:40 – 2:35`)
**Memory Keywords:** `Stage 1 Deterministic (~2ms)` · `Gemini 4 Hydrogen (A+B Concurrent)` · `Filenames Stripped` · `Gemini 4 Carbon (C Parallel Per-Block, 1024 thinking)` · `Tavily Disk Cache` · `Nebius Failover`

> "Instead of one fragile mega-prompt, Repilot uses a 4-stage pipeline:
> - **Stage 1 (~2ms, deterministic):** Indexes any Reonic `Blocks → Segments → Items → Parts` and `ConditionalAction` rules.
> - **Stages A & B (concurrent via `asyncio.gather`, ~14s):** Both run on **Gemini 4 Hydrogen**. Stage A strips filenames completely and classifies photos purely by pixels while checking glare, brightness, and obstructions. Stage B extracts timestamped transcript claims where later verified measurements override earlier guesses.
> - **Stage C (parallel per-block, ~37s):** Runs **Gemini 4 Carbon** with a `1024`-token thinking budget concurrently across PV, Heat Pump, and Grid Registration blocks — catching photo-vs.-speech conflicts and enforcing **100% zero-hallucination**.
> - **Stage D (<2s cached):** Grounds hazards concurrently via **Tavily** (cached on disk for `<5ms` repeat hits) and logs telemetry to **ClickHouse Cloud**. If Gemini ever hits `429` or `5xx`, our `ModelRouter` fails over transparently to **Nebius Token Factory** (`Nemotron-3.5-Super-VL` and `gpt-oss-120b`)."

---

## Slide 5 — Evidence Verification, Conflicts & A4 PDF Export (`2:35 – 3:20`)
**Memory Keywords:** `Pre-Proposal Gate` · `1-Tap Conflict Resolution` · `EvidenceModal` · `Tavily Legal Citations` · `ReportLab A4 PDF + Embedded Photos`

> "In the live workspace, consultants see authentic color-coded Reonic blocks, a live **Pre-Proposal Readiness Gate**, and a prioritized **Flags & Evidence Inspector** with clickable **Tavily** citations for German regulations. When audio contradicts a photo, one tap opens `EvidenceModal` to resolve it cleanly — and one click generates a styled **A4 PDF report** with embedded site photos and the full verification trail."

---

## Slide 6 — Hands-Free Field Ergonomics (`3:20 – 4:00`)
**Memory Keywords:** `Gradium STT (en,de + Domain Hints)` · `Gradium Streaming TTS Briefing` · `Cellar Offline-Queue` · `Homeowner Follow-Up Draft & Reply Ingest`

> "On site, consultants' hands are full and German concrete cellars have zero signal. Our **Gradium Voice Copilot** uses `en,de` ASR with domain hints like *Zählerschrank* and *Welleternit* so you can speak an override — like `'Boiler doorway is 89x130'` — and immediately hear a streaming **Gradium TTS** briefing of remaining gaps before driving away. When signal drops, **Cellar Offline-Queue** buffers photos and notes locally and auto-syncs on reconnect. Anything still missing becomes a 1-click **Homeowner Follow-Up** email whose reply automatically updates the checklist."

---

## Slide 7 — Proof It Works: Pipeline Trace, Evals & ClickHouse Cloud (`4:00 – 4:40`)
**Memory Keywords:** `100% Zero-Hallucination` · `86.3–88.1% Field Accuracy` · `87.5% Hazard Recall` · `3.24x Faster (201.6s → 62.2s)` · `ClickHouse Columnar OLAP` · `TLS 8443` · `2 MergeTree Tables (visit_runs, eval_benchmarks)` · `Dual-Write telemetry.jsonl`

> "We don't just claim accuracy — we measure it. Every visit and 4-scenario benchmark run streams into **ClickHouse Cloud** over TLS 8443 into two columnar `MergeTree` tables (`visit_runs` and `eval_benchmarks`), dual-written to local JSONL so the app never breaks if analytics is offline. Why ClickHouse? Columnar OLAP gives instant rollups across latency, Gemini-vs.-Nebius failover mix, confidence histograms, and top hazard categories at European installer scale. We used our own telemetry to cut our 4-scenario suite **3.24×** (`201.6s → 62.2s`) while holding **100.0% Zero-Hallucination**, **86.3%–88.1% Field Accuracy**, and **87.5% Hazard Recall**."

---

## Slide 8 — Production Readiness & Close (`4:40 – 5:00`)
**Memory Keywords:** `Aikido 0 Open Findings` · `Magic-Byte MIME` · `111 + 54 = 165 Tests` · `Live Vercel + Render`

> "Finally, Repilot is deployed live on Vercel and Render, backed by **165 automated tests** in CI and **0 open Aikido Security findings** (magic-byte file validation, path-confined atomic I/O, strict `extra='forbid'` schemas). Happy to take any questions or run a live inspection right now!"
