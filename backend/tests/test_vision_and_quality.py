"""Unit tests for Stage A: Parallel Pixel-Only Vision & Photo Quality Inspector."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any, Callable, Optional, TypeVar

from pydantic import BaseModel

from src.models.checklist_models import Checklist, ChecklistParentType
from src.models.visit_models import PhotoAsset, QualityReport, StageName, StageProvider, StageTrace
from src.services.pipeline.vision_stage import (
    PhotoQualityAssessment,
    PhotoVisionResponse,
    SlotMatchCandidate,
    VisualObservation,
    run_vision_stage,
)

T = TypeVar("T", bound=BaseModel)

BACKEND_DIR = Path(__file__).resolve().parents[1]
CHALLENGE_CHECKLIST_PATH = (
    BACKEND_DIR.parent / "documentation" / "challenge" / "images" / "image_jsons" / "checklist.example.en.json"
)

FAKE_JPEG_BYTES = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"
FAKE_PNG_BYTES = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01"


def _make_quality_and_slots_checklist(*, max_roof_attachments: int = 2) -> Checklist:
    """Build a focused Reonic checklist with Image slots and a Photo quality check CheckboxItem."""
    return Checklist.model_validate(
        {
            "name": "Stage A Vision Test Checklist",
            "type": ChecklistParentType.h360Installation.value,
            "blocks": [
                {
                    "name": "PV",
                    "textColor": "#ffffff",
                    "backgroundColor": "#111111",
                    "segments": [
                        {
                            "name": "PV: Roof & Meter",
                            "textColor": "#ffffff",
                            "backgroundColor": "#222222",
                            "items": [
                                {
                                    "id": "img-roof",
                                    "type": "Image",
                                    "title": "Photos of the roof surfaces",
                                    "description": "Capture roof pitch, tiles, and obstructions.",
                                    "parts": [
                                        {
                                            "id": "part-roof-cover",
                                            "title": "Roof surfaces to cover",
                                            "description": "Main solar roof plane",
                                            "required": True,
                                            "maxAttachments": max_roof_attachments,
                                            "allowedAttachmentType": "Image",
                                        }
                                    ],
                                },
                                {
                                    "id": "img-meter",
                                    "type": "Image",
                                    "title": "Photos of the meter cabinet",
                                    "description": "Open meter cabinet showing fuses and SLS/SPD.",
                                    "parts": [
                                        {
                                            "id": "part-meter-open",
                                            "title": "Open meter cabinet",
                                            "description": "Full view of Zählerschrank",
                                            "required": True,
                                            "maxAttachments": 2,
                                            "allowedAttachmentType": "Image",
                                        }
                                    ],
                                },
                                {
                                    "id": "chk-photo-quality",
                                    "type": "Checkbox",
                                    "title": "Photo quality check",
                                    "description": "Verify uploaded photos meet grid-operator standards.",
                                    "parts": [
                                        {
                                            "id": "q-no-reflections",
                                            "text": "No distracting reflections",
                                            "required": True,
                                        },
                                        {
                                            "id": "q-brightness",
                                            "text": "Correct brightness (adjust the brightness settings)",
                                            "required": True,
                                        },
                                        {
                                            "id": "q-no-fingers",
                                            "text": "No fingers, shadows or other objects in the picture",
                                            "required": True,
                                        },
                                        {
                                            "id": "q-angles",
                                            "text": "Important areas photographed from different angles",
                                            "required": True,
                                        },
                                    ],
                                },
                            ],
                        }
                    ],
                }
            ],
        }
    )


def _make_photo(
    photo_id: str,
    file_name: str,
    *,
    storage_path: Optional[str] = None,
) -> PhotoAsset:
    """Create an uninspected PhotoAsset fixture."""
    return PhotoAsset(
        photoId=photo_id,
        fileName=file_name,
        url=f"/uploads/{photo_id}/{file_name}",
        storagePath=storage_path,
        quality=QualityReport(
            noReflections=True,
            correctBrightness=True,
            noFingersOrObstructions=True,
            issues=[],
        ),
    )


class StubModelRouter:
    """Deterministic async test double for ModelRouter.generate_structured_vision."""

    def __init__(
        self,
        handler: Callable[[bytes, str, str, int], Any],
        *,
        provider: StageProvider = "gemini",
        model: str = "gemini-2.5-flash",
        fallback_used: bool = False,
        delay_seconds: float = 0.0,
    ) -> None:
        self._handler = handler
        self._provider = provider
        self._model = model
        self._fallback_used = fallback_used
        self._delay_seconds = delay_seconds
        self.calls: list[dict[str, Any]] = []
        self.active_calls = 0
        self.peak_concurrency = 0

    async def generate_structured_vision(
        self,
        stage: StageName,
        image_bytes: bytes,
        mime_type: str,
        prompt: str,
        response_model: type[T],
    ) -> tuple[T, StageTrace]:
        call_index = len(self.calls)
        self.calls.append(
            {
                "stage": stage,
                "image_bytes": image_bytes,
                "mime_type": mime_type,
                "prompt": prompt,
                "response_model": response_model,
            }
        )
        self.active_calls += 1
        self.peak_concurrency = max(self.peak_concurrency, self.active_calls)
        try:
            if self._delay_seconds > 0:
                await asyncio.sleep(self._delay_seconds)
            raw_result = self._handler(image_bytes, mime_type, prompt, call_index)
            if isinstance(raw_result, Exception):
                raise raw_result
            validated = response_model.model_validate(raw_result)
            trace = StageTrace(
                stage=stage,
                provider=self._provider,
                model=self._model,
                durationMs=12,
                fallbackUsed=self._fallback_used,
                summary={"tier": "fast_vision"},
            )
            return validated, trace
        finally:
            self.active_calls -= 1


async def test_pixel_only_prompt_strips_filenames_and_includes_german_domain_pillars() -> None:
    """Original filenames, paths, and URLs must NEVER appear in VLM prompts."""
    checklist = _make_quality_and_slots_checklist()
    photos = [
        _make_photo("p1", "Gemini_Generated_Image_abc12345.jpeg"),
        _make_photo("p2", "SECRET_ASBESTOS_ROOF_DO_NOT_LEAK.png"),
    ]
    bytes_map = {
        "p1": (FAKE_JPEG_BYTES, "image/jpeg"),
        "p2": (FAKE_PNG_BYTES, "image/png"),
    }

    def handler(_img: bytes, _mime: str, _prompt: str, idx: int) -> PhotoVisionResponse:
        return PhotoVisionResponse(
            caption=f"Roof view {idx + 1}",
            detectedCategory="roof_surface",
            domainPillar="roof_and_scaffolding",
            assignedSlots=[
                SlotMatchCandidate(itemId="img-roof", partId="part-roof-cover", confidence=0.92),
            ],
            observations=[
                VisualObservation(key="roof_shape", value="Satteldach"),
                VisualObservation(
                    key="roof_covering",
                    value="Welleternit",
                    hazardHint="asbestos_roof_suspected",
                ),
                VisualObservation(key="asbestos_suspected", value="true"),
            ],
            quality=PhotoQualityAssessment(
                noReflections=True,
                correctBrightness=True,
                noFingersOrObstructions=True,
                issues=[],
                viewAngle="wide_overview" if idx == 0 else "angled_right",
            ),
        )

    stub_router = StubModelRouter(handler)
    result = await run_vision_stage(
        checklist,
        photos,
        router=stub_router,
        photo_bytes_by_id=bytes_map,
    )

    assert len(stub_router.calls) == 2
    for call in stub_router.calls:
        prompt = call["prompt"]
        assert "Gemini_Generated_Image_abc12345" not in prompt
        assert "SECRET_ASBESTOS_ROOF_DO_NOT_LEAK" not in prompt
        assert "/uploads/" not in prompt
        assert "Welleternit" in prompt
        assert "VDE-AR-N 4100" in prompt
        assert "TA Lärm" in prompt
        assert "R290" in prompt
        assert "Aufsparrendämmung" in prompt
        assert "Typenschild" in prompt

    assert result.photos[0].extractedFacts["roof_shape"] == "Satteldach"
    assert result.photos[0].extractedFacts["asbestos_suspected"] is True
    assert result.photos[0].extractedFacts["hazard_hints"] == "asbestos_roof_suspected"
    assert result.stageTrace.stage == "vision_quality"
    assert result.stageTrace.provider == "gemini"
    assert result.stageTrace.summary["inspectedPhotos"] == 2


async def test_bounded_concurrency_and_graceful_individual_photo_failure() -> None:
    """Semaphore bounds in-flight VLM calls and isolates individual photo failures."""
    checklist = _make_quality_and_slots_checklist(max_roof_attachments=10)
    photos = [_make_photo(f"p{i}", f"hash_{i}.jpg") for i in range(1, 7)]
    bytes_map = {f"p{i}": (FAKE_JPEG_BYTES, "image/jpeg") for i in range(1, 7) if i != 5}

    def handler(_img: bytes, _mime: str, prompt: str, _idx: int) -> Any:
        if "photograph #2" in prompt:
            return RuntimeError("Transient VLM decode error")
        return PhotoVisionResponse(
            caption="Clean meter cabinet",
            detectedCategory="meter_cabinet",
            domainPillar="electrical_and_meter_cabinet",
            assignedSlots=[
                SlotMatchCandidate(itemId="img-meter", partId="part-meter-open", confidence=0.88),
            ],
            observations=[
                VisualObservation(key="sls_switch_present", value="false", hazardHint="legacy_meter_cabinet"),
            ],
            quality=PhotoQualityAssessment(
                noReflections=True,
                correctBrightness=True,
                noFingersOrObstructions=True,
                issues=[],
                viewAngle="front",
            ),
        )

    stub_router = StubModelRouter(
        handler,
        provider="nebius",
        model="Qwen/Qwen2.5-VL-72B-Instruct",
        fallback_used=True,
        delay_seconds=0.02,
    )
    result = await run_vision_stage(
        checklist,
        photos,
        router=stub_router,
        photo_bytes_by_id=bytes_map,
        max_concurrency=2,
    )

    assert stub_router.peak_concurrency <= 2
    assert stub_router.peak_concurrency == 2
    # p2 failed in VLM, p5 had missing bytes/storagePath -> 2 failed, 4 succeeded
    assert set(result.failedPhotoIds) == {"p2", "p5"}
    assert len(result.photos) == 6
    by_id = {photo.photoId: photo for photo in result.photos}
    assert by_id["p2"].detectedCategory == "inspection_failed"
    assert "inspection_failed" in by_id["p2"].quality.issues
    assert by_id["p5"].detectedCategory == "inspection_failed"
    assert by_id["p1"].detectedCategory == "meter_cabinet"
    assert by_id["p1"].extractedFacts["sls_switch_present"] is False

    assert result.stageTrace.stage == "vision_quality"
    assert result.stageTrace.provider == "nebius"
    assert result.stageTrace.fallbackUsed is True
    assert result.stageTrace.summary["totalPhotos"] == 6
    assert result.stageTrace.summary["inspectedPhotos"] == 4
    assert result.stageTrace.summary["failedPhotos"] == 2
    assert result.stageTrace.summary["maxConcurrency"] == 2


async def test_max_attachments_enforced_by_confidence_and_preserves_metadata(tmp_path: Path) -> None:
    """Only top maxAttachments photos win each slot; excess slots are pruned while keeping metadata."""
    checklist = _make_quality_and_slots_checklist(max_roof_attachments=2)
    img_path = tmp_path / "disk_photo.jpg"
    img_path.write_bytes(FAKE_JPEG_BYTES)

    photos = [
        _make_photo("p1", "a.jpg", storage_path=str(img_path)),
        _make_photo("p2", "b.jpg"),
        _make_photo("p3", "c.jpg"),
        _make_photo("p4", "d.jpg"),
    ]
    # p1 loads from storagePath on disk; p2-p4 load from in-memory bytes_map
    bytes_map = {
        "p2": (FAKE_JPEG_BYTES, "image/jpeg"),
        "p3": (FAKE_PNG_BYTES, "image/png"),
        "p4": (FAKE_JPEG_BYTES, "image/jpeg"),
    }
    confidences = {1: 0.65, 2: 0.96, 3: 0.89, 4: 0.72}

    def handler(_img: bytes, _mime: str, prompt: str, _idx: int) -> PhotoVisionResponse:
        for photo_num, conf in confidences.items():
            if f"photograph #{photo_num}" in prompt:
                return PhotoVisionResponse(
                    caption=f"Roof shot {photo_num}",
                    detectedCategory="roof_surface",
                    domainPillar="roof_and_scaffolding",
                    assignedSlots=[
                        SlotMatchCandidate(itemId="img-roof", partId="part-roof-cover", confidence=conf),
                        # Hallucinated slot must be ignored cleanly
                        SlotMatchCandidate(itemId="nonexistent-item", partId="ghost-part", confidence=0.99),
                    ],
                    observations=[VisualObservation(key="shot_number", value=str(photo_num))],
                    quality=PhotoQualityAssessment(
                        noReflections=True,
                        correctBrightness=True,
                        noFingersOrObstructions=True,
                        issues=[],
                        viewAngle=f"angle_{photo_num}",
                    ),
                )
        raise AssertionError("Unexpected prompt index")

    stub_router = StubModelRouter(handler)
    result = await run_vision_stage(
        checklist,
        photos,
        router=stub_router,
        photo_bytes_by_id=bytes_map,
    )

    assert result.slotAssignments == {"img-roof": {"part-roof-cover": ["p2", "p3"]}}
    assert len(result.prunedAssignments) == 2
    assert {entry["photoId"] for entry in result.prunedAssignments} == {"p1", "p4"}

    by_id = {photo.photoId: photo for photo in result.photos}
    assert len(by_id["p2"].assignedSlots) == 1
    assert len(by_id["p3"].assignedSlots) == 1
    assert by_id["p1"].assignedSlots == []
    assert by_id["p4"].assignedSlots == []
    # Pruned photos still retain their extracted metadata
    assert by_id["p1"].caption == "Roof shot 1"
    assert by_id["p1"].domainPillar == "roof_and_scaffolding"
    assert by_id["p1"].extractedFacts["shot_number"] == 1
    assert result.stageTrace.summary["prunedSlotCount"] == 2


async def test_photo_quality_check_leaves_failing_criteria_unchecked_and_emits_flags() -> None:
    """Glare, dark, and finger-in-frame photos uncheck failing criteria and emit quality flags/evidence."""
    checklist = _make_quality_and_slots_checklist()
    photos = [
        _make_photo("p-glare", "img_001.jpg"),
        _make_photo("p-dark", "img_002.jpg"),
        _make_photo("p-finger", "img_003.jpg"),
    ]
    bytes_map = {photo.photoId: (FAKE_JPEG_BYTES, "image/jpeg") for photo in photos}

    def handler(_img: bytes, _mime: str, prompt: str, _idx: int) -> PhotoVisionResponse:
        if "photograph #1" in prompt:
            return PhotoVisionResponse(
                caption="Meter glass with heavy flash glare",
                detectedCategory="meter_180",
                domainPillar="electrical_and_meter_cabinet",
                quality=PhotoQualityAssessment(
                    noReflections=False,
                    correctBrightness=True,
                    noFingersOrObstructions=True,
                    issues=["glare"],
                    viewAngle="closeup",
                ),
            )
        if "photograph #2" in prompt:
            return PhotoVisionResponse(
                caption="Underexposed cellar heating room",
                detectedCategory="heating_system",
                domainPillar="existing_heating_and_dhw",
                quality=PhotoQualityAssessment(
                    noReflections=True,
                    correctBrightness=False,
                    noFingersOrObstructions=True,
                    issues=["underexposed"],
                    viewAngle="wide_overview",
                ),
            )
        return PhotoVisionResponse(
            caption="Outdoor wall with finger over lens corner",
            detectedCategory="outdoor_hp",
            domainPillar="outdoor_hp_noise_condensate",
            quality=PhotoQualityAssessment(
                noReflections=True,
                correctBrightness=True,
                noFingersOrObstructions=False,
                issues=["fingers_in_frame"],
                viewAngle="angled_left",
            ),
        )

    stub_router = StubModelRouter(handler)
    result = await run_vision_stage(
        checklist,
        photos,
        router=stub_router,
        photo_bytes_by_id=bytes_map,
    )

    quality_eval = result.qualityChecks["chk-photo-quality"]
    assert quality_eval.status == "missing"
    # Multi-angle passed (3 distinct angles), while reflections, brightness, fingers all failed
    assert quality_eval.checkedPartIds == ["q-angles"]
    assert set(quality_eval.uncheckedPartIds) == {"q-no-reflections", "q-brightness", "q-no-fingers"}
    assert len(quality_eval.warnings) == 3
    assert {ref.photoId for ref in quality_eval.evidence} == {"p-glare", "p-dark", "p-finger"}

    assert len(result.qualityFlags) == 3
    assert all(flag.category == "quality" for flag in result.qualityFlags)
    assert all("chk-photo-quality" in flag.relatedItemIds for flag in result.qualityFlags)
    flag_ids = {flag.flagId for flag in result.qualityFlags}
    assert flag_ids == {
        "quality_glare_reflections",
        "quality_brightness_exposure",
        "quality_fingers_obstructions",
    }


async def test_clean_photos_pass_all_photo_quality_checks_on_real_reonic_checklist() -> None:
    """Clean multi-angle photos pass all Photo quality check parts in checklist.example.en.json."""
    raw_checklist = json.loads(CHALLENGE_CHECKLIST_PATH.read_text(encoding="utf-8"))
    checklist = Checklist.model_validate(raw_checklist)

    photos = [
        _make_photo("p-clean-1", "clean_1.jpg"),
        _make_photo("p-clean-2", "clean_2.jpg"),
    ]
    bytes_map = {photo.photoId: (FAKE_JPEG_BYTES, "image/jpeg") for photo in photos}

    def handler(_img: bytes, _mime: str, prompt: str, _idx: int) -> PhotoVisionResponse:
        is_first = "photograph #1" in prompt
        return PhotoVisionResponse(
            caption="Clear roof overview" if is_first else "Clear open meter cabinet",
            detectedCategory="roof_surface" if is_first else "meter_cabinet",
            domainPillar="roof_and_scaffolding" if is_first else "electrical_and_meter_cabinet",
            quality=PhotoQualityAssessment(
                noReflections=True,
                correctBrightness=True,
                noFingersOrObstructions=True,
                issues=[],
                viewAngle="wide_overview" if is_first else "front",
            ),
        )

    stub_router = StubModelRouter(handler)
    result = await run_vision_stage(
        checklist,
        photos,
        router=stub_router,
        photo_bytes_by_id=bytes_map,
    )

    # Real Reonic checklist has 2 Photo quality check items (PV system & Heat pump)
    assert len(result.qualityChecks) == 2
    assert result.qualityFlags == []
    for evaluation in result.qualityChecks.values():
        assert evaluation.status == "filled"
        assert len(evaluation.checkedPartIds) == 4
        assert evaluation.uncheckedPartIds == []
        assert evaluation.warnings == []
        assert len(evaluation.evidence) == 2
    assert result.stageTrace.stage == "vision_quality"
    assert result.stageTrace.summary["qualityCheckItemsEvaluated"] == 2
    assert result.stageTrace.summary["qualityWarningCount"] == 0
