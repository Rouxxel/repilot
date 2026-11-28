"""Deterministic Reonic Checklist engine and ConditionalAction visibility evaluator.

Implements pure evaluation of Reonic ``ConditionalAction`` visibility cascades
(``ChecklistBlock -> ChecklistSegment -> ChecklistItem``), item initialization,
AI-fillable item and image-slot catalog generation, and per-segment required
task completion metrics.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Optional

from src.models.checklist_models import (
    CheckboxItem,
    Checklist,
    ConditionalAction,
    DescriptionItem,
    FreetextItem,
    ImageItem,
    RadioItem,
    SignatureItem,
    TitleItem,
)
from src.models.visit_models import ItemResult

FILLABLE_ITEM_TYPES: set[str] = {"Radio", "Checkbox", "Freetext", "Image"}

SIGNATURE_DEFAULT_NOTE: str = "Human signature required — never AI-filled"


@dataclass(frozen=True)
class VisibilityResult:
    """Result of evaluating conditional visibility across a checklist."""

    visible_block_indices: set[int]
    visible_segment_keys: set[str]
    visible_item_ids: set[str]
    hidden_item_ids: set[str]


def segment_key(block_index: int, segment_index: int) -> str:
    """Return a deterministic composite key identifying a segment within a checklist."""
    return f"{block_index}:{segment_index}"


def is_part_filled(item_result: Optional[ItemResult], part_id: str) -> bool:
    """Return True iff the given part of a visible Radio, Checkbox, or Image item is filled.

    Hidden items (``status == "hidden"``) always return ``False`` per Reonic
    checklist semantics.
    """
    if item_result is None or item_result.status == "hidden":
        return False

    value = item_result.value
    if item_result.itemType == "Radio":
        return isinstance(value, str) and value == part_id

    if item_result.itemType == "Checkbox":
        return isinstance(value, list) and part_id in value

    if item_result.itemType == "Image":
        if not isinstance(value, dict):
            return False
        attachments = value.get(part_id)
        return isinstance(attachments, list) and len(attachments) > 0

    return False


def _evaluate_conditional_action(
    conditional_action: Optional[ConditionalAction],
    items: dict[str, ItemResult],
    hidden_item_ids: set[str],
) -> bool:
    """Evaluate a single ``ConditionalAction`` against current answers and hidden items."""
    if conditional_action is None:
        return True

    condition = conditional_action.condition
    if condition.itemId in hidden_item_ids:
        part_filled = False
    else:
        part_filled = is_part_filled(items.get(condition.itemId), condition.partId)

    condition_holds = part_filled == condition.filled
    if conditional_action.action == "show":
        return condition_holds
    return not condition_holds


def evaluate_visibility(checklist: Checklist, items: dict[str, ItemResult]) -> VisibilityResult:
    """Deterministically evaluate ``ConditionalAction`` rules in display order.

    Rules enforced (matching ``checklist.types.ts``):
    - ``action == "show"``: visible iff the condition holds.
    - ``action == "hide"``: hidden iff the condition holds.
    - A hidden block hides all of its segments and items.
    - A hidden segment hides all of its items.
    - Parts of any hidden item count as NOT filled for downstream conditions.
    """
    visible_block_indices: set[int] = set()
    visible_segment_keys: set[str] = set()
    visible_item_ids: set[str] = set()
    hidden_item_ids: set[str] = set()

    for block_idx, block in enumerate(checklist.blocks):
        block_visible = _evaluate_conditional_action(block.conditionalAction, items, hidden_item_ids)
        if block_visible:
            visible_block_indices.add(block_idx)

        for seg_idx, segment in enumerate(block.segments):
            seg_key = segment_key(block_idx, seg_idx)
            seg_visible = block_visible and _evaluate_conditional_action(
                segment.conditionalAction,
                items,
                hidden_item_ids,
            )
            if seg_visible:
                visible_segment_keys.add(seg_key)

            for item in segment.items:
                item_visible = seg_visible and _evaluate_conditional_action(
                    item.conditionalAction,
                    items,
                    hidden_item_ids,
                )
                if item_visible:
                    visible_item_ids.add(item.id)
                else:
                    hidden_item_ids.add(item.id)

    return VisibilityResult(
        visible_block_indices=visible_block_indices,
        visible_segment_keys=visible_segment_keys,
        visible_item_ids=visible_item_ids,
        hidden_item_ids=hidden_item_ids,
    )


def apply_visibility_to_items(
    checklist: Checklist,
    items: dict[str, ItemResult],
) -> dict[str, ItemResult]:
    """Re-evaluate visibility and update item statuses in place, returning ``items``.

    Hidden items are marked ``status="hidden"``. Items that were previously
    ``"hidden"`` and become visible again are restored to ``"needs_human"`` for
    ``Signature`` items or ``"missing"`` for fillable items.
    """
    visibility = evaluate_visibility(checklist, items)

    for item_id, result in list(items.items()):
        if item_id in visibility.hidden_item_ids:
            if result.status != "hidden":
                items[item_id] = result.model_copy(update={"status": "hidden"})
        elif result.status == "hidden":
            if result.itemType == "Signature":
                items[item_id] = result.model_copy(
                    update={
                        "status": "needs_human",
                        "value": None,
                        "note": result.note or SIGNATURE_DEFAULT_NOTE,
                    }
                )
            else:
                items[item_id] = result.model_copy(update={"status": "missing"})

    return items


def initialize_item_results(checklist: Checklist) -> dict[str, ItemResult]:
    """Create initial ``ItemResult`` entries for every fillable and Signature item.

    - ``Radio``, ``Checkbox``, ``Freetext``, and ``Image`` items start as ``status="missing"``.
    - ``Signature`` items start as ``status="needs_human"`` with ``value=None``.
    - Display-only items (``Title``, ``Description``, ``PlannedLayout``, ``Datasheets``,
      ``ComponentList``, ``CircuitPlan``) are excluded.
    - Applies initial ``evaluate_visibility`` so hidden items start as ``status="hidden"``.
    """
    items: dict[str, ItemResult] = {}

    for block in checklist.blocks:
        for segment in block.segments:
            for item in segment.items:
                if item.type in FILLABLE_ITEM_TYPES:
                    items[item.id] = ItemResult(
                        itemId=item.id,
                        itemType=item.type,
                        status="missing",
                        confidence=None,
                        value=None,
                        displayValue="",
                        conflictOptions=[],
                        evidence=[],
                        note=None,
                        userOverridden=False,
                    )
                elif item.type == "Signature":
                    items[item.id] = ItemResult(
                        itemId=item.id,
                        itemType="Signature",
                        status="needs_human",
                        confidence=None,
                        value=None,
                        displayValue="",
                        conflictOptions=[],
                        evidence=[],
                        note=SIGNATURE_DEFAULT_NOTE,
                        userOverridden=False,
                    )

    return apply_visibility_to_items(checklist, items)


def build_image_slot_catalog(
    checklist: Checklist,
    visible_item_ids: Optional[set[str]] = None,
) -> list[dict[str, Any]]:
    """Build a flat ordered catalog of ``ImagePart`` upload slots for vision prompting."""
    catalog: list[dict[str, Any]] = []

    for block in checklist.blocks:
        for segment in block.segments:
            for item in segment.items:
                if visible_item_ids is not None and item.id not in visible_item_ids:
                    continue
                if not isinstance(item, ImageItem):
                    continue

                for part in item.parts:
                    catalog.append(
                        {
                            "itemId": item.id,
                            "partId": part.id,
                            "blockName": block.name,
                            "segmentName": segment.name,
                            "itemTitle": item.title,
                            "partTitle": part.title,
                            "description": part.description or item.description,
                            "required": part.required,
                            "maxAttachments": part.maxAttachments,
                            "allowedAttachmentType": part.allowedAttachmentType.value,
                        }
                    )

    return catalog


def build_fillable_item_catalog(
    checklist: Checklist,
    visible_item_ids: Optional[set[str]] = None,
) -> list[dict[str, Any]]:
    """Build a structured catalog of visible fillable Radio/Checkbox/Freetext items.

    Captures preceding ``Title`` and ``Description`` display items within each
    segment as contextual cues for Stage B/C LLM prompting, while strictly
    excluding ``Image``, ``Signature``, and display-only items from the output.
    """
    catalog: list[dict[str, Any]] = []

    for block in checklist.blocks:
        for segment in block.segments:
            current_heading: Optional[str] = None
            context_notes: list[str] = []

            for item in segment.items:
                if visible_item_ids is not None and item.id not in visible_item_ids:
                    continue

                if isinstance(item, TitleItem):
                    current_heading = item.title
                    context_notes = []
                    continue

                if isinstance(item, DescriptionItem):
                    note_text = f"{item.title}: {item.description}".strip(": ")
                    if note_text:
                        context_notes.append(note_text)
                    continue

                if isinstance(item, RadioItem):
                    catalog.append(
                        {
                            "itemId": item.id,
                            "itemType": item.type,
                            "blockName": block.name,
                            "segmentName": segment.name,
                            "title": item.title,
                            "description": item.description,
                            "required": item.required,
                            "parts": [{"id": part.id, "text": part.text} for part in item.parts],
                            "sectionContext": current_heading,
                            "contextNotes": list(context_notes),
                        }
                    )
                elif isinstance(item, CheckboxItem):
                    catalog.append(
                        {
                            "itemId": item.id,
                            "itemType": item.type,
                            "blockName": block.name,
                            "segmentName": segment.name,
                            "title": item.title,
                            "description": item.description,
                            "required": any(part.required for part in item.parts),
                            "parts": [
                                {"id": part.id, "text": part.text, "required": part.required}
                                for part in item.parts
                            ],
                            "sectionContext": current_heading,
                            "contextNotes": list(context_notes),
                        }
                    )
                elif isinstance(item, FreetextItem):
                    catalog.append(
                        {
                            "itemId": item.id,
                            "itemType": item.type,
                            "blockName": block.name,
                            "segmentName": segment.name,
                            "title": item.title,
                            "description": item.description,
                            "required": item.required,
                            "isSingleLine": item.isSingleLine,
                            "parts": [],
                            "sectionContext": current_heading,
                            "contextNotes": list(context_notes),
                        }
                    )

    return catalog


def compute_segment_completion(
    checklist: Checklist,
    items: dict[str, ItemResult],
) -> list[dict[str, Any]]:
    """Compute required task counts and completion percentage for every segment."""
    visibility = evaluate_visibility(checklist, items)
    results: list[dict[str, Any]] = []

    for block_idx, block in enumerate(checklist.blocks):
        for seg_idx, segment in enumerate(block.segments):
            seg_key = segment_key(block_idx, seg_idx)
            is_visible = seg_key in visibility.visible_segment_keys
            required_tasks = 0
            completed_tasks = 0

            if is_visible:
                for item in segment.items:
                    if item.id not in visibility.visible_item_ids:
                        continue

                    item_result = items.get(item.id)

                    if isinstance(item, CheckboxItem):
                        for part in item.parts:
                            if not part.required:
                                continue
                            required_tasks += 1
                            if (
                                item_result is not None
                                and item_result.status != "conflict"
                                and is_part_filled(item_result, part.id)
                            ):
                                completed_tasks += 1
                    elif isinstance(item, ImageItem):
                        for part in item.parts:
                            if not part.required:
                                continue
                            required_tasks += 1
                            if (
                                item_result is not None
                                and item_result.status != "conflict"
                                and is_part_filled(item_result, part.id)
                            ):
                                completed_tasks += 1
                    elif isinstance(item, RadioItem):
                        if item.required:
                            required_tasks += 1
                            if (
                                item_result is not None
                                and item_result.status == "filled"
                                and isinstance(item_result.value, str)
                                and len(item_result.value.strip()) > 0
                            ):
                                completed_tasks += 1
                    elif isinstance(item, FreetextItem):
                        if item.required:
                            required_tasks += 1
                            if (
                                item_result is not None
                                and item_result.status == "filled"
                                and isinstance(item_result.value, str)
                                and len(item_result.value.strip()) > 0
                            ):
                                completed_tasks += 1
                    elif isinstance(item, SignatureItem):
                        if item.required:
                            required_tasks += 1
                            if item_result is not None and item_result.status == "filled":
                                completed_tasks += 1

            if required_tasks > 0:
                completion_percent = round((completed_tasks / required_tasks) * 100.0, 1)
            else:
                completion_percent = 100.0 if is_visible else 0.0

            results.append(
                {
                    "blockIndex": block_idx,
                    "segmentIndex": seg_idx,
                    "segmentKey": seg_key,
                    "blockName": block.name,
                    "segmentName": segment.name,
                    "visible": is_visible,
                    "requiredTasks": required_tasks,
                    "completedTasks": completed_tasks,
                    "completionPercent": completion_percent,
                }
            )

    return results
