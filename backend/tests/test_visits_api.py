"""End-to-end FastAPI TestClient tests for visits, presets, voice copilot, and follow-up routers."""

from __future__ import annotations

import base64
import time
from pathlib import Path
from typing import Any, Optional, TypeVar

import pytest
from fastapi.testclient import TestClient
from pydantic import BaseModel

from main import create_app
from src.api_endpoints.routers.followup import followup_router
from src.api_endpoints.routers.visits import visit_router
from src.api_endpoints.routers.voice import voice_router
from src.models.checklist_models import RadioItem, SignatureItem
from src.models.visit_models import StageName, StageTrace
from src.resources.store.visit_store import VisitStore
from src.services.integrations.model_router import model_router
from src.services.pipeline.vision_stage import PhotoQualityAssessment, PhotoVisionResponse

TModel = TypeVar("TModel", bound=BaseModel)


def _minimal_jpeg_bytes() -> bytes:
    """Return a minimal valid JPEG byte stream (SOI + APP0 + EOI)."""
    return b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"


def _minimal_wav_bytes() -> bytes:
    """Return a minimal valid RIFF/WAVE header byte stream."""
    return (
        b"RIFF"
        + (36).to_bytes(4, "little")
        + b"WAVE"
        + b"fmt "
        + (16).to_bytes(4, "little")
        + (1).to_bytes(2, "little")
        + (1).to_bytes(2, "little")
        + (16000).to_bytes(4, "little")
        + (32000).to_bytes(4, "little")
        + (2).to_bytes(2, "little")
        + (16).to_bytes(2, "little")
        + b"data"
        + (0).to_bytes(4, "little")
    )


async def _fake_generate_structured_vision(
    stage: StageName,
    image_bytes: bytes,
    mime_type: str,
    prompt: str,
    response_model: type[TModel],
) -> tuple[TModel, StageTrace]:
    """Deterministic offline vision stub for API router integration tests."""
    del image_bytes, mime_type, prompt
    if response_model is PhotoVisionResponse:
        parsed = response_model.model_validate(
            {
                "caption": "Meter cabinet and electrical panel photo",
                "domainPillar": "electrical_and_meter_cabinet",
                "detectedCategory": "meter_cabinet",
                "observations": [],
                "quality": PhotoQualityAssessment(
                    noReflections=True,
                    correctBrightness=True,
                    noFingersOrObstructions=True,
                    issues=[],
                    viewAngle="front",
                ).model_dump(),
                "slotMatches": [],
            }
        )
    else:
        parsed = response_model.model_validate({})
    trace = StageTrace(
        stage=stage,
        provider="deterministic",
        model="offline-vision-stub",
        durationMs=1,
        fallbackUsed=False,
        summary={"stub": True},
    )
    return parsed, trace


async def _fake_generate_structured_reasoning(
    stage: StageName,
    prompt: str,
    response_model: type[TModel],
    system_instruction: Optional[str] = None,
) -> tuple[TModel, StageTrace]:
    """Deterministic offline reasoning stub for API router integration tests."""
    del prompt, system_instruction
    parsed = response_model.model_validate({})
    trace = StageTrace(
        stage=stage,
        provider="deterministic",
        model="offline-reasoning-stub",
        durationMs=1,
        fallbackUsed=False,
        summary={"stub": True},
    )
    return parsed, trace


@pytest.fixture
def isolated_api_client(
    clean_partner_env: pytest.MonkeyPatch,
    tmp_path: Path,
) -> TestClient:
    """Provide a TestClient backed by an isolated temporary VisitStore, upload dir, and stubbed model router."""
    store = VisitStore(store_dir=tmp_path / "visits")
    uploads_dir = (tmp_path / "uploads").resolve()
    uploads_dir.mkdir(parents=True, exist_ok=True)

    clean_partner_env.setattr(visit_router, "get_visit_store", lambda: store)
    clean_partner_env.setattr(visit_router, "get_uploads_dir", lambda: uploads_dir)
    clean_partner_env.setattr(voice_router, "get_visit_store", lambda: store)
    clean_partner_env.setattr(followup_router, "get_visit_store", lambda: store)
    clean_partner_env.setattr(model_router, "generate_structured_vision", _fake_generate_structured_vision)
    clean_partner_env.setattr(model_router, "generate_structured_reasoning", _fake_generate_structured_reasoning)
    return TestClient(create_app())


def _find_first_radio_and_signature_ids(visit_payload: dict[str, Any]) -> tuple[str, str, str]:
    """Return (radio_item_id, valid_part_id, signature_item_id) from a VisitSession payload."""
    radio_id: str | None = None
    radio_part_id: str | None = None
    signature_id: str | None = None

    for block in visit_payload["checklist"]["blocks"]:
        for segment in block["segments"]:
            for item in segment["items"]:
                if item["type"] == "Radio" and radio_id is None and item.get("parts"):
                    radio_id = item["id"]
                    radio_part_id = item["parts"][0]["id"]
                elif item["type"] == "Signature" and signature_id is None:
                    signature_id = item["id"]

    assert radio_id is not None and radio_part_id is not None
    assert signature_id is not None
    return radio_id, radio_part_id, signature_id


def test_presets_list_and_bundled_assets_exist(isolated_api_client: TestClient) -> None:
    """Verify GET /api/v1/presets returns >=3 presets and every referenced asset exists on disk."""
    resp = isolated_api_client.get("/api/v1/presets")
    assert resp.status_code == 200
    presets = resp.json()

    assert len(presets) >= 3
    for preset in presets:
        assert preset["presetId"]
        assert preset["photoCount"] >= 3
        assert preset["hasTranscript"] is True

    for definition in visit_router.DEMO_PRESETS:
        transcript_path = visit_router.CHALLENGE_JSONS_DIR / definition.transcript_filename
        checklist_path = visit_router.CHALLENGE_JSONS_DIR / definition.checklist_filename
        assert transcript_path.is_file(), f"Missing preset transcript: {transcript_path}"
        assert checklist_path.is_file(), f"Missing preset checklist: {checklist_path}"
        for image_name in definition.image_filenames:
            image_path = visit_router.CHALLENGE_IMAGES_DIR / image_name
            assert image_path.is_file(), f"Missing preset image: {image_path}"


def test_create_list_get_visit_and_serve_preset_photos(isolated_api_client: TestClient) -> None:
    """Verify blank + preset visit creation, newest-first listing, GET visit, and photo serving."""
    blank_resp = isolated_api_client.post("/api/v1/visits", json={"name": "Blank Field Visit"})
    assert blank_resp.status_code == 201
    blank_visit = blank_resp.json()
    assert blank_visit["name"] == "Blank Field Visit"
    assert blank_visit["presetId"] is None
    assert blank_visit["photos"] == []
    assert blank_visit["analysisStatus"] == "idle"

    preset_id = visit_router.DEMO_PRESETS[0].preset_id
    preset_resp = isolated_api_client.post("/api/v1/visits", json={"presetId": preset_id})
    assert preset_resp.status_code == 201
    preset_visit = preset_resp.json()
    assert preset_visit["presetId"] == preset_id
    assert len(preset_visit["photos"]) == 3
    assert preset_visit["transcript"] is not None
    assert len(preset_visit["transcript"]["segments"]) > 0

    first_photo = preset_visit["photos"][0]
    expected_url = f"/api/v1/visits/{preset_visit['visitId']}/photos/{first_photo['photoId']}"
    assert first_photo["url"] == expected_url

    photo_resp = isolated_api_client.get(expected_url)
    assert photo_resp.status_code == 200
    assert photo_resp.headers["content-type"].startswith("image/jpeg")
    assert photo_resp.content.startswith(b"\xff\xd8\xff")

    list_resp = isolated_api_client.get("/api/v1/visits")
    assert list_resp.status_code == 200
    visits = list_resp.json()
    assert len(visits) == 2
    assert visits[0]["visitId"] == preset_visit["visitId"]
    assert visits[1]["visitId"] == blank_visit["visitId"]

    get_resp = isolated_api_client.get(f"/api/v1/visits/{preset_visit['visitId']}")
    assert get_resp.status_code == 200
    assert get_resp.json()["visitId"] == preset_visit["visitId"]


def test_photo_upload_accepts_valid_jpeg_and_rejects_spoofed_file(
    isolated_api_client: TestClient,
) -> None:
    """Verify valid JPEG upload succeeds while a spoofed executable .jpg returns HTTP 400."""
    visit = isolated_api_client.post("/api/v1/visits", json={"name": "Upload Test"}).json()
    visit_id = visit["visitId"]

    valid_resp = isolated_api_client.post(
        f"/api/v1/visits/{visit_id}/photos",
        files=[("files", ("roof_south.jpg", _minimal_jpeg_bytes(), "image/jpeg"))],
    )
    assert valid_resp.status_code == 200
    updated = valid_resp.json()
    assert len(updated["photos"]) == 1
    uploaded_photo = updated["photos"][0]
    assert uploaded_photo["fileName"] == "roof_south.jpg"

    served = isolated_api_client.get(uploaded_photo["url"])
    assert served.status_code == 200
    assert served.headers["content-type"].startswith("image/jpeg")

    spoofed_resp = isolated_api_client.post(
        f"/api/v1/visits/{visit_id}/photos",
        files=[("files", ("fake_photo.jpg", b"MZ\x90\x00\x03\x00\x00\x00not-a-jpeg", "image/jpeg"))],
    )
    assert spoofed_resp.status_code == 400


def test_transcript_analyze_and_item_patch_with_signature_guard(
    isolated_api_client: TestClient,
) -> None:
    """Verify transcript upload, offline deterministic pipeline analysis, item patch, and Signature guard."""
    visit = isolated_api_client.post("/api/v1/visits", json={"name": "Analysis Flow"}).json()
    visit_id = visit["visitId"]

    upload_resp = isolated_api_client.post(
        f"/api/v1/visits/{visit_id}/photos",
        files=[("files", ("meter_cabinet.jpg", _minimal_jpeg_bytes(), "image/jpeg"))],
    )
    assert upload_resp.status_code == 200

    transcript_payload = {
        "meetingName": "Site Visit — Heat Pump Check",
        "segments": [
            {
                "timeSeconds": 12.5,
                "speaker": "Speaker 1",
                "text": "The roof is pitched with clay tiles and we have a gas boiler from 2008.",
            },
            {
                "timeSeconds": 25.0,
                "speaker": "Speaker 2",
                "text": "Annual electricity usage is around 4500 kWh and we have three-phase power.",
            },
        ],
    }
    tr_resp = isolated_api_client.post(
        f"/api/v1/visits/{visit_id}/transcript",
        json=transcript_payload,
    )
    assert tr_resp.status_code == 200
    assert len(tr_resp.json()["transcript"]["segments"]) == 2

    analyze_resp = isolated_api_client.post(f"/api/v1/visits/{visit_id}/analyze")
    assert analyze_resp.status_code == 200
    analyzed = analyze_resp.json()
    assert analyzed["analysisStatus"] == "completed"
    stages = [trace["stage"] for trace in analyzed["pipelineTrace"]]
    assert stages == [
        "checklist_index",
        "vision_quality",
        "transcript_extraction",
        "cross_modal_synthesis",
        "regulatory_grounding",
    ]

    radio_id, radio_part_id, signature_id = _find_first_radio_and_signature_ids(analyzed)

    patch_resp = isolated_api_client.patch(
        f"/api/v1/visits/{visit_id}/items/{radio_id}",
        json={"value": radio_part_id, "note": "Verified on site", "resolveRelatedFlags": True},
    )
    assert patch_resp.status_code == 200
    patched = patch_resp.json()
    assert patched["items"][radio_id]["value"] == radio_part_id
    assert patched["items"][radio_id]["status"] == "filled"
    assert patched["items"][radio_id]["userOverridden"] is True
    assert patched["items"][radio_id]["note"] == "Verified on site"

    sig_resp = isolated_api_client.patch(
        f"/api/v1/visits/{visit_id}/items/{signature_id}",
        json={"value": "signed-by-ai"},
    )
    assert sig_resp.status_code == 400

    unknown_item_resp = isolated_api_client.patch(
        f"/api/v1/visits/{visit_id}/items/nonexistent-item-id",
        json={"value": "test"},
    )
    assert unknown_item_resp.status_code == 404


def test_voice_note_fallback_text_and_audio_upload(
    isolated_api_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify voice-note endpoint with fallback_text, audio upload, and invalid-input guards."""
    visit = isolated_api_client.post("/api/v1/visits", json={"name": "Voice Copilot Test"}).json()
    visit_id = visit["visitId"]

    empty_resp = isolated_api_client.post(f"/api/v1/visits/{visit_id}/voice-note")
    assert empty_resp.status_code == 400

    spoofed_audio = isolated_api_client.post(
        f"/api/v1/visits/{visit_id}/voice-note",
        files={"audio": ("bad.wav", b"not-a-valid-wav-file", "audio/wav")},
    )
    assert spoofed_audio.status_code == 400

    text_resp = isolated_api_client.post(
        f"/api/v1/visits/{visit_id}/voice-note",
        data={"fallback_text": "Customer confirmed meter cabinet is in the basement with 35A fuses."},
    )
    assert text_resp.status_code == 200
    text_body = text_resp.json()
    assert "basement" in text_body["transcriptText"]
    assert isinstance(text_body["briefingText"], str) and text_body["briefingText"]
    assert text_body["provider"] == "deterministic"
    assert len(text_body["visit"]["supplementalNotes"]) == 1
    assert text_body["visit"]["supplementalNotes"][0]["kind"] == "voice_note"

    async def fake_transcribe_audio(
        audio_bytes: bytes,
        mime_type: str = "audio/wav",
        fallback_text: str | None = None,
    ) -> tuple[str, str]:
        del audio_bytes, mime_type, fallback_text
        return "Roof pitch is 35 degrees with clay tiles.", "gradium"

    async def fake_synthesize_briefing(text: str) -> tuple[str | None, str | None, str]:
        del text
        encoded = base64.b64encode(_minimal_wav_bytes()).decode("ascii")
        return encoded, "audio/wav", "gradium"

    monkeypatch.setattr(voice_router.gradium_service, "transcribe_audio", fake_transcribe_audio)
    monkeypatch.setattr(voice_router.gradium_service, "synthesize_briefing", fake_synthesize_briefing)

    audio_resp = isolated_api_client.post(
        f"/api/v1/visits/{visit_id}/voice-note",
        files={"audio": ("checkin.wav", _minimal_wav_bytes(), "audio/wav")},
    )
    assert audio_resp.status_code == 200
    audio_body = audio_resp.json()
    assert audio_body["transcriptText"] == "Roof pitch is 35 degrees with clay tiles."
    assert audio_body["provider"] == "gradium"
    assert audio_body["audioMimeType"] == "audio/wav"
    assert audio_body["audioBase64"] is not None
    assert len(audio_body["visit"]["supplementalNotes"]) == 2


def test_followup_draft_and_ingest_message(isolated_api_client: TestClient) -> None:
    """Verify follow-up draft generation and homeowner message ingestion."""
    visit = isolated_api_client.post("/api/v1/visits", json={"name": "Follow-Up Test"}).json()
    visit_id = visit["visitId"]

    draft_resp = isolated_api_client.post(f"/api/v1/visits/{visit_id}/followup-draft")
    assert draft_resp.status_code == 200
    draft = draft_resp.json()
    assert "Follow-Up Test" in draft["subject"]
    assert isinstance(draft["messageBody"], str) and draft["messageBody"]
    assert isinstance(draft["missingItemIds"], list)
    assert isinstance(draft["missingPhotoSlots"], list)

    ingest_resp = isolated_api_client.post(
        f"/api/v1/visits/{visit_id}/ingest-message",
        json={
            "sender": "Frau Weber",
            "messageText": "Our annual gas consumption is 18000 kWh and the house was built in 1994.",
        },
    )
    assert ingest_resp.status_code == 200
    ingested = ingest_resp.json()
    assert ingested["analysisStatus"] == "completed"
    assert len(ingested["supplementalNotes"]) == 1
    assert ingested["supplementalNotes"][0]["kind"] == "email"
    assert "Frau Weber" in ingested["supplementalNotes"][0]["text"]


def test_unknown_visit_id_returns_404_across_all_endpoints(
    isolated_api_client: TestClient,
) -> None:
    """Verify unknown visit_id consistently returns HTTP 404 across every visit-scoped endpoint."""
    missing = "visit_does_not_exist"

    assert isolated_api_client.get(f"/api/v1/visits/{missing}").status_code == 404
    assert isolated_api_client.delete(f"/api/v1/visits/{missing}").status_code == 404
    assert isolated_api_client.get(f"/api/v1/visits/{missing}/photos/photo_1").status_code == 404
    assert (
        isolated_api_client.post(
            f"/api/v1/visits/{missing}/photos",
            files=[("files", ("a.jpg", _minimal_jpeg_bytes(), "image/jpeg"))],
        ).status_code
        == 404
    )
    assert (
        isolated_api_client.post(
            f"/api/v1/visits/{missing}/transcript",
            json={"meetingName": "None", "segments": []},
        ).status_code
        == 404
    )
    assert isolated_api_client.post(f"/api/v1/visits/{missing}/analyze").status_code == 404
    assert (
        isolated_api_client.patch(
            f"/api/v1/visits/{missing}/items/item_1",
            json={"value": "x"},
        ).status_code
        == 404
    )
    assert (
        isolated_api_client.post(
            f"/api/v1/visits/{missing}/voice-note",
            data={"fallback_text": "hello"},
        ).status_code
        == 404
    )
    assert isolated_api_client.post(f"/api/v1/visits/{missing}/followup-draft").status_code == 404
    assert (
        isolated_api_client.post(
            f"/api/v1/visits/{missing}/ingest-message",
            json={"sender": "Owner", "messageText": "Update"},
        ).status_code
        == 404
    )


def test_delete_visit_removes_record_and_uploads_and_returns_404_for_unknown(
    isolated_api_client: TestClient,
) -> None:
    """Verify DELETE /api/v1/visits/{id} removes the visit, cleans uploads, and returns 404 when absent."""
    created = isolated_api_client.post("/api/v1/visits", json={"name": "Disposable Visit"}).json()
    visit_id = created["visitId"]

    upload_resp = isolated_api_client.post(
        f"/api/v1/visits/{visit_id}/photos",
        files=[("files", ("temp_panel.jpg", _minimal_jpeg_bytes(), "image/jpeg"))],
    )
    assert upload_resp.status_code == 200
    upload_dir = visit_router.get_uploads_dir() / visit_id
    assert upload_dir.is_dir()

    list_before = isolated_api_client.get("/api/v1/visits").json()
    assert any(item["visitId"] == visit_id for item in list_before)

    delete_resp = isolated_api_client.delete(f"/api/v1/visits/{visit_id}")
    assert delete_resp.status_code == 200
    assert delete_resp.json() == {"deleted": True, "visitId": visit_id}
    assert not upload_dir.exists()

    list_after = isolated_api_client.get("/api/v1/visits").json()
    assert all(item["visitId"] != visit_id for item in list_after)
    assert isolated_api_client.get(f"/api/v1/visits/{visit_id}").status_code == 404
    assert isolated_api_client.delete(f"/api/v1/visits/{visit_id}").status_code == 404
    assert isolated_api_client.delete("/api/v1/visits/visit_unknown_999").status_code == 404


def test_analyze_visit_async_mode_returns_202_and_completes_in_background(
    isolated_api_client: TestClient,
) -> None:
    """Verify POST /analyze?async_mode=true returns 202, guards double-starts, and completes in background."""
    visit = isolated_api_client.post("/api/v1/visits", json={"name": "Async Analysis Flow"}).json()
    visit_id = visit["visitId"]

    upload_resp = isolated_api_client.post(
        f"/api/v1/visits/{visit_id}/photos",
        files=[("files", ("meter_cabinet.jpg", _minimal_jpeg_bytes(), "image/jpeg"))],
    )
    assert upload_resp.status_code == 200

    async_resp = isolated_api_client.post(f"/api/v1/visits/{visit_id}/analyze?async_mode=true")
    assert async_resp.status_code == 202
    initial_body = async_resp.json()
    assert initial_body["analysisStatus"] == "running"
    assert initial_body["currentStage"] == "checklist_index"

    # Poll GET /api/v1/visits/{visit_id} until background task finishes
    final_body: dict[str, Any] = initial_body
    deadline = time.monotonic() + 5.0
    while time.monotonic() < deadline:
        poll_resp = isolated_api_client.get(f"/api/v1/visits/{visit_id}")
        assert poll_resp.status_code == 200
        final_body = poll_resp.json()
        if final_body["analysisStatus"] != "running":
            break
        time.sleep(0.05)

    assert final_body["analysisStatus"] == "completed"
    assert final_body["currentStage"] is None
    assert [trace["stage"] for trace in final_body["pipelineTrace"]] == [
        "checklist_index",
        "vision_quality",
        "transcript_extraction",
        "cross_modal_synthesis",
        "regulatory_grounding",
    ]

    # Guard against double-starting when analysisStatus is already "running"
    store = visit_router.get_visit_store()
    current = store.get(visit_id)
    assert current is not None
    store.save(current.model_copy(update={"analysisStatus": "running", "currentStage": "cross_modal_synthesis"}))

    duplicate_resp = isolated_api_client.post(f"/api/v1/visits/{visit_id}/analyze?async_mode=true")
    assert duplicate_resp.status_code == 202
    dup_body = duplicate_resp.json()
    assert dup_body["analysisStatus"] == "running"
    assert dup_body["currentStage"] == "cross_modal_synthesis"


def test_checklist_types_imported_sanity() -> None:
    """Ensure RadioItem and SignatureItem remain valid model classes for router assertions."""
    assert RadioItem is not None
    assert SignatureItem is not None
