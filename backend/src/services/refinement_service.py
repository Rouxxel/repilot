"""Human-in-the-loop refinement service for field edits, 1-tap conflict resolution, and voice/incremental updates."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Optional, Union

from src.models.checklist_models import (
    CheckboxItem,
    Checklist,
    FreetextItem,
    ImageItem,
    RadioItem,
    SignatureItem,
)
from src.models.visit_models import (
    ItemResult,
    ItemStatus,
    ItemValue,
    PatchItemRequest,
    SupplementalNote,
    VisitSession,
)
from src.resources.analytics.clickhouse_service import ClickHouseService
from src.resources.store.visit_store import VisitStore, visit_store
from src.services.checklist_engine import (
    apply_visibility_to_items,
    evaluate_visibility,
    initialize_item_results,
)
from src.services.integrations.tavily_service import TavilyService
from src.services.pipeline.orchestrator_pipeline import run_visit_pipeline
from src.services.pipeline.transcript_stage import parse_spoken_field_overrides


def _utc_now_iso() -> str:
    """Return an ISO-8601 UTC timestamp with Z suffix."""
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _find_checklist_item(
    checklist: Checklist,
    item_id: str,
) -> Optional[Union[RadioItem, CheckboxItem, FreetextItem, ImageItem, SignatureItem]]:
    """Locate a fillable or Signature item definition in a Checklist by itemId."""
    for block in checklist.blocks:
        for segment in block.segments:
            for item in segment.items:
                if item.id == item_id and isinstance(
                    item,
                    (RadioItem, CheckboxItem, FreetextItem, ImageItem, SignatureItem),
                ):
                    return item
    return None


def _normalize_patch_value(
    item: Union[RadioItem, CheckboxItem, FreetextItem, ImageItem],
    raw_value: ItemValue,
) -> tuple[ItemValue, str, bool]:
    """Validate and normalize a patched value, returning (normalized_value, display_value, is_filled)."""
    if isinstance(item, RadioItem):
        if raw_value is None:
            return None, "", False
        if not isinstance(raw_value, str):
            raise ValueError(f"Radio item '{item.id}' expects a string part ID or None.")
        stripped = raw_value.strip()
        if not stripped:
            return None, "", False
        for part in item.parts:
            if part.id == stripped or part.text.strip().lower() == stripped.lower():
                return part.id, part.text, True
        valid_ids = [part.id for part in item.parts]
        raise ValueError(f"Invalid Radio value '{raw_value}' for item '{item.id}'. Expected one of {valid_ids}.")

    if isinstance(item, CheckboxItem):
        if raw_value is None:
            return [], "", False
        candidates = raw_value if isinstance(raw_value, list) else [raw_value]
        resolved_ids: list[str] = []
        resolved_texts: list[str] = []
        for candidate in candidates:
            if not isinstance(candidate, str):
                raise ValueError(f"Checkbox item '{item.id}' expects a list of part IDs.")
            stripped = candidate.strip()
            if not stripped:
                continue
            matched = next(
                (
                    (part.id, part.text)
                    for part in item.parts
                    if part.id == stripped or part.text.strip().lower() == stripped.lower()
                ),
                None,
            )
            if matched is None:
                valid_ids = [part.id for part in item.parts]
                raise ValueError(
                    f"Invalid Checkbox value '{candidate}' for item '{item.id}'. Expected subset of {valid_ids}."
                )
            if matched[0] not in resolved_ids:
                resolved_ids.append(matched[0])
                resolved_texts.append(matched[1])
        return resolved_ids, ", ".join(resolved_texts), len(resolved_ids) > 0

    if isinstance(item, FreetextItem):
        if raw_value is None:
            return None, "", False
        if not isinstance(raw_value, str):
            raise ValueError(f"Freetext item '{item.id}' expects a string value or None.")
        cleaned = raw_value.strip()
        return (cleaned if cleaned else None), cleaned, bool(cleaned)

    if isinstance(item, ImageItem):
        if raw_value is None:
            return None, "", False
        if not isinstance(raw_value, dict):
            raise ValueError(f"Image item '{item.id}' expects a mapping of partId -> list[photoId] or None.")
        valid_part_ids = {part.id for part in item.parts}
        normalized_map: dict[str, list[str]] = {}
        total_photos = 0
        for part_id, photo_ids in raw_value.items():
            if part_id not in valid_part_ids:
                raise ValueError(f"Invalid ImagePart '{part_id}' for Image item '{item.id}'.")
            if not isinstance(photo_ids, list) or not all(isinstance(pid, str) for pid in photo_ids):
                raise ValueError(f"ImagePart '{part_id}' must map to a list of photo IDs.")
            cleaned_ids = [pid.strip() for pid in photo_ids if pid.strip()]
            if cleaned_ids:
                normalized_map[part_id] = cleaned_ids
                total_photos += len(cleaned_ids)
        if total_photos == 0:
            return None, "", False
        required_parts = [part.id for part in item.parts if part.required]
        all_required = all(bool(normalized_map.get(pid)) for pid in required_parts)
        return normalized_map, f"{total_photos} photo(s) assigned", all_required

    raise ValueError(f"Unsupported item type for patch: '{item.type}'.")


def apply_item_patch(
    session: VisitSession,
    item_id: str,
    patch: PatchItemRequest,
    *,
    store: Optional[VisitStore] = None,
    persist: bool = True,
) -> VisitSession:
    """Apply a manual consultant field edit or 1-tap conflict resolution to a VisitSession.

    - Rejects editing ``Signature`` items so device-signature protection is never bypassed.
    - Sets ``userOverridden=True`` and clears ``conflictOptions`` when resolved.
    - Marks matching ``FlagItem`` entries as ``resolved=True`` when ``resolveRelatedFlags=True``.
    - Re-evaluates ``ConditionalAction`` visibility across all blocks, segments, and items.
    """
    item_def = _find_checklist_item(session.checklist, item_id)
    if item_def is None:
        raise KeyError(f"Checklist item '{item_id}' not found in visit '{session.visitId}'.")

    if isinstance(item_def, SignatureItem):
        raise ValueError(
            f"Signature item '{item_id}' requires a human device signature and cannot be edited via item patch."
        )

    normalized_value, display_value, is_filled = _normalize_patch_value(item_def, patch.value)

    if patch.status is not None:
        if patch.status == "needs_human":
            raise ValueError("Only Signature items may carry status='needs_human'.")
        new_status: ItemStatus = patch.status
    else:
        new_status = "filled" if is_filled else "missing"

    items = initialize_item_results(session.checklist)
    for existing_id, existing_result in session.items.items():
        if existing_id in items:
            items[existing_id] = existing_result.model_copy(deep=True)

    current = items[item_id]
    updated_item = current.model_copy(
        update={
            "value": normalized_value,
            "displayValue": display_value,
            "status": new_status,
            "confidence": 1.0 if new_status == "filled" else None,
            "conflictOptions": [] if new_status != "conflict" else list(current.conflictOptions),
            "note": patch.note if patch.note is not None else current.note,
            "userOverridden": True,
        }
    )
    items[item_id] = updated_item

    # Re-evaluate ConditionalAction visibility cascade
    items = apply_visibility_to_items(session.checklist, items)

    # Mark matching flags resolved when requested and item is now filled
    updated_flags = []
    for flag in session.flags:
        if patch.resolveRelatedFlags and new_status == "filled" and item_id in flag.relatedItemIds:
            updated_flags.append(flag.model_copy(update={"resolved": True}))
        else:
            updated_flags.append(flag)

    updated_session = session.model_copy(
        update={
            "items": items,
            "flags": updated_flags,
            "updatedAt": _utc_now_iso(),
        }
    )

    if persist:
        (store or visit_store).save(updated_session)

    return updated_session


async def reanalyze_visit_incrementally(
    session: VisitSession,
    *,
    router: Optional[Any] = None,
    tavily: Optional[TavilyService] = None,
    telemetry: Optional[ClickHouseService] = None,
    store: Optional[VisitStore] = None,
    photo_bytes_by_id: Optional[dict[str, tuple[bytes, str]]] = None,
    persist: bool = True,
) -> VisitSession:
    """Re-run the multimodal pipeline incrementally while preserving all ``userOverridden=True`` items."""
    return await run_visit_pipeline(
        session=session,
        router=router,
        tavily=tavily,
        telemetry=telemetry,
        store=store,
        photo_bytes_by_id=photo_bytes_by_id,
        persist=persist,
    )


async def apply_voice_note_refinement(
    session: VisitSession,
    transcript_text: str,
    *,
    source_id: Optional[str] = None,
    router: Optional[Any] = None,
    tavily: Optional[TavilyService] = None,
    telemetry: Optional[ClickHouseService] = None,
    store: Optional[VisitStore] = None,
    photo_bytes_by_id: Optional[dict[str, tuple[bytes, str]]] = None,
    persist: bool = True,
    reanalyze_unmatched: bool = True,
) -> tuple[VisitSession, list[str]]:
    """Process a spoken consultant voice note: apply explicit field overrides and incrementally re-evaluate."""
    cleaned_text = transcript_text.strip()
    if not cleaned_text:
        raise ValueError("Voice note transcript text must not be empty.")

    now = _utc_now_iso()
    note_id = source_id or f"voice_{uuid.uuid4().hex[:8]}"
    new_note = SupplementalNote(
        sourceId=note_id,
        kind="voice_note",
        text=cleaned_text,
        createdAt=now,
    )

    working_session = session.model_copy(
        update={
            "supplementalNotes": [*session.supplementalNotes, new_note],
            "updatedAt": now,
        }
    )

    working_items: dict[str, ItemResult] = initialize_item_results(working_session.checklist)
    for existing_id, existing_result in working_session.items.items():
        if existing_id in working_items:
            working_items[existing_id] = existing_result.model_copy(deep=True)

    visibility = evaluate_visibility(working_session.checklist, working_items)
    command_result = await parse_spoken_field_overrides(
        command_text=cleaned_text,
        checklist=working_session.checklist,
        visible_item_ids=visibility.visible_item_ids,
        source_id=note_id,
        created_at=now,
        router=router,
    )

    applied_updates: list[str] = []
    updated_item_ids: set[str] = set()

    for override in command_result.overrides:
        if override.itemId not in working_items:
            continue
        current = working_items[override.itemId]
        if current.itemType == "Signature":
            continue

        working_items[override.itemId] = current.model_copy(
            update={
                "value": override.value,
                "displayValue": override.displayValue,
                "status": "filled",
                "confidence": override.confidence,
                "conflictOptions": [],
                "evidence": [*current.evidence, override.evidence],
                "note": override.reasoning or current.note,
                "userOverridden": True,
            }
        )
        updated_item_ids.add(override.itemId)
        applied_updates.append(f"{override.itemTitle}: {override.displayValue}")

    working_items = apply_visibility_to_items(working_session.checklist, working_items)
    updated_flags = [
        flag.model_copy(update={"resolved": True})
        if any(iid in updated_item_ids for iid in flag.relatedItemIds)
        else flag
        for flag in working_session.flags
    ]

    working_session = working_session.model_copy(
        update={
            "items": working_items,
            "flags": updated_flags,
            "updatedAt": _utc_now_iso(),
        }
    )

    if reanalyze_unmatched and (not command_result.overrides or command_result.unmatchedInstructions):
        working_session = await reanalyze_visit_incrementally(
            working_session,
            router=router,
            tavily=tavily,
            telemetry=telemetry,
            store=store,
            photo_bytes_by_id=photo_bytes_by_id,
            persist=persist,
        )
    elif persist:
        (store or visit_store).save(working_session)

    return working_session, applied_updates
