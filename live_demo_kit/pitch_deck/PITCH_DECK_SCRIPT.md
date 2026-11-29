# Repilot — 10-Slide Pitch Deck Script & Memory Bullet Cues

Open [REPILOT_PITCH_DECK.html](file:///C:/Users/Acer/Documents/GitHub/repilot/live_demo_kit/pitch_deck/REPILOT_PITCH_DECK.html) in Chrome/Edge (`←`/`→` navigate · `N` speaker notes · `F` fullscreen) or present [REPILOT_PITCH_DECK.pdf](file:///C:/Users/Acer/Documents/GitHub/repilot/live_demo_kit/pitch_deck/REPILOT_PITCH_DECK.pdf).

---

## Slide 1 — Title & Hook (`0:00 – 0:20`)
**Memory Bullets:** `Reonic checklist.types.ts` · `Multimodal` · `100% Zero-Hallucination` · `~54s` · `0 CVEs`
> "Hi everyone — I built **Repilot**, an AI Site Visit Copilot for renewable energy installers. It turns unsorted site photos, live conversations, and hands-free voice notes into zero-hallucination, schema-valid Reonic inspection checklists in under a minute."

## Slide 2 — The Problem (Reonic Challenge) (`0:20 – 0:50`)
**Memory Bullets:** `45–60 min admin` · `Opaque filenames` · `VDE-AR-N 4100` · `§14a EnWG` · `TRGS 519` · `TA Lärm + R290` · `Photo vs. Speech Conflicts`
> "Installers don't lack demand — they lose 45 to 60 minutes per home visit sorting opaque photos and typing into 100+ field Reonic checklists, while hidden hazards like porcelain fuses, suspected asbestos roofs, or photo-vs.-homeowner contradictions cause costly installation-day surprises."

## Slide 3 — Our Solution: Repilot (`0:50 – 1:25`)
**Memory Bullets:** `Any Reonic JSON` · `Pixel-Only Sorting` · `getUserMedia Camera` · `Gradium Dictate (en,de)` · `Async HTTP 202` · `Export JSON + A4 PDF`
> "Drop in raw photos — or snap live with our desktop & mobile camera — attach a transcript or dictate via **Gradium STT**, and pick *any* Reonic `checklist.types.ts` JSON. In ~54 seconds, Repilot produces an evidence-backed inspection ready to export as Reonic JSON or a styled A4 PDF report."

## Slide 4 — Flow 1: End-to-End System Architecture (`1:25 – 2:00`)
**Diagram:** `system_architecture.png`
**Memory Bullets:** `React 19 / Vercel` · `FastAPI / Render` · `Magic-Byte MIME + SlowAPI` · `HTTP 202 Polling` · `Gemini 4 + Nebius` · `Gradium` · `Tavily` · `ClickHouse Dual-Write` · `Supabase migrations/ Ready`
> "Walking left to right: our mobile-first React 19 frontend on Vercel talks to FastAPI on Render using non-blocking HTTP 202 polling. Every upload is validated by magic bytes, orchestrated across Gemini 4 with automatic Nebius failover, enriched with Gradium and Tavily, and streamed into ClickHouse Cloud — with PostgreSQL `migrations/` ready for Supabase."

## Slide 5 — Flow 2: 4-Stage Multimodal Pipeline (`2:00 – 2:40`)
**Diagram:** `pipeline_flow.png`
**Memory Bullets:** `Stage 1 Index (~2ms)` · `Stage A+B Concurrent Gemini 4 Hydrogen` · `Filenames Stripped` · `Stage C Parallel Per-Block Gemini 4 Carbon (1024 thinking)` · `0% Hallucination + Locked Signatures` · `Stage D Disk-Cached Tavily (<5ms)`
> "Instead of one fragile prompt, Stage 1 deterministically indexes any Reonic schema in 2 ms. Stages A and B run concurrently on Gemini 4 Hydrogen — stripping filenames completely for pixel-only sorting while letting later verified measurements override earlier guesses. Stage C runs Gemini 4 Carbon in parallel per checklist block to detect contradictions and enforce 100% zero-hallucination, and Stage D grounds flags via disk-cached Tavily."

## Slide 6 — Verification, Conflicts & A4 PDF Export (`2:40 – 3:15`)
**Memory Bullets:** `Pre-Proposal Gate` · `1-Tap Conflict Resolution` · `EvidenceModal` · `Tavily Legal Citations` · `ReportLab A4 PDF + Embedded Photos`
> "In the live workspace, consultants see authentic Reonic color-coded blocks, a live Pre-Proposal Readiness Gate, 1-tap photo-vs.-transcript conflict resolution in `EvidenceModal`, live Tavily regulatory citations, and 1-click JSON or styled A4 PDF export with embedded site photos."

## Slide 7 — Flow 3: Voice Copilot & Iterative Refinement Loop (`3:15 – 3:45`)
**Diagram:** `voice_and_refinement.png`
**Memory Bullets:** `Gradium STT (en,de + German Trade Hints)` · `Gradium Streaming TTS Briefing` · `Incremental Patching` · `Homeowner Follow-Up Draft & Reply Ingest` · `Cellar Offline-Queue Auto-Sync`
> "To close remaining gaps without re-running the whole pipeline, consultants speak overrides via Gradium STT (`en,de` with German energy hints) and hear a streaming Gradium TTS gap briefing before leaving site. Offline Cellar Mode buffers captures without signal and auto-syncs, and 1-click Homeowner Follow-Up drafts emails and ingests replies straight back into the checklist."

## Slide 8 — Field Ergonomics in Action (`3:45 – 4:10`)
**Memory Bullets:** `One-Handed Mobile UX` · `Sticky 5-Action Thumb Bar` · `getUserMedia Live Camera` · `Push-to-Talk + Typed Fallback`
> "Here's how that feels on site: one-handed mobile layout with a sticky thumb bar, live rear/front camera viewfinder on both phone and desktop, and push-to-talk or quick typed notes."

## Slide 9 — Proof It Works: Trace, Evals & ClickHouse Cloud (`4:10 – 4:40`)
**Memory Bullets:** `100% Zero-Hallucination` · `86.3–88.1% Field Accuracy` · `87.5% Hazard Recall` · `3.24× Faster (201.6s → 62.2s)` · `ClickHouse Columnar OLAP` · `TLS 8443` · `2 MergeTree Tables (visit_runs, eval_benchmarks)` · `Dual-Write telemetry.jsonl`
> "Every run streams into ClickHouse Cloud MergeTree tables over TLS 8443 (dual-written with local JSONL for resilience), giving instant analytical rollups across latency, failover mix, and confidence histograms — proving 100% zero-hallucination, over 86% field accuracy, 87.5% hazard recall, and a 3.24× suite speedup."

## Slide 10 — Production Readiness & Q&A Matrix (`4:40 – 5:00`)
**Memory Bullets:** `Aikido 0 Open Findings` · `111 + 54 = 165 Tests` · `Live Vercel + Render` · `Supabase migrations/ F-17..F-19`
> "Repilot is live on Vercel and Render with 165 automated tests passing in CI and 0 open Aikido security findings. Happy to answer questions or run a live inspection!"
