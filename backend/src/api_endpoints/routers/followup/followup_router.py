"""FastAPI router for homeowner follow-up drafts and reply ingestion."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Request

from src.api_endpoints.routers.visits.visit_router import get_visit_store
from src.core_specs.configuration.config_loader import config_loader
from src.models.visit_models import FollowupDraftResponse, IngestMessageRequest, VisitSession
from src.services.followup_service import generate_followup_draft, ingest_homeowner_message
from src.services.integrations.model_router import ModelUnavailableError
from src.utils.limiter import limiter as slow_limiter

_FOLLOWUP_CFG = config_loader["endpoints"]["followup"]
_FOLLOWUP_LIMIT = f"{_FOLLOWUP_CFG['request_limit']}/{_FOLLOWUP_CFG['unit_of_time_for_limit']}"

router = APIRouter(
    prefix=_FOLLOWUP_CFG["endpoint_prefix"],
    tags=[_FOLLOWUP_CFG["endpoint_tag"]],
)


def _load_visit_or_404(visit_id: str) -> VisitSession:
    """Fetch a VisitSession by ID or raise HTTP 404."""
    store = get_visit_store()
    try:
        session = store.get(visit_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=f"Visit '{visit_id}' not found.") from exc
    if session is None:
        raise HTTPException(status_code=404, detail=f"Visit '{visit_id}' not found.")
    return session


@router.post(
    _FOLLOWUP_CFG["endpoint_route"],
    response_model=FollowupDraftResponse,
)
@slow_limiter.limit(_FOLLOWUP_LIMIT)
async def create_followup_draft(
    request: Request,
    visit_id: str,
    language: Literal["en", "de"] = "en",
) -> FollowupDraftResponse:
    """Generate a plain-language homeowner follow-up draft for missing details and photos."""
    del request
    session = _load_visit_or_404(visit_id)
    return generate_followup_draft(session, language=language)


@router.post(
    _FOLLOWUP_CFG["ingest_route"],
    response_model=VisitSession,
)
@slow_limiter.limit(_FOLLOWUP_LIMIT)
async def ingest_message(
    request: Request,
    visit_id: str,
    payload: IngestMessageRequest,
) -> VisitSession:
    """Ingest a homeowner email or text reply and incrementally re-synthesize the visit."""
    del request
    store = get_visit_store()
    session = _load_visit_or_404(visit_id)
    try:
        return await ingest_homeowner_message(session, payload, store=store, persist=True)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ModelUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
