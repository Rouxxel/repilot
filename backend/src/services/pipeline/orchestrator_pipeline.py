"""Multi-stage site-visit analysis orchestrator coordinating Stages 1 -> A & B -> C -> D -> Telemetry."""

from __future__ import annotations

import asyncio
import time
import uuid
from collections import Counter
from datetime import datetime, timezone
from typing import Any, Optional

from src.models.eval_models import TelemetryRecord
from src.models.visit_models import StageTrace, VisitSession
from src.resources.analytics.clickhouse_service import ClickHouseService, clickhouse_service
from src.resources.store.visit_store import VisitStore, visit_store
from src.services.checklist_engine import (
    apply_visibility_to_items,
    build_fillable_item_catalog,
    build_image_slot_catalog,
    evaluate_visibility,
    initialize_item_results,
)
from src.services.integrations.tavily_service import TavilyService, tavily_service
from src.services.pipeline.synthesis_stage import run_synthesis_stage
from src.services.pipeline.transcript_stage import extract_transcript_claims
from src.services.pipeline.vision_stage import DEFAULT_VISION_CONCURRENCY, run_vision_stage
from src.utils.custom_logger import log_handler


def _utc_now_iso() -> str:
    """Return an ISO-8601 UTC timestamp with Z suffix."""
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _build_telemetry_record(
    session: VisitSession,
    total_duration_ms: int,
) -> tuple[TelemetryRecord, dict[str, int]]:
    """Aggregate pipeline metrics from a completed VisitSession into a TelemetryRecord."""
    filled_count = sum(1 for r in session.items.values() if r.status == "filled")
    missing_count = sum(1 for r in session.items.values() if r.status == "missing")
    conflict_count = sum(1 for r in session.items.values() if r.status == "conflict")

    confidences = [r.confidence for r in session.items.values() if r.confidence is not None]
    average_confidence = round(sum(confidences) / len(confidences), 4) if confidences else 0.0

    primary_provider = "deterministic"
    for trace in session.pipelineTrace:
        if trace.provider in ("gemini", "nebius"):
            primary_provider = trace.provider
            break

    fallback_used = any(trace.fallbackUsed for trace in session.pipelineTrace)
    flag_categories = dict(Counter(flag.category for flag in session.flags))

    record = TelemetryRecord(
        runId=f"run_{uuid.uuid4().hex[:12]}",
        visitId=session.visitId,
        createdAt=_utc_now_iso(),
        totalDurationMs=max(0, int(total_duration_ms)),
        photoCount=len(session.photos),
        filledCount=filled_count,
        missingCount=missing_count,
        conflictCount=conflict_count,
        flagCount=len(session.flags),
        averageConfidence=average_confidence,
        primaryProvider=primary_provider,
        fallbackUsed=fallback_used,
    )
    return record, flag_categories


def _merge_resolved_flag_states(
    previous_session: VisitSession,
    new_flags: list[Any],
    final_items: dict[str, Any],
) -> list[Any]:
    """Preserve resolved=True on flags whose related items are now overridden and filled."""
    previously_resolved_ids = {flag.flagId for flag in previous_session.flags if flag.resolved}
    updated_flags = []
    for flag in new_flags:
        all_related_overridden_filled = bool(flag.relatedItemIds) and all(
            (item := final_items.get(iid)) is not None
            and item.userOverridden
            and item.status == "filled"
            for iid in flag.relatedItemIds
        )
        if flag.flagId in previously_resolved_ids or all_related_overridden_filled:
            updated_flags.append(flag.model_copy(update={"resolved": True}))
        else:
            updated_flags.append(flag)
    return updated_flags


async def run_visit_pipeline(
    session: VisitSession,
    *,
    router: Optional[Any] = None,
    tavily: Optional[TavilyService] = None,
    telemetry: Optional[ClickHouseService] = None,
    store: Optional[VisitStore] = None,
    photo_bytes_by_id: Optional[dict[str, tuple[bytes, str]]] = None,
    persist: bool = True,
    max_vision_concurrency: int = DEFAULT_VISION_CONCURRENCY,
) -> VisitSession:
    """Execute the full multimodal analysis pipeline on a VisitSession.

    Stages executed:
      1. ``checklist_index``: index checklist items, image slots, and initial visibility.
      2. ``vision_quality`` (Stage A) & ``transcript_extraction`` (Stage B) concurrently via ``asyncio.gather``.
      3. ``cross_modal_synthesis`` (Stage C): reconcile evidence, guardrails, and domain hazards.
      4. ``regulatory_grounding`` (Stage D): enrich high/medium flags via Tavily / curated rules.
      5. ``ConditionalAction`` visibility pass over synthesized items.
      6. Persist ``VisitSession`` and record ``TelemetryRecord`` (non-fatal if telemetry fails).
    """
    pipeline_started = time.perf_counter()
    active_tavily = tavily or tavily_service
    active_telemetry = telemetry or clickhouse_service
    active_store = store or visit_store

    def _persist_stage(stage_name: str) -> None:
        if not persist:
            return
        try:
            active_store.save(
                session.model_copy(
                    update={
                        "analysisStatus": "running",
                        "currentStage": stage_name,
                        "updatedAt": _utc_now_iso(),
                    }
                )
            )
        except Exception as stage_exc:
            log_handler.warning(
                f"Failed to persist stage '{stage_name}' for visit '{session.visitId}': {stage_exc}"
            )

    try:
        # Stage 1: Checklist Index & Initial Visibility
        _persist_stage("checklist_index")
        stage1_started = time.perf_counter()
        working_items = initialize_item_results(session.checklist)
        for item_id, existing in session.items.items():
            if item_id in working_items and existing.userOverridden and existing.itemType != "Signature":
                working_items[item_id] = existing.model_copy(deep=True)

        initial_visibility = evaluate_visibility(session.checklist, working_items)
        fillable_catalog = build_fillable_item_catalog(
            session.checklist,
            visible_item_ids=initial_visibility.visible_item_ids,
        )
        image_slot_catalog = build_image_slot_catalog(
            session.checklist,
            visible_item_ids=initial_visibility.visible_item_ids,
        )
        stage1_duration_ms = max(0, int(round((time.perf_counter() - stage1_started) * 1000)))
        index_trace = StageTrace(
            stage="checklist_index",
            provider="deterministic",
            model="checklist_engine",
            durationMs=stage1_duration_ms,
            fallbackUsed=False,
            summary={
                "totalBlocks": len(session.checklist.blocks),
                "visibleItemCount": len(initial_visibility.visible_item_ids),
                "hiddenItemCount": len(initial_visibility.hidden_item_ids),
                "fillableItemCount": len(fillable_catalog),
                "imageSlotCount": len(image_slot_catalog),
                "preservedOverrideCount": sum(1 for r in working_items.values() if r.userOverridden),
            },
        )

        # Stage A & Stage B concurrently
        _persist_stage("vision_and_transcript")
        vision_coro = run_vision_stage(
            checklist=session.checklist,
            photos=session.photos,
            router=router,
            photo_bytes_by_id=photo_bytes_by_id,
            visible_item_ids=initial_visibility.visible_item_ids,
            max_concurrency=max_vision_concurrency,
        )
        transcript_coro = extract_transcript_claims(
            transcript=session.transcript,
            supplemental_notes=session.supplementalNotes,
            checklist=session.checklist,
            visible_item_ids=initial_visibility.visible_item_ids,
            router=router,
        )
        vision_result, (transcript_result, transcript_trace) = await asyncio.gather(
            vision_coro,
            transcript_coro,
        )

        # Stage C: Cross-Modal Synthesis & Hazard Engine
        _persist_stage("cross_modal_synthesis")
        synthesis_result = await run_synthesis_stage(
            checklist=session.checklist,
            vision_result=vision_result,
            transcript_result=transcript_result,
            existing_items=working_items,
            visible_item_ids=initial_visibility.visible_item_ids,
            router=router,
        )

        # Stage D: Regulatory Grounding via Tavily
        _persist_stage("regulatory_grounding")
        enriched_flags, regulatory_trace = await active_tavily.enrich_flags(synthesis_result.flags)

        # Final ConditionalAction visibility pass
        final_items = apply_visibility_to_items(session.checklist, synthesis_result.items)
        final_visibility = evaluate_visibility(session.checklist, final_items)
        final_flags = _merge_resolved_flag_states(session, enriched_flags, final_items)

        # Annotate synthesis trace with final visibility counts
        all_block_indices = set(range(len(session.checklist.blocks)))
        hidden_block_indices = sorted(all_block_indices - final_visibility.visible_block_indices)
        all_segment_keys = {
            f"{b_idx}:{s_idx}"
            for b_idx, block in enumerate(session.checklist.blocks)
            for s_idx in range(len(block.segments))
        }
        hidden_segment_keys = sorted(all_segment_keys - final_visibility.visible_segment_keys)

        final_synthesis_trace = synthesis_result.stageTrace.model_copy(
            update={
                "summary": {
                    **synthesis_result.stageTrace.summary,
                    "hiddenItemIds": sorted(final_visibility.hidden_item_ids),
                    "hiddenSegmentIds": hidden_segment_keys,
                    "hiddenBlockIds": hidden_block_indices,
                }
            }
        )

        pipeline_trace = [
            index_trace,
            vision_result.stageTrace,
            transcript_trace,
            final_synthesis_trace,
            regulatory_trace,
        ]

        updated_session = session.model_copy(
            update={
                "photos": vision_result.photos,
                "items": final_items,
                "flags": final_flags,
                "pipelineTrace": pipeline_trace,
                "analysisStatus": "completed",
                "currentStage": None,
                "updatedAt": _utc_now_iso(),
            }
        )

        if persist:
            active_store.save(updated_session)

        # Record telemetry without ever failing the pipeline request
        total_duration_ms = max(0, int(round((time.perf_counter() - pipeline_started) * 1000)))
        try:
            record, flag_categories = _build_telemetry_record(updated_session, total_duration_ms)
            active_telemetry.record_visit_run(record, flag_categories=flag_categories)
        except Exception as exc:
            log_handler.warning(f"Telemetry logging failed for visit '{session.visitId}': {exc}")

        return updated_session

    except Exception:
        failed_session = session.model_copy(
            update={
                "analysisStatus": "failed",
                "currentStage": None,
                "updatedAt": _utc_now_iso(),
            }
        )
        if persist:
            try:
                active_store.save(failed_session)
            except Exception as save_exc:
                log_handler.warning(f"Failed to persist failed status for visit '{session.visitId}': {save_exc}")
        raise
