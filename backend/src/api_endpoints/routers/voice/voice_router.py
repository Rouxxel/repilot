"""FastAPI router for hands-free voice copilot check-ins (Gradium STT/TTS + refinement)."""

from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile

from src.api_endpoints.routers.visits.visit_router import get_visit_store
from src.core_specs.configuration.config_loader import config_loader
from src.models.checklist_models import CheckboxItem, FreetextItem, ImageItem, RadioItem
from src.models.visit_models import TranscribeAudioResponse, VisitSession, VoiceNoteResponse
from src.services.checklist_engine import evaluate_visibility
from src.services.integrations.gradium_service import gradium_service
from src.services.integrations.model_router import ModelUnavailableError
from src.services.refinement_service import apply_voice_note_refinement
from src.utils.limiter import limiter as slow_limiter
from src.utils.validators import DEFAULT_MAX_UPLOAD_BYTES, validate_uploaded_file

_VOICE_CFG = config_loader["endpoints"]["voice"]
_VOICE_LIMIT = f"{_VOICE_CFG['request_limit']}/{_VOICE_CFG['unit_of_time_for_limit']}"

ALLOWED_AUDIO_MIMES: set[str] = {
    "audio/wav",
    "audio/webm",
    "audio/ogg",
    "audio/mpeg",
}

router = APIRouter(
    tags=[_VOICE_CFG["endpoint_tag"]],
)


def _collect_briefing_gaps(session: VisitSession) -> tuple[list[str], list[str]]:
    """Collect visible missing/conflict item titles and unresolved high-priority flag titles."""
    visibility = evaluate_visibility(session.checklist, session.items)
    missing_titles: list[str] = []

    for block in session.checklist.blocks:
        for segment in block.segments:
            for item in segment.items:
                if item.id not in visibility.visible_item_ids:
                    continue
                if not isinstance(item, (RadioItem, CheckboxItem, FreetextItem, ImageItem)):
                    continue
                result = session.items.get(item.id)
                if result is None or result.status in ("missing", "conflict"):
                    missing_titles.append(item.title)

    high_flags = [
        flag.title
        for flag in session.flags
        if not flag.resolved and flag.level == "high"
    ]
    return missing_titles, high_flags


@router.post(
    f"{_VOICE_CFG['endpoint_prefix']}{_VOICE_CFG['endpoint_route']}",
    response_model=VoiceNoteResponse,
)
@slow_limiter.limit(_VOICE_LIMIT)
async def submit_voice_note(
    request: Request,
    visit_id: str,
    audio: Optional[UploadFile] = File(default=None),
    fallback_text: Optional[str] = Form(default=None),
) -> VoiceNoteResponse:
    """Transcribe a spoken consultant check-in, apply overrides, and synthesize a gap briefing."""
    del request
    store = get_visit_store()
    try:
        session = store.get(visit_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=f"Visit '{visit_id}' not found.") from exc
    if session is None:
        raise HTTPException(status_code=404, detail=f"Visit '{visit_id}' not found.")

    cleaned_fallback = fallback_text.strip() if fallback_text else ""
    if audio is None and not cleaned_fallback:
        raise HTTPException(
            status_code=400,
            detail="Provide either an audio file or non-empty fallback_text.",
        )

    stt_provider = "fallback"
    transcript_text = cleaned_fallback

    if audio is not None:
        audio_bytes = await audio.read()
        try:
            _safe_name, detected_mime = validate_uploaded_file(
                audio.filename or "voice-note.wav",
                audio_bytes,
                ALLOWED_AUDIO_MIMES,
                max_bytes=DEFAULT_MAX_UPLOAD_BYTES,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        transcript_text, stt_provider = await gradium_service.transcribe_audio(
            audio_bytes,
            mime_type=detected_mime,
            fallback_text=cleaned_fallback or None,
        )

    if not transcript_text:
        raise HTTPException(
            status_code=400,
            detail="Unable to transcribe audio and no fallback_text was provided.",
        )

    try:
        updated_visit, applied_updates = await apply_voice_note_refinement(
            session,
            transcript_text,
            store=store,
            persist=True,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ModelUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    missing_titles, high_flags = _collect_briefing_gaps(updated_visit)
    briefing_text = gradium_service.build_gap_briefing_text(
        applied_updates=applied_updates,
        missing_items=missing_titles,
        high_flags=high_flags,
    )
    audio_b64, audio_mime, tts_provider = await gradium_service.synthesize_briefing(briefing_text)
    provider = "gradium" if (stt_provider == "gradium" or tts_provider == "gradium") else "deterministic"

    return VoiceNoteResponse(
        transcriptText=transcript_text,
        appliedUpdates=applied_updates,
        briefingText=briefing_text,
        audioBase64=audio_b64,
        audioMimeType=audio_mime,
        provider=provider,
        visit=updated_visit,
    )


@router.post(
    "/api/v1/voice/transcribe",
    response_model=TranscribeAudioResponse,
)
@slow_limiter.limit(_VOICE_LIMIT)
async def transcribe_voice_audio(
    request: Request,
    audio: UploadFile = File(...),
) -> TranscribeAudioResponse:
    """Transcribe an uploaded consultation dictation audio clip via Gradium STT."""
    del request
    audio_bytes = await audio.read()
    try:
        _safe_name, detected_mime = validate_uploaded_file(
            audio.filename or "dictation.webm",
            audio_bytes,
            ALLOWED_AUDIO_MIMES,
            max_bytes=DEFAULT_MAX_UPLOAD_BYTES,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    transcript_text, stt_provider = await gradium_service.transcribe_audio(
        audio_bytes,
        mime_type=detected_mime,
    )
    cleaned_text = transcript_text.strip()
    if not cleaned_text:
        raise HTTPException(
            status_code=400,
            detail="Unable to transcribe audio or transcription returned empty text.",
        )

    provider: Literal["gradium", "fallback"] = (
        "gradium" if stt_provider == "gradium" else "fallback"
    )
    return TranscribeAudioResponse(
        transcriptText=cleaned_text,
        provider=provider,
    )
