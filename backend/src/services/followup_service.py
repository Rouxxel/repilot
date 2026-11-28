"""Homeowner follow-up message generator and reply ingestion service."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Literal, Optional

from src.models.checklist_models import CheckboxItem, FreetextItem, ImageItem, RadioItem
from src.models.visit_models import (
    FollowupDraftResponse,
    IngestMessageRequest,
    PhotoAsset,
    SupplementalNote,
    VisitSession,
)
from src.resources.analytics.clickhouse_service import ClickHouseService
from src.resources.store.visit_store import VisitStore
from src.services.checklist_engine import evaluate_visibility, is_part_filled
from src.services.integrations.tavily_service import TavilyService
from src.services.refinement_service import reanalyze_visit_incrementally


def _utc_now_iso() -> str:
    """Return an ISO-8601 UTC timestamp with Z suffix."""
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _describe_photo_retake_reason(photo: PhotoAsset) -> Optional[str]:
    """Return a plain-language retake explanation if a photo failed quality checks."""
    reasons: list[str] = []
    if not photo.quality.noReflections:
        reasons.append("glare or reflections obscuring details")
    if not photo.quality.correctBrightness:
        reasons.append("too dark or overexposed")
    if not photo.quality.noFingersOrObstructions:
        reasons.append("fingers, shadows, or an obstruction in frame")
    for issue in photo.quality.issues:
        lowered = issue.strip().lower()
        if "blur" in lowered and "blurry" not in " ".join(reasons):
            reasons.append("blurry or out of focus")
    if not reasons:
        return None
    return ", ".join(reasons)


def generate_followup_draft(
    session: VisitSession,
    *,
    language: Literal["en", "de"] = "en",
) -> FollowupDraftResponse:
    """Generate a plain-language homeowner follow-up message for all remaining missing items and photos.

    Only inspects **visible** items per ``ConditionalAction`` rules, plus any unresolved
    mandatory-photo ``missing`` flags (e.g. ``HAK``, ``Typenschild``) and poor-quality retake photos.
    """
    visibility = evaluate_visibility(session.checklist, session.items)

    missing_item_ids: list[str] = []
    missing_item_lines: list[str] = []
    missing_photo_slots: list[str] = []
    missing_photo_lines: list[str] = []

    for block in session.checklist.blocks:
        for segment in block.segments:
            for item in segment.items:
                if item.id not in visibility.visible_item_ids:
                    continue

                result = session.items.get(item.id)

                if isinstance(item, (RadioItem, FreetextItem)):
                    if not item.required:
                        continue
                    if result is None or result.status in ("missing", "conflict"):
                        missing_item_ids.append(item.id)
                        hint = f" ({item.description.strip()})" if item.description.strip() else ""
                        missing_item_lines.append(f"- {item.title}{hint}")

                elif isinstance(item, CheckboxItem):
                    required_parts = [part for part in item.parts if part.required]
                    if not required_parts:
                        continue
                    unfilled_parts = [
                        part.text
                        for part in required_parts
                        if result is None or result.status == "conflict" or not is_part_filled(result, part.id)
                    ]
                    if unfilled_parts:
                        missing_item_ids.append(item.id)
                        missing_item_lines.append(f"- {item.title}: {', '.join(unfilled_parts)}")

                elif isinstance(item, ImageItem):
                    for part in item.parts:
                        if not part.required:
                            continue
                        if result is None or not is_part_filled(result, part.id):
                            slot_label = f"{item.title} — {part.title}"
                            missing_photo_slots.append(slot_label)
                            desc = f": {part.description.strip()}" if part.description.strip() else ""
                            missing_photo_lines.append(f"- Photo of {part.title}{desc}")

    # Include unresolved mandatory-photo flags (e.g. Hausanschlusskasten HAK, boiler Typenschild)
    existing_slot_lower = " ".join(missing_photo_slots).lower()
    for flag in session.flags:
        if flag.resolved or flag.category != "missing":
            continue
        title_clean = flag.title.replace("Missing mandatory photo:", "").strip()
        if title_clean.lower() not in existing_slot_lower:
            missing_photo_slots.append(title_clean)
            missing_photo_lines.append(f"- Photo of {title_clean}: {flag.description}")
            existing_slot_lower += f" {title_clean.lower()}"

    # Include blurry / glare / obstructed photos needing a retake
    retake_lines: list[str] = []
    for photo in session.photos:
        reason = _describe_photo_retake_reason(photo)
        if reason is not None:
            label = photo.caption or photo.detectedCategory or photo.fileName
            retake_lines.append(f"- Retake photo ({label}): {reason}")

    if language == "de":
        subject = f"Kurze Rückfrage zu Ihrem Vor-Ort-Termin ({session.name})"
        intro = (
            "Guten Tag,\n\n"
            "vielen Dank für das freundliche Gespräch bei unserem Vor-Ort-Termin. "
            "Damit wir Ihr Angebot vollständig und ohne Rückfragen fertigstellen können, "
            "fehlen uns noch folgende Angaben bzw. Fotos:"
        )
        outro = (
            "\nSie können einfach direkt auf diese Nachricht antworten und eventuelle Fotos anhängen.\n\n"
            "Vielen Dank und beste Grüße\nIhr Beratungsteam"
        )
        all_complete = (
            "Guten Tag,\n\n"
            "vielen Dank für unseren Vor-Ort-Termin! Alle erforderlichen Angaben und Fotos "
            "liegen vollständig vor — wir erstellen nun Ihr Angebot.\n\n"
            "Beste Grüße\nIhr Beratungsteam"
        )
        info_heading = "\nOffene Angaben:"
        photo_heading = "\nNoch benötigte Fotos:"
        retake_heading = "\nBitte nochmals fotografieren (Bildqualität):"
    else:
        subject = f"Quick follow-up from your site visit ({session.name})"
        intro = (
            "Hello,\n\n"
            "Thank you for taking the time to walk us through your home during our site visit. "
            "To finalize an accurate quote without delays, could you please share the following missing details?"
        )
        outro = (
            "\nYou can simply reply directly to this message with your answers and any attached photos.\n\n"
            "Thank you very much,\nYour Energy Advisory Team"
        )
        all_complete = (
            "Hello,\n\n"
            "Thank you for our site visit! We already have all required details and photos on file "
            "and are now preparing your quote.\n\n"
            "Best regards,\nYour Energy Advisory Team"
        )
        info_heading = "\nMissing details:"
        photo_heading = "\nAdditional photos needed:"
        retake_heading = "\nPhotos to retake for clarity:"

    if not missing_item_lines and not missing_photo_lines and not retake_lines:
        message_body = all_complete
    else:
        sections = [intro]
        if missing_item_lines:
            sections.append(info_heading + "\n" + "\n".join(missing_item_lines))
        if missing_photo_lines:
            sections.append(photo_heading + "\n" + "\n".join(missing_photo_lines))
        if retake_lines:
            sections.append(retake_heading + "\n" + "\n".join(retake_lines))
        sections.append(outro)
        message_body = "\n".join(sections)

    return FollowupDraftResponse(
        subject=subject,
        messageBody=message_body,
        missingItemIds=missing_item_ids,
        missingPhotoSlots=missing_photo_slots,
    )


async def ingest_homeowner_message(
    session: VisitSession,
    request: IngestMessageRequest,
    *,
    router: Optional[Any] = None,
    tavily: Optional[TavilyService] = None,
    telemetry: Optional[ClickHouseService] = None,
    store: Optional[VisitStore] = None,
    photo_bytes_by_id: Optional[dict[str, tuple[bytes, str]]] = None,
    persist: bool = True,
) -> VisitSession:
    """Ingest a homeowner email or text reply and run incremental synthesis to fill remaining gaps."""
    cleaned_message = request.messageText.strip()
    if not cleaned_message:
        raise ValueError("Homeowner messageText must not be empty.")

    sender = request.sender.strip() or "Homeowner"
    now = _utc_now_iso()
    email_note = SupplementalNote(
        sourceId=f"email_{uuid.uuid4().hex[:8]}",
        kind="email",
        text=f"{sender}: {cleaned_message}",
        createdAt=now,
    )

    updated_session = session.model_copy(
        update={
            "supplementalNotes": [*session.supplementalNotes, email_note],
            "updatedAt": now,
        }
    )

    return await reanalyze_visit_incrementally(
        session=updated_session,
        router=router,
        tavily=tavily,
        telemetry=telemetry,
        store=store,
        photo_bytes_by_id=photo_bytes_by_id,
        persist=persist,
    )
