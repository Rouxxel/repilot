"""FastAPI router for demo presets, site visits, photo uploads, transcripts, analysis, and item patches."""

from __future__ import annotations

import asyncio
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, File, HTTPException, Request, Response, UploadFile, status

from src.core_specs.configuration.config_loader import config_loader
from src.models.checklist_models import Checklist
from src.models.visit_models import (
    CreateVisitRequest,
    MeetingTranscript,
    PatchItemRequest,
    PhotoAsset,
    QualityReport,
    VisitPresetSummary,
    VisitSession,
)
from src.resources.store.visit_store import VisitStore, visit_store
from src.services.checklist_engine import apply_visibility_to_items, initialize_item_results
from src.services.integrations.model_router import ModelUnavailableError
from src.services.pdf_report_service import build_report_filename, generate_inspection_pdf
from src.services.pipeline.orchestrator_pipeline import run_visit_pipeline
from src.services.refinement_service import apply_item_patch
from src.utils import secure_file_io
from src.utils.custom_logger import log_handler
from src.utils.limiter import limiter as slow_limiter
from src.utils.validators import (
    DEFAULT_MAX_UPLOAD_BYTES,
    detect_magic_mime,
    validate_uploaded_file,
)

_PRESETS_CFG = config_loader["endpoints"]["presets"]
_VISITS_CFG = config_loader["endpoints"]["visits"]
_MAX_PHOTOS_PER_VISIT = int(config_loader.get("defaults", {}).get("max_photos_per_visit", 60))

_PRESETS_LIMIT = f"{_PRESETS_CFG['request_limit']}/{_PRESETS_CFG['unit_of_time_for_limit']}"
_VISITS_LIMIT = f"{_VISITS_CFG['request_limit']}/{_VISITS_CFG['unit_of_time_for_limit']}"
_ANALYZE_LIMIT = f"{_VISITS_CFG['analyze_limit']}/{_VISITS_CFG['unit_of_time_for_limit']}"

BACKEND_DIR = Path(__file__).resolve().parents[4]
REPO_ROOT = BACKEND_DIR.parent
CHALLENGE_IMAGES_DIR = REPO_ROOT / "documentation" / "challenge" / "images" / "images1"
CHALLENGE_JSONS_DIR = REPO_ROOT / "documentation" / "challenge" / "images" / "image_jsons"
DEFAULT_CHECKLIST_PATH = CHALLENGE_JSONS_DIR / "checklist.example.en.json"
DEFAULT_UPLOADS_DIR = BACKEND_DIR / "data" / "uploads"

ALLOWED_IMAGE_MIMES: set[str] = {"image/jpeg", "image/png", "image/webp"}


@dataclass(frozen=True)
class PresetDefinition:
    """Internal definition of a built-in 1-click demo site visit preset."""

    preset_id: str
    name: str
    description: str
    scenario_tag: str
    image_filenames: tuple[str, ...]
    transcript_filename: str
    checklist_filename: str = "checklist.example.en.json"


DEMO_PRESETS: tuple[PresetDefinition, ...] = (
    PresetDefinition(
        preset_id="preset-hp-pv-standard",
        name="Heat Pump & PV Full Assessment",
        description=(
            "First appointment combining residential heat pump sizing and rooftop PV "
            "with electrical cabinet, roof, and heating room photos."
        ),
        scenario_tag="heat-pump-pv",
        image_filenames=(
            "Gemini_Generated_Image_1l7ird1l7ird1l7i.jpeg",
            "Gemini_Generated_Image_dick59dick59dick.jpeg",
            "Gemini_Generated_Image_fyapcnfyapcnfyap.jpeg",
        ),
        transcript_filename="transcript-1.json",
    ),
    PresetDefinition(
        preset_id="preset-pv-battery-dormers",
        name="PV, Battery & Heat Pump with Roof Dormers",
        description=(
            "Complex roof geometry with dormers and existing solar thermal collector, "
            "evaluating PV + battery storage alongside heat pump readiness."
        ),
        scenario_tag="pv-battery-hp",
        image_filenames=(
            "Gemini_Generated_Image_qsucfrqsucfrqsuc.jpeg",
            "Gemini_Generated_Image_2ev91n2ev91n2ev9.jpeg",
            "Gemini_Generated_Image_63anpk63anpk63an.jpeg",
        ),
        transcript_filename="transcript-2.json",
    ),
    PresetDefinition(
        preset_id="preset-oil-to-hp-retrofit",
        name="Oil Heating to Heat Pump Retrofit",
        description=(
            "Legacy oil boiler replacement visit with subsidy timeline questions, "
            "outdoor unit placement review, and electrical upgrade checks."
        ),
        scenario_tag="oil-to-hp",
        image_filenames=(
            "Gemini_Generated_Image_dp3avydp3avydp3a.jpeg",
            "Gemini_Generated_Image_z587n9z587n9z587.jpeg",
            "Gemini_Generated_Image_5cq8xi5cq8xi5cq8.jpeg",
        ),
        transcript_filename="transcript-3.json",
    ),
)

_PRESETS_BY_ID: dict[str, PresetDefinition] = {preset.preset_id: preset for preset in DEMO_PRESETS}
_BACKGROUND_ANALYSIS_TASKS: set[asyncio.Task[None]] = set()

router = APIRouter(prefix="/api/v1")


def _utc_now_iso() -> str:
    """Return an ISO-8601 UTC timestamp with Z suffix."""
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def get_visit_store() -> VisitStore:
    """Return the active VisitStore instance (overridable in tests)."""
    return visit_store


def get_uploads_dir() -> Path:
    """Return the resolved root directory for uploaded site-visit photos."""
    return DEFAULT_UPLOADS_DIR.resolve()


def _load_default_checklist() -> Checklist:
    """Load and validate the bundled default Reonic checklist template."""
    raw = secure_file_io.read_json(DEFAULT_CHECKLIST_PATH)
    return Checklist.model_validate(raw)


def _load_preset_transcript(transcript_filename: str) -> MeetingTranscript:
    """Load and validate a bundled challenge transcript JSON."""
    transcript_path = (CHALLENGE_JSONS_DIR / transcript_filename).resolve()
    if not transcript_path.is_relative_to(CHALLENGE_JSONS_DIR.resolve()):
        raise HTTPException(status_code=500, detail="Invalid preset transcript path.")
    raw = secure_file_io.read_json(transcript_path)
    return MeetingTranscript.model_validate(raw)


def _load_visit_or_404(store: VisitStore, visit_id: str) -> VisitSession:
    """Fetch a VisitSession by ID or raise HTTP 404."""
    try:
        session = store.get(visit_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=f"Visit '{visit_id}' not found.") from exc
    if session is None:
        raise HTTPException(status_code=404, detail=f"Visit '{visit_id}' not found.")
    return session


def _default_quality_report() -> QualityReport:
    """Return an initial neutral QualityReport before Stage A vision analysis runs."""
    return QualityReport(
        noReflections=True,
        correctBrightness=True,
        noFingersOrObstructions=True,
        issues=[],
    )


def _build_preset_photos(visit_id: str, preset: PresetDefinition) -> list[PhotoAsset]:
    """Create PhotoAsset entries pointing to verified bundled challenge images."""
    images_root = CHALLENGE_IMAGES_DIR.resolve()
    photos: list[PhotoAsset] = []
    for idx, image_name in enumerate(preset.image_filenames, start=1):
        image_path = (images_root / image_name).resolve()
        if not image_path.is_relative_to(images_root) or not image_path.is_file():
            raise HTTPException(
                status_code=500,
                detail=f"Preset image asset '{image_name}' is missing on disk.",
            )
        photo_id = f"preset_{idx}_{uuid.uuid4().hex[:6]}"
        photos.append(
            PhotoAsset(
                photoId=photo_id,
                fileName=image_name,
                url=f"/api/v1/visits/{visit_id}/photos/{photo_id}",
                storagePath=str(image_path),
                quality=_default_quality_report(),
            )
        )
    return photos


@router.get(
    "/presets",
    response_model=list[VisitPresetSummary],
    tags=[_PRESETS_CFG["endpoint_tag"]],
)
@slow_limiter.limit(_PRESETS_LIMIT)
async def list_presets(request: Request) -> list[VisitPresetSummary]:
    """List built-in 1-click demo site visit presets backed by bundled challenge assets."""
    del request
    summaries: list[VisitPresetSummary] = []
    for preset in DEMO_PRESETS:
        transcript_exists = (CHALLENGE_JSONS_DIR / preset.transcript_filename).is_file()
        summaries.append(
            VisitPresetSummary(
                presetId=preset.preset_id,
                name=preset.name,
                description=preset.description,
                scenarioTag=preset.scenario_tag,
                photoCount=len(preset.image_filenames),
                hasTranscript=transcript_exists,
            )
        )
    return summaries


@router.get(
    "/visits",
    response_model=list[VisitSession],
    tags=[_VISITS_CFG["endpoint_tag"]],
)
@slow_limiter.limit(_VISITS_LIMIT)
async def list_visits(request: Request) -> list[VisitSession]:
    """Return all persisted site visits ordered from newest to oldest."""
    del request
    return get_visit_store().list_all()


@router.post(
    "/visits",
    response_model=VisitSession,
    status_code=status.HTTP_201_CREATED,
    tags=[_VISITS_CFG["endpoint_tag"]],
)
@slow_limiter.limit(_VISITS_LIMIT)
async def create_visit(request: Request, payload: CreateVisitRequest) -> VisitSession:
    """Create a blank, custom-checklist, or 1-click preset site visit session."""
    del request
    store = get_visit_store()
    visit_id = f"visit_{uuid.uuid4().hex[:12]}"
    now = _utc_now_iso()

    preset: Optional[PresetDefinition] = None
    if payload.presetId:
        preset = _PRESETS_BY_ID.get(payload.presetId)
        if preset is None:
            raise HTTPException(status_code=404, detail=f"Unknown preset '{payload.presetId}'.")

    checklist = payload.checklist if payload.checklist is not None else _load_default_checklist()
    photos: list[PhotoAsset] = []
    transcript: Optional[MeetingTranscript] = None

    if preset is not None:
        photos = _build_preset_photos(visit_id, preset)
        transcript = _load_preset_transcript(preset.transcript_filename)

    visit_name = (
        payload.name.strip()
        if payload.name and payload.name.strip()
        else (preset.name if preset is not None else f"Site Visit {visit_id[-6:]}")
    )

    items = initialize_item_results(checklist)
    items = apply_visibility_to_items(checklist, items)

    session = VisitSession(
        visitId=visit_id,
        name=visit_name,
        createdAt=now,
        updatedAt=now,
        presetId=preset.preset_id if preset is not None else None,
        checklist=checklist,
        photos=photos,
        transcript=transcript,
        items=items,
        analysisStatus="idle",
    )
    store.save(session)
    log_handler.info(f"Created site visit '{visit_id}' (preset={session.presetId})")
    return session


@router.get(
    "/visits/{visit_id}",
    response_model=VisitSession,
    tags=[_VISITS_CFG["endpoint_tag"]],
)
@slow_limiter.limit(_VISITS_LIMIT)
async def get_visit(request: Request, visit_id: str) -> VisitSession:
    """Retrieve a single persisted site visit by ID."""
    del request
    return _load_visit_or_404(get_visit_store(), visit_id)


@router.delete(
    "/visits/{visit_id}",
    tags=[_VISITS_CFG["endpoint_tag"]],
)
@slow_limiter.limit(_VISITS_LIMIT)
async def delete_visit(request: Request, visit_id: str) -> dict[str, object]:
    """Delete a persisted site visit and its uploaded photo directory."""
    del request
    store = get_visit_store()
    try:
        deleted = store.delete_visit(visit_id, uploads_dir=get_uploads_dir())
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=f"Visit '{visit_id}' not found.") from exc
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Visit '{visit_id}' not found.")
    log_handler.info(f"Deleted site visit '{visit_id}'")
    return {"deleted": True, "visitId": visit_id}


@router.get(
    "/visits/{visit_id}/photos/{photo_id}",
    tags=[_VISITS_CFG["endpoint_tag"]],
)
@slow_limiter.limit(_VISITS_LIMIT)
async def get_visit_photo(request: Request, visit_id: str, photo_id: str) -> Response:
    """Serve an uploaded or preset photo safely with strict directory confinement."""
    del request
    session = _load_visit_or_404(get_visit_store(), visit_id)
    photo = next((item for item in session.photos if item.photoId == photo_id), None)
    if photo is None or not photo.storagePath:
        raise HTTPException(status_code=404, detail=f"Photo '{photo_id}' not found in visit '{visit_id}'.")

    resolved_path = Path(photo.storagePath).resolve()
    allowed_roots = (
        (get_uploads_dir() / session.visitId).resolve(),
        CHALLENGE_IMAGES_DIR.resolve(),
    )
    if not any(resolved_path.is_relative_to(root) for root in allowed_roots):
        raise HTTPException(status_code=403, detail="Access to requested photo path is forbidden.")

    try:
        raw_bytes = secure_file_io.read_bytes(resolved_path, max_bytes=DEFAULT_MAX_UPLOAD_BYTES)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=f"Photo asset '{photo_id}' is missing.") from exc
    except secure_file_io.FileStoreError as exc:
        raise HTTPException(status_code=403, detail="Unable to read photo asset safely.") from exc

    media_type = detect_magic_mime(raw_bytes) or "application/octet-stream"
    return Response(
        content=raw_bytes,
        media_type=media_type,
        headers={"Cache-Control": "private, max-age=3600"},
    )


@router.post(
    "/visits/{visit_id}/photos",
    response_model=VisitSession,
    tags=[_VISITS_CFG["endpoint_tag"]],
)
@slow_limiter.limit(_VISITS_LIMIT)
async def upload_visit_photos(
    request: Request,
    visit_id: str,
    files: list[UploadFile] = File(...),
) -> VisitSession:
    """Validate and store uploaded site-visit photos using magic-byte and size checks."""
    del request
    store = get_visit_store()
    session = _load_visit_or_404(store, visit_id)

    if not files:
        raise HTTPException(status_code=400, detail="At least one photo file must be uploaded.")
    if len(session.photos) + len(files) > _MAX_PHOTOS_PER_VISIT:
        raise HTTPException(
            status_code=400,
            detail=f"A visit cannot exceed {_MAX_PHOTOS_PER_VISIT} photos.",
        )

    visit_upload_dir = (get_uploads_dir() / session.visitId).resolve()
    new_photos: list[PhotoAsset] = []

    for upload in files:
        raw_bytes = await upload.read()
        try:
            safe_filename, _detected_mime = validate_uploaded_file(
                upload.filename or "photo.jpg",
                raw_bytes,
                ALLOWED_IMAGE_MIMES,
                max_bytes=DEFAULT_MAX_UPLOAD_BYTES,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        photo_id = f"photo_{uuid.uuid4().hex[:10]}"
        target_path = (visit_upload_dir / f"{photo_id}_{safe_filename}").resolve()
        if not target_path.is_relative_to(visit_upload_dir):
            raise HTTPException(status_code=400, detail="Unsafe upload filename rejected.")

        secure_file_io.write_bytes(target_path, raw_bytes)
        new_photos.append(
            PhotoAsset(
                photoId=photo_id,
                fileName=safe_filename,
                url=f"/api/v1/visits/{session.visitId}/photos/{photo_id}",
                storagePath=str(target_path),
                quality=_default_quality_report(),
            )
        )

    updated_session = session.model_copy(
        update={
            "photos": [*session.photos, *new_photos],
            "updatedAt": _utc_now_iso(),
        }
    )
    store.save(updated_session)
    log_handler.info(f"Uploaded {len(new_photos)} photo(s) to visit '{session.visitId}'")
    return updated_session


@router.post(
    "/visits/{visit_id}/transcript",
    response_model=VisitSession,
    tags=[_VISITS_CFG["endpoint_tag"]],
)
@slow_limiter.limit(_VISITS_LIMIT)
async def upload_visit_transcript(
    request: Request,
    visit_id: str,
    payload: MeetingTranscript,
) -> VisitSession:
    """Attach or replace the diarized conversation transcript for a site visit."""
    del request
    store = get_visit_store()
    session = _load_visit_or_404(store, visit_id)

    updated_session = session.model_copy(
        update={
            "transcript": payload,
            "updatedAt": _utc_now_iso(),
        }
    )
    store.save(updated_session)
    log_handler.info(
        f"Saved transcript ({len(payload.segments)} segments) for visit '{session.visitId}'"
    )
    return updated_session


async def _run_background_analysis(session: VisitSession, store: VisitStore) -> None:
    """Execute the visit analysis pipeline in a background task and log any errors."""
    try:
        await run_visit_pipeline(session, store=store, persist=True)
    except Exception as exc:
        log_handler.error(f"Background analysis failed for visit '{session.visitId}': {exc}")


@router.post(
    "/visits/{visit_id}/analyze",
    response_model=VisitSession,
    tags=[_VISITS_CFG["endpoint_tag"]],
)
@slow_limiter.limit(_ANALYZE_LIMIT)
async def analyze_visit(
    request: Request,
    visit_id: str,
    response: Response,
    async_mode: bool = False,
) -> VisitSession:
    """Execute the multi-stage vision, transcript, synthesis, and grounding pipeline."""
    del request
    store = get_visit_store()
    session = _load_visit_or_404(store, visit_id)

    if async_mode:
        response.status_code = status.HTTP_202_ACCEPTED
        if session.analysisStatus == "running":
            return session

        running_session = session.model_copy(
            update={
                "analysisStatus": "running",
                "currentStage": "checklist_index",
                "updatedAt": _utc_now_iso(),
            }
        )
        store.save(running_session)

        task = asyncio.create_task(_run_background_analysis(running_session, store))
        _BACKGROUND_ANALYSIS_TASKS.add(task)
        task.add_done_callback(_BACKGROUND_ANALYSIS_TASKS.discard)
        return running_session

    try:
        return await run_visit_pipeline(session, store=store, persist=True)
    except ModelUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.patch(
    "/visits/{visit_id}/items/{item_id}",
    response_model=VisitSession,
    tags=[_VISITS_CFG["endpoint_tag"]],
)
@slow_limiter.limit(_VISITS_LIMIT)
async def patch_visit_item(
    request: Request,
    visit_id: str,
    item_id: str,
    payload: PatchItemRequest,
) -> VisitSession:
    """Manually override a checklist item value or resolve a conflict."""
    del request
    store = get_visit_store()
    session = _load_visit_or_404(store, visit_id)

    try:
        return apply_item_patch(session, item_id, payload, store=store, persist=True)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get(
    "/visits/{visit_id}/report.pdf",
    tags=[_VISITS_CFG["endpoint_tag"]],
    responses={
        200: {
            "content": {"application/pdf": {}},
            "description": "Styled A4 inspection report PDF for the site visit.",
        }
    },
)
@slow_limiter.limit(_VISITS_LIMIT)
async def download_visit_report_pdf(
    request: Request,
    visit_id: str,
) -> Response:
    """Generate and return a styled A4 PDF inspection report for a site visit."""
    del request
    store = get_visit_store()
    session = _load_visit_or_404(store, visit_id)

    pdf_bytes = await asyncio.to_thread(generate_inspection_pdf, session)
    filename = build_report_filename(session)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )
