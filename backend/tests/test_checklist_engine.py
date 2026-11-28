"""Unit tests for the deterministic Reonic checklist engine and ConditionalAction evaluator."""

from __future__ import annotations

from pathlib import Path

from src.models.checklist_models import Checklist, ChecklistParentType
from src.models.visit_models import ItemResult
from src.services.checklist_engine import (
    FILLABLE_ITEM_TYPES,
    SIGNATURE_DEFAULT_NOTE,
    apply_visibility_to_items,
    build_fillable_item_catalog,
    build_image_slot_catalog,
    compute_segment_completion,
    evaluate_visibility,
    initialize_item_results,
    is_part_filled,
    segment_key,
)

BACKEND_DIR = Path(__file__).resolve().parents[1]
CHALLENGE_CHECKLIST_PATH = (
    BACKEND_DIR.parent / "documentation" / "challenge" / "images" / "image_jsons" / "checklist.example.en.json"
)


def _make_cascade_checklist() -> Checklist:
    """Build a multi-block checklist exercising nested Block -> Segment -> Item show/hide cascades."""
    return Checklist.model_validate(
        {
            "name": "Cascade Test Checklist",
            "type": ChecklistParentType.h360Installation.value,
            "blocks": [
                {
                    "name": "Block 0: Intake",
                    "textColor": "#ffffff",
                    "backgroundColor": "#111111",
                    "segments": [
                        {
                            "name": "Segment 0.0: Root Trigger",
                            "textColor": "#ffffff",
                            "backgroundColor": "#222222",
                            "items": [
                                {
                                    "id": "title-0",
                                    "type": "Title",
                                    "title": "System Selection",
                                },
                                {
                                    "id": "desc-0",
                                    "type": "Description",
                                    "title": "Instructions",
                                    "description": "Ask customer whether PV and Heat Pump are planned.",
                                },
                                {
                                    "id": "radio-root",
                                    "type": "Radio",
                                    "title": "Install Solar PV?",
                                    "description": "",
                                    "required": True,
                                    "isDropdown": False,
                                    "parts": [
                                        {"id": "pv-yes", "text": "Yes"},
                                        {"id": "pv-no", "text": "No"},
                                    ],
                                },
                                {
                                    "id": "item-hide-when-no",
                                    "type": "Freetext",
                                    "title": "PV Notes",
                                    "description": "Hidden when PV is No",
                                    "required": False,
                                    "rows": 2,
                                    "isSingleLine": True,
                                    "conditionalAction": {
                                        "action": "hide",
                                        "condition": {
                                            "type": "partFilled",
                                            "filled": True,
                                            "itemId": "radio-root",
                                            "partId": "pv-no",
                                        },
                                    },
                                },
                                {
                                    "id": "planned-layout-0",
                                    "type": "PlannedLayout",
                                    "title": "Roof Layout",
                                    "itemsToShow": ["Roof", "Panel"],
                                },
                                {
                                    "id": "datasheets-0",
                                    "type": "Datasheets",
                                    "title": "Datasheets",
                                    "datasheetItemsToShow": ["Module"],
                                    "warrantyItemsToShow": ["Inverter"],
                                    "instructionItemsToShow": ["Heatpump"],
                                },
                                {
                                    "id": "components-0",
                                    "type": "ComponentList",
                                    "title": "Components",
                                    "itemsToShow": ["Module", "Inverter"],
                                },
                                {
                                    "id": "circuit-0",
                                    "type": "CircuitPlan",
                                    "title": "Circuit Plan",
                                },
                            ],
                        }
                    ],
                },
                {
                    "name": "Block 1: Conditional PV Block",
                    "textColor": "#ffffff",
                    "backgroundColor": "#333333",
                    "conditionalAction": {
                        "action": "show",
                        "condition": {
                            "type": "partFilled",
                            "filled": True,
                            "itemId": "radio-root",
                            "partId": "pv-yes",
                        },
                    },
                    "segments": [
                        {
                            "name": "Segment 1.0: Roof & Checks",
                            "textColor": "#ffffff",
                            "backgroundColor": "#444444",
                            "items": [
                                {
                                    "id": "chk-roof",
                                    "type": "Checkbox",
                                    "title": "Roof Features",
                                    "description": "",
                                    "parts": [
                                        {"id": "chk-asbestos", "text": "Asbestos suspected", "required": False},
                                        {"id": "chk-scaffold", "text": "Scaffolding checked", "required": True},
                                    ],
                                },
                                {
                                    "id": "img-roof",
                                    "type": "Image",
                                    "title": "Roof Photos",
                                    "description": "Upload clear roof images.",
                                    "parts": [
                                        {
                                            "id": "slot-south",
                                            "title": "South Roof",
                                            "description": "",
                                            "required": True,
                                            "maxAttachments": 5,
                                            "allowedAttachmentType": "Image",
                                        },
                                        {
                                            "id": "slot-optional",
                                            "title": "Optional Drone Shot",
                                            "description": "Aerial view if available",
                                            "required": False,
                                            "maxAttachments": 3,
                                            "allowedAttachmentType": "Image",
                                        },
                                    ],
                                },
                                {
                                    "id": "sig-pv",
                                    "type": "Signature",
                                    "title": "Consultant Signature",
                                    "description": "Sign on device",
                                    "required": True,
                                    "locksSegment": True,
                                    "signingPersonType": "User",
                                },
                            ],
                        },
                        {
                            "name": "Segment 1.1: Asbestos Follow-Up",
                            "textColor": "#ffffff",
                            "backgroundColor": "#555555",
                            "conditionalAction": {
                                "action": "show",
                                "condition": {
                                    "type": "partFilled",
                                    "filled": True,
                                    "itemId": "chk-roof",
                                    "partId": "chk-asbestos",
                                },
                            },
                            "items": [
                                {
                                    "id": "radio-asbestos-lab",
                                    "type": "Radio",
                                    "title": "Lab test required?",
                                    "description": "",
                                    "required": True,
                                    "isDropdown": False,
                                    "parts": [
                                        {"id": "lab-yes", "text": "Yes"},
                                        {"id": "lab-no", "text": "No"},
                                    ],
                                },
                                {
                                    "id": "ft-asbestos-note",
                                    "type": "Freetext",
                                    "title": "Lab Sample Details",
                                    "description": "",
                                    "required": True,
                                    "rows": 2,
                                    "isSingleLine": False,
                                    "conditionalAction": {
                                        "action": "show",
                                        "condition": {
                                            "type": "partFilled",
                                            "filled": True,
                                            "itemId": "radio-asbestos-lab",
                                            "partId": "lab-yes",
                                        },
                                    },
                                },
                            ],
                        },
                    ],
                },
                {
                    "name": "Block 2: Downstream Block Triggered by Block 1",
                    "textColor": "#ffffff",
                    "backgroundColor": "#666666",
                    "conditionalAction": {
                        "action": "show",
                        "condition": {
                            "type": "partFilled",
                            "filled": True,
                            "itemId": "radio-asbestos-lab",
                            "partId": "lab-yes",
                        },
                    },
                    "segments": [
                        {
                            "name": "Segment 2.0: Remediation",
                            "textColor": "#ffffff",
                            "backgroundColor": "#777777",
                            "items": [
                                {
                                    "id": "ft-remediation",
                                    "type": "Freetext",
                                    "title": "Remediation Plan",
                                    "description": "",
                                    "required": True,
                                    "rows": 3,
                                    "isSingleLine": False,
                                }
                            ],
                        }
                    ],
                },
                {
                    "name": "Block 3: Hidden When Image Slot Filled",
                    "textColor": "#ffffff",
                    "backgroundColor": "#888888",
                    "conditionalAction": {
                        "action": "hide",
                        "condition": {
                            "type": "partFilled",
                            "filled": True,
                            "itemId": "img-roof",
                            "partId": "slot-south",
                        },
                    },
                    "segments": [
                        {
                            "name": "Segment 3.0: Missing Roof Photo Fallback",
                            "textColor": "#ffffff",
                            "backgroundColor": "#999999",
                            "items": [
                                {
                                    "id": "ft-no-roof-photo",
                                    "type": "Freetext",
                                    "title": "Reason roof photo missing",
                                    "description": "",
                                    "required": False,
                                    "rows": 2,
                                    "isSingleLine": True,
                                }
                            ],
                        }
                    ],
                },
            ],
        }
    )


def test_fillable_item_types_excludes_signature_and_display_only_items() -> None:
    """Verify FILLABLE_ITEM_TYPES strictly includes only Radio, Checkbox, Freetext, and Image."""
    assert FILLABLE_ITEM_TYPES == {"Radio", "Checkbox", "Freetext", "Image"}
    for non_fillable in (
        "Signature",
        "Title",
        "Description",
        "PlannedLayout",
        "Datasheets",
        "ComponentList",
        "CircuitPlan",
    ):
        assert non_fillable not in FILLABLE_ITEM_TYPES


def test_is_part_filled_across_item_types_and_hidden_status() -> None:
    """Verify is_part_filled handles Radio, Checkbox, Image, non-part types, and hidden items."""
    assert is_part_filled(None, "p1") is False

    radio_filled = ItemResult(itemId="r1", itemType="Radio", status="filled", value="p1")
    assert is_part_filled(radio_filled, "p1") is True
    assert is_part_filled(radio_filled, "p2") is False

    radio_hidden = radio_filled.model_copy(update={"status": "hidden"})
    assert is_part_filled(radio_hidden, "p1") is False

    chk_filled = ItemResult(itemId="c1", itemType="Checkbox", status="filled", value=["p1", "p3"])
    assert is_part_filled(chk_filled, "p1") is True
    assert is_part_filled(chk_filled, "p2") is False
    assert is_part_filled(chk_filled.model_copy(update={"status": "hidden"}), "p1") is False

    img_filled = ItemResult(
        itemId="i1",
        itemType="Image",
        status="filled",
        value={"slot-a": ["photo-1"], "slot-empty": []},
    )
    assert is_part_filled(img_filled, "slot-a") is True
    assert is_part_filled(img_filled, "slot-empty") is False
    assert is_part_filled(img_filled, "slot-missing") is False
    assert is_part_filled(img_filled.model_copy(update={"status": "hidden"}), "slot-a") is False

    ft = ItemResult(itemId="f1", itemType="Freetext", status="filled", value="hello")
    sig = ItemResult(itemId="s1", itemType="Signature", status="needs_human", value=None)
    assert is_part_filled(ft, "hello") is False
    assert is_part_filled(sig, "s1") is False


def test_initialize_item_results_and_visibility_cascades() -> None:
    """Verify initial statuses, nested show/hide cascades, and hidden-item non-filled rule."""
    checklist = _make_cascade_checklist()
    items = initialize_item_results(checklist)

    # Display-only items must never appear in items
    for display_id in ("title-0", "desc-0", "planned-layout-0", "datasheets-0", "components-0", "circuit-0"):
        assert display_id not in items

    # Initially radio-root is unfilled => Block 1 & Block 2 hidden; Block 0 & Block 3 visible
    assert items["radio-root"].status == "missing"
    assert items["item-hide-when-no"].status == "missing"
    assert items["chk-roof"].status == "hidden"
    assert items["img-roof"].status == "hidden"
    assert items["sig-pv"].status == "hidden"
    assert items["sig-pv"].value is None
    assert items["sig-pv"].note == SIGNATURE_DEFAULT_NOTE
    assert items["ft-remediation"].status == "hidden"
    assert items["ft-no-roof-photo"].status == "missing"

    # Set radio-root = pv-yes => Block 1 becomes visible; sig-pv restores to needs_human!
    items["radio-root"] = items["radio-root"].model_copy(update={"status": "filled", "value": "pv-yes"})
    apply_visibility_to_items(checklist, items)

    assert items["chk-roof"].status == "missing"
    assert items["img-roof"].status == "missing"
    assert items["sig-pv"].status == "needs_human"
    assert items["sig-pv"].value is None
    # Segment 1.1 still hidden because chk-asbestos not checked
    assert items["radio-asbestos-lab"].status == "hidden"
    assert items["ft-asbestos-note"].status == "hidden"
    assert items["ft-remediation"].status == "hidden"

    # Check chk-asbestos and set radio-asbestos-lab = lab-yes => Segment 1.1 & Block 2 become visible
    items["chk-roof"] = items["chk-roof"].model_copy(update={"status": "filled", "value": ["chk-asbestos"]})
    apply_visibility_to_items(checklist, items)
    assert items["radio-asbestos-lab"].status == "missing"
    assert items["ft-asbestos-note"].status == "hidden"

    items["radio-asbestos-lab"] = items["radio-asbestos-lab"].model_copy(
        update={"status": "filled", "value": "lab-yes"}
    )
    items["img-roof"] = items["img-roof"].model_copy(
        update={"status": "filled", "value": {"slot-south": ["photo-1"]}}
    )
    vis = evaluate_visibility(checklist, items)
    assert vis.visible_block_indices == {0, 1, 2}
    assert segment_key(1, 1) in vis.visible_segment_keys
    assert "ft-asbestos-note" in vis.visible_item_ids
    assert "ft-remediation" in vis.visible_item_ids
    # Block 3 hidden because img-roof slot-south is filled
    assert 3 not in vis.visible_block_indices
    assert "ft-no-roof-photo" in vis.hidden_item_ids

    # CRITICAL CASCADE: Now flip radio-root to pv-no WITHOUT clearing inner values in Block 1!
    # Block 1 becomes hidden -> chk-roof, img-roof, radio-asbestos-lab are all hidden ->
    # their parts MUST count as NOT filled -> Block 2 hides AND Block 3 becomes visible again!
    items["radio-root"] = items["radio-root"].model_copy(update={"status": "filled", "value": "pv-no"})
    vis_after_hide = evaluate_visibility(checklist, items)
    assert vis_after_hide.visible_block_indices == {0, 3}
    assert "item-hide-when-no" in vis_after_hide.hidden_item_ids
    assert "chk-roof" in vis_after_hide.hidden_item_ids
    assert "radio-asbestos-lab" in vis_after_hide.hidden_item_ids
    assert "ft-remediation" in vis_after_hide.hidden_item_ids
    assert "ft-no-roof-photo" in vis_after_hide.visible_item_ids

    apply_visibility_to_items(checklist, items)
    assert items["item-hide-when-no"].status == "hidden"
    assert items["sig-pv"].status == "hidden"
    assert items["ft-remediation"].status == "hidden"
    assert items["ft-no-roof-photo"].status == "missing"


def test_catalog_builders_and_context_extraction() -> None:
    """Verify image slot catalog and fillable item catalog respect visibility and capture context."""
    checklist = _make_cascade_checklist()
    items = initialize_item_results(checklist)
    items["radio-root"] = items["radio-root"].model_copy(update={"status": "filled", "value": "pv-yes"})
    vis = evaluate_visibility(checklist, items)

    img_slots = build_image_slot_catalog(checklist, visible_item_ids=vis.visible_item_ids)
    assert len(img_slots) == 2
    assert img_slots[0] == {
        "itemId": "img-roof",
        "partId": "slot-south",
        "blockName": "Block 1: Conditional PV Block",
        "segmentName": "Segment 1.0: Roof & Checks",
        "itemTitle": "Roof Photos",
        "partTitle": "South Roof",
        "description": "Upload clear roof images.",
        "required": True,
        "maxAttachments": 5,
        "allowedAttachmentType": "Image",
    }
    assert img_slots[1]["description"] == "Aerial view if available"
    assert img_slots[1]["required"] is False

    # When img-roof is hidden, visible image slot catalog is empty
    hidden_vis = evaluate_visibility(checklist, initialize_item_results(checklist))
    assert build_image_slot_catalog(checklist, visible_item_ids=hidden_vis.visible_item_ids) == []

    fillable = build_fillable_item_catalog(checklist, visible_item_ids=vis.visible_item_ids)
    fillable_ids = [entry["itemId"] for entry in fillable]
    assert fillable_ids == ["radio-root", "item-hide-when-no", "chk-roof", "ft-no-roof-photo"]
    # Signature, Image, and display-only items must never be in fillable catalog
    assert "img-roof" not in fillable_ids
    assert "sig-pv" not in fillable_ids
    assert "planned-layout-0" not in fillable_ids

    root_entry = fillable[0]
    assert root_entry["sectionContext"] == "System Selection"
    assert root_entry["contextNotes"] == ["Instructions: Ask customer whether PV and Heat Pump are planned."]
    assert root_entry["parts"] == [{"id": "pv-yes", "text": "Yes"}, {"id": "pv-no", "text": "No"}]


def test_compute_segment_completion_rules() -> None:
    """Verify per-segment required task counting, conflict exclusion, and hidden segment handling."""
    checklist = _make_cascade_checklist()
    items = initialize_item_results(checklist)
    items["radio-root"] = items["radio-root"].model_copy(update={"status": "filled", "value": "pv-yes"})
    apply_visibility_to_items(checklist, items)

    # In Segment 1.0: required tasks = chk-scaffold (1) + slot-south (1) + sig-pv (1) = 3
    # Initially 0/3 completed.
    completion = compute_segment_completion(checklist, items)
    by_key = {entry["segmentKey"]: entry for entry in completion}

    assert by_key["0:0"]["visible"] is True
    assert by_key["0:0"]["requiredTasks"] == 1
    assert by_key["0:0"]["completedTasks"] == 1
    assert by_key["0:0"]["completionPercent"] == 100.0

    assert by_key["1:0"]["visible"] is True
    assert by_key["1:0"]["requiredTasks"] == 3
    assert by_key["1:0"]["completedTasks"] == 0
    assert by_key["1:0"]["completionPercent"] == 0.0

    assert by_key["1:1"]["visible"] is False
    assert by_key["1:1"]["requiredTasks"] == 0
    assert by_key["1:1"]["completionPercent"] == 0.0

    # Complete chk-scaffold & slot-south; leave sig-pv as needs_human => 2/3 (66.7%)
    items["chk-roof"] = items["chk-roof"].model_copy(update={"status": "filled", "value": ["chk-scaffold"]})
    items["img-roof"] = items["img-roof"].model_copy(
        update={"status": "filled", "value": {"slot-south": ["p-1"]}}
    )
    by_key_after = {entry["segmentKey"]: entry for entry in compute_segment_completion(checklist, items)}
    assert by_key_after["1:0"]["completedTasks"] == 2
    assert by_key_after["1:0"]["completionPercent"] == 66.7

    # Conflicted checkbox does NOT count as completed
    items["chk-roof"] = items["chk-roof"].model_copy(update={"status": "conflict"})
    by_key_conflict = {entry["segmentKey"]: entry for entry in compute_segment_completion(checklist, items)}
    assert by_key_conflict["1:0"]["completedTasks"] == 1
    assert by_key_conflict["1:0"]["completionPercent"] == 33.3


def test_real_reonic_checklist_example_initialization_and_catalogs() -> None:
    """Verify engine handles the real challenge checklist.example.en.json cleanly."""
    checklist = Checklist.model_validate_json(CHALLENGE_CHECKLIST_PATH.read_text(encoding="utf-8"))
    items = initialize_item_results(checklist)
    visibility = evaluate_visibility(checklist, items)

    assert len(items) > 0
    assert len(visibility.visible_item_ids) > 0

    signature_items = [res for res in items.values() if res.itemType == "Signature"]
    assert len(signature_items) >= 1
    for sig in signature_items:
        assert sig.status in {"needs_human", "hidden"}
        assert sig.value is None

    image_slots = build_image_slot_catalog(checklist)
    fillable_items = build_fillable_item_catalog(checklist)
    assert len(image_slots) > 0
    assert len(fillable_items) > 0
    assert all(entry["itemType"] in {"Radio", "Checkbox", "Freetext"} for entry in fillable_items)
