"""Stage B: Chronological transcript, voice note & homeowner email claim extractor.

Extracts structured site-visit claims across the 6 Reonic industry pillars from a
diarized ``MeetingTranscript`` plus optional ``SupplementalNote`` entries (voice
notes and homeowner follow-up emails), resolves chronological self-corrections
(verified measurements, drone readings, invoices, and post-quote timeline
revisions superseding earlier rough guesses), grounds every claim in verbatim
``EvidenceRef`` pointers, and parses spoken consultant field-override commands.
"""

from __future__ import annotations

import inspect
import json
import os
import re
import time
from typing import Any, Literal, Optional, Union

from pydantic import BaseModel, Field

from src.models.checklist_models import Checklist
from src.models.visit_models import (
    DomainPillar,
    EvidenceRef,
    MeetingTranscript,
    NoteOrEmailEvidenceRef,
    StageProvider,
    StageTrace,
    SupplementalNote,
    TranscriptEvidenceRef,
    VisitContractModel,
)
from src.services.checklist_engine import build_fillable_item_catalog
from src.services.integrations.model_router import ModelRouter, model_router

ClaimSourceType = Literal["transcript", "voice_note", "email"]

ClaimCertainty = Literal[
    "rough_estimate",
    "stated",
    "verified_measurement",
    "document_invoice",
    "post_quote_revision",
]

ALL_DOMAIN_PILLARS: tuple[DomainPillar, ...] = (
    "customer_profile_consumption",
    "roof_and_scaffolding",
    "electrical_and_meter_cabinet",
    "equipment_and_cable_routing",
    "existing_heating_and_dhw",
    "outdoor_hp_noise_condensate",
)

CERTAINTY_RANK: dict[ClaimCertainty, int] = {
    "rough_estimate": 1,
    "stated": 2,
    "verified_measurement": 3,
    "document_invoice": 4,
    "post_quote_revision": 4,
}

TRANSCRIPT_SYSTEM_INSTRUCTION = """You are Repilot Stage B, a German residential solar PV, battery storage,
wallbox, and heat-pump site-visit transcript analyst.

Extract ONLY facts explicitly supported by the provided chronological transcript segments, voice notes, or
homeowner emails. NEVER invent or assume unstated values.

Organize every claim into one of the 6 Reonic site-visit domain pillars:
1. customer_profile_consumption: Building type (Einfamilienhaus/Doppelhaushälfte/Reihenhaus), ownership,
   build & renovation history, annual electricity kWh & gas kWh / oil L consumption, EV/wallbox/Notstrom
   backup wishes, project timeline, aesthetics, smart energy management, competing offers, Denkmalschutz
   (heritage protection).
2. roof_and_scaffolding: Roof pitch (degrees), roof shape/tiles, Aufsparrendämmung (above-rafter
   insulation), asbestos/Welleternit mentions, dormers/roof windows/existing solar thermal, scaffolding
   (Gerüst) access & overhangs.
3. electrical_and_meter_cabinet: Zählerschrank age/condition/replacement need, VDE-AR-N 4100 compliance,
   § 14a EnWG controllable load / EEBUS / relay, active meter count (including second meters remembered
   mid-visit), meter serial/reading, existing PV or balcony solar (Balkonkraftwerk) remembered mid-visit.
4. equipment_and_cable_routing: Inverter, battery storage, and wallbox placement rooms, damp/frost risks,
   Kabelwege cable routing paths, rodent conduit, and future structural obstacles.
5. existing_heating_and_dhw: Existing gas/oil heating age & kW, oil tank disposal, Fußbodenheizung vs
   Heizkörper radiators (Vorlauftemperatur > 55°C), Warmwasserspeicher vs Durchlauferhitzer, Einbringweg
   stairs, beams, doorway width/height, and cellar ceiling height (< 2.10 m).
6. outdoor_hp_noise_condensate: Outdoor heat-pump placement pad, R290 propane shaft/drain setback (< 1 m),
   TA Lärm neighbor window/boundary distance (< 5 m), condensate drain, and Kernbohrung wall penetration.

CHRONOLOGICAL REVISION RULES:
- Track every chronological revision using the SAME canonical snake_case `claimKey` for earlier and later
  statements about the same attribute (e.g. `roof_pitch_degrees`, `neighbor_window_distance_m`,
  `project_timeline`, `active_meters_count`, `balcony_solar_present`).
- Later verified measurements (tape measure, drone reading), official documents/invoices (e.g. roofer
  invoice 35° overriding an earlier 40° guess; tape-measured 3.60 m overriding 6 m), post-quote timeline
  revisions (e.g. "In 4-6 months" overriding initial "As soon as possible"), and newly remembered facts
  (second active meter, son's balcony solar kit) supersede earlier rough guesses.
- Always include BOTH the earlier claim (with `isSuperseded=true` if already contradicted later) and the
  later authoritative claim with exact `segmentIndex`, `timeSeconds`, `speaker`, and a verbatim `quote`.
- For voice notes or homeowner emails, set `sourceType` to `"voice_note"` or `"email"` and provide the
  exact `sourceId` and verbatim `quote`."""

VOICE_COMMAND_SYSTEM_INSTRUCTION = """You are Repilot's spoken consultant field-override parser.

Convert a consultant's spoken command (e.g. "Set boiler doorway dimensions to 71 by 198 cm and meter
cabinet replacement to Yes") into targeted updates against the provided visible fillable checklist catalog.

RULES:
- ONLY target `itemId` values that appear in the provided fillable checklist catalog (`Radio`, `Checkbox`,
  or `Freetext`). NEVER target `Signature`, `Image`, or unlisted items.
- For `Radio` items, set `value` to the exact matching `part.id` from the item's `parts` list.
- For `Checkbox` items, set `value` to a list of exact matching `part.id` values from the item's `parts`.
- For `Freetext` items, set `value` to the concise cleaned text value requested by the consultant.
- If part of the spoken command does not clearly match any catalog item, add it to `unmatchedInstructions`
  instead of guessing."""


class _RawExtractedClaim(BaseModel):
    """Flat LLM-friendly schema for a single extracted claim prior to grounding."""

    claimKey: str = Field(min_length=1)
    domainPillar: DomainPillar
    label: str = Field(min_length=1)
    value: Union[str, int, float, bool]
    unit: Optional[str] = None
    confidence: float = Field(default=0.85, ge=0.0, le=1.0)
    certainty: ClaimCertainty = "stated"
    sourceType: ClaimSourceType = "transcript"
    segmentIndex: Optional[int] = None
    timeSeconds: Optional[float] = None
    speaker: Optional[str] = None
    sourceId: Optional[str] = None
    quote: str = Field(min_length=1)
    isSuperseded: bool = False
    revisionNote: Optional[str] = None
    candidateItemIds: list[str] = Field(default_factory=list)
    riskSignals: list[str] = Field(default_factory=list)


class _RawTranscriptExtractionResponse(BaseModel):
    """Structured reasoning payload returned by the LLM for Stage B."""

    claims: list[_RawExtractedClaim] = Field(default_factory=list)
    summaryNotes: list[str] = Field(default_factory=list)


class SupersededClaim(VisitContractModel):
    """Earlier rough statement superseded by a later verified measurement or revision."""

    claimKey: str
    domainPillar: DomainPillar
    value: Union[str, int, float, bool]
    unit: Optional[str] = None
    certainty: ClaimCertainty
    evidence: EvidenceRef
    supersededByClaimId: str
    reason: str


class ExtractedClaim(VisitContractModel):
    """Grounded authoritative claim with optional chronological revision audit trail."""

    claimId: str
    claimKey: str
    domainPillar: DomainPillar
    label: str
    value: Union[str, int, float, bool]
    unit: Optional[str] = None
    confidence: float = Field(ge=0.0, le=1.0)
    certainty: ClaimCertainty = "stated"
    evidence: EvidenceRef
    candidateItemIds: list[str] = Field(default_factory=list)
    riskSignals: list[str] = Field(default_factory=list)
    revisionNote: Optional[str] = None
    supersededClaims: list[SupersededClaim] = Field(default_factory=list)


class TranscriptExtractionResult(VisitContractModel):
    """Complete Stage B output organized by pillar with chronological revision auditability."""

    activeClaims: list[ExtractedClaim] = Field(default_factory=list)
    supersededClaims: list[SupersededClaim] = Field(default_factory=list)
    claimsByPillar: dict[DomainPillar, list[ExtractedClaim]] = Field(
        default_factory=lambda: {pillar: [] for pillar in ALL_DOMAIN_PILLARS}
    )
    summaryNotes: list[str] = Field(default_factory=list)
    sourceStats: dict[str, int] = Field(default_factory=dict)


class _RawVoiceOverride(BaseModel):
    """LLM-returned field override before catalog validation."""

    itemId: str = Field(min_length=1)
    value: Union[str, list[str]]
    displayValue: Optional[str] = None
    confidence: float = Field(default=0.9, ge=0.0, le=1.0)
    quote: str = Field(min_length=1)
    reasoning: str = ""


class _RawVoiceCommandResponse(BaseModel):
    """Structured reasoning payload returned by the LLM for spoken field overrides."""

    overrides: list[_RawVoiceOverride] = Field(default_factory=list)
    unmatchedInstructions: list[str] = Field(default_factory=list)


class VoiceFieldOverride(VisitContractModel):
    """Validated checklist field update parsed from a spoken consultant command."""

    itemId: str
    itemTitle: str
    itemType: Literal["Radio", "Checkbox", "Freetext"]
    value: Union[str, list[str]]
    displayValue: str
    confidence: float = Field(ge=0.0, le=1.0)
    evidence: NoteOrEmailEvidenceRef
    reasoning: str = ""


class VoiceCommandExtractionResult(VisitContractModel):
    """Result of parsing a spoken consultant field-correction command."""

    commandText: str
    overrides: list[VoiceFieldOverride] = Field(default_factory=list)
    unmatchedInstructions: list[str] = Field(default_factory=list)
    provider: StageProvider = "deterministic"
    trace: StageTrace


def _normalize_claim_key(raw_key: str) -> str:
    """Normalize a claim key to lowercase snake_case for reliable revision grouping."""
    cleaned = re.sub(r"[^a-zA-Z0-9]+", "_", raw_key.strip().lower()).strip("_")
    return cleaned or "unnamed_claim"


def _verbatim_quote(candidate_quote: str, source_text: str) -> str:
    """Return ``candidate_quote`` if it appears verbatim in ``source_text``, else ``source_text``."""
    stripped_source = source_text.strip()
    stripped_candidate = candidate_quote.strip()
    if stripped_candidate and stripped_candidate in stripped_source:
        return stripped_candidate
    if stripped_candidate:
        lower_source = stripped_source.lower()
        lower_candidate = stripped_candidate.lower()
        start = lower_source.find(lower_candidate)
        if start != -1:
            return stripped_source[start : start + len(stripped_candidate)]
    return stripped_source


def _find_best_segment_index(
    raw: _RawExtractedClaim,
    transcript: MeetingTranscript,
) -> Optional[int]:
    """Resolve the exact 0-based segment index in ``transcript.segments``."""
    segments = transcript.segments
    if not segments:
        return None

    if raw.segmentIndex is not None and 0 <= raw.segmentIndex < len(segments):
        return raw.segmentIndex

    lowered_quote = raw.quote.strip().lower()
    if lowered_quote:
        for idx, segment in enumerate(segments):
            if lowered_quote in segment.text.lower():
                return idx

    if raw.timeSeconds is not None:
        closest_idx = min(
            range(len(segments)),
            key=lambda idx: abs(segments[idx].timeSeconds - raw.timeSeconds),
        )
        return closest_idx

    return None


def _find_matching_note(
    raw: _RawExtractedClaim,
    supplemental_notes: list[SupplementalNote],
) -> Optional[tuple[int, SupplementalNote]]:
    """Resolve the matching ``SupplementalNote`` and its 0-based order index."""
    if not supplemental_notes:
        return None

    if raw.sourceId:
        for idx, note in enumerate(supplemental_notes):
            if note.sourceId == raw.sourceId:
                return idx, note

    lowered_quote = raw.quote.strip().lower()
    if lowered_quote:
        for idx, note in enumerate(supplemental_notes):
            if raw.sourceType in ("voice_note", "email") and note.kind != raw.sourceType:
                continue
            if lowered_quote in note.text.lower():
                return idx, note

    for idx, note in enumerate(supplemental_notes):
        if raw.sourceType == note.kind:
            return idx, note

    return None


def _ground_claim(
    raw: _RawExtractedClaim,
    transcript: Optional[MeetingTranscript],
    supplemental_notes: list[SupplementalNote],
    original_order: int,
) -> Optional[tuple[tuple[int, float, int], _RawExtractedClaim, EvidenceRef]]:
    """Ground a raw LLM claim to an authoritative ``EvidenceRef`` and chronological sort key.

    Returns ``None`` if the claim cannot be grounded in any supplied transcript segment
    or supplemental note.
    """
    if raw.sourceType == "transcript" and transcript is not None and transcript.segments:
        seg_idx = _find_best_segment_index(raw, transcript)
        if seg_idx is not None:
            segment = transcript.segments[seg_idx]
            evidence: EvidenceRef = TranscriptEvidenceRef(
                segmentIndex=seg_idx,
                timeSeconds=segment.timeSeconds,
                speaker=segment.speaker,
                quote=_verbatim_quote(raw.quote, segment.text),
            )
            return (0, float(segment.timeSeconds), seg_idx), raw, evidence

    if raw.sourceType in ("voice_note", "email") or (transcript is None or not transcript.segments):
        matched = _find_matching_note(raw, supplemental_notes)
        if matched is not None:
            note_idx, note = matched
            note_evidence: EvidenceRef = NoteOrEmailEvidenceRef(
                type=note.kind,
                sourceId=note.sourceId,
                quote=_verbatim_quote(raw.quote, note.text),
                createdAt=note.createdAt,
            )
            return (1, float(note_idx), original_order), raw, note_evidence

    if transcript is not None and transcript.segments:
        seg_idx = _find_best_segment_index(raw, transcript)
        if seg_idx is not None:
            segment = transcript.segments[seg_idx]
            fallback_evidence: EvidenceRef = TranscriptEvidenceRef(
                segmentIndex=seg_idx,
                timeSeconds=segment.timeSeconds,
                speaker=segment.speaker,
                quote=_verbatim_quote(raw.quote, segment.text),
            )
            return (0, float(segment.timeSeconds), seg_idx), raw, fallback_evidence

    return None


def _evidence_timestamp_label(evidence: EvidenceRef) -> str:
    """Format a concise location label for revision audit messages."""
    if isinstance(evidence, TranscriptEvidenceRef):
        return f"segment {evidence.segmentIndex} ({evidence.timeSeconds:.1f}s)"
    if isinstance(evidence, NoteOrEmailEvidenceRef):
        return f"{evidence.type} '{evidence.sourceId}'"
    return "later evidence"


def _should_supersede(
    current_raw: _RawExtractedClaim,
    current_sort: tuple[int, float, int],
    candidate_raw: _RawExtractedClaim,
    candidate_sort: tuple[int, float, int],
) -> bool:
    """Decide whether a chronologically later candidate claim supersedes the current winner."""
    if candidate_raw.isSuperseded and not current_raw.isSuperseded:
        return False
    if current_raw.isSuperseded and not candidate_raw.isSuperseded:
        return True

    # Post-visit voice notes and homeowner emails always refine earlier transcript statements
    # unless explicitly marked rough_estimate against a verified document.
    if candidate_sort[0] > current_sort[0]:
        return CERTAINTY_RANK[candidate_raw.certainty] >= CERTAINTY_RANK["stated"] or (
            CERTAINTY_RANK[candidate_raw.certainty] >= CERTAINTY_RANK[current_raw.certainty]
        )

    if candidate_raw.certainty in ("verified_measurement", "document_invoice", "post_quote_revision"):
        return True

    return CERTAINTY_RANK[candidate_raw.certainty] >= CERTAINTY_RANK[current_raw.certainty]


def resolve_chronological_revisions(
    raw_claims: list[_RawExtractedClaim],
    transcript: Optional[MeetingTranscript],
    supplemental_notes: list[SupplementalNote],
    valid_item_ids: Optional[set[str]] = None,
) -> tuple[list[ExtractedClaim], list[SupersededClaim]]:
    """Ground claims and deterministically resolve chronological self-corrections.

    Claims sharing the same normalized ``claimKey`` are ordered chronologically
    (transcript segments by ``timeSeconds`` and ``segmentIndex``, followed by
    supplemental voice notes and emails). Later verified measurements, invoice
    readings, post-quote revisions, or equal/higher-certainty updates supersede
    earlier rough guesses while retaining every superseded claim for auditability.
    """
    grouped: dict[str, list[tuple[tuple[int, float, int], _RawExtractedClaim, EvidenceRef]]] = {}

    for order_idx, raw in enumerate(raw_claims):
        grounded = _ground_claim(raw, transcript, supplemental_notes, order_idx)
        if grounded is None:
            continue
        key = _normalize_claim_key(raw.claimKey)
        grouped.setdefault(key, []).append(grounded)

    active_claims: list[ExtractedClaim] = []
    all_superseded: list[SupersededClaim] = []

    for claim_idx, (claim_key, entries) in enumerate(grouped.items(), start=1):
        ordered = sorted(entries, key=lambda item: item[0])
        winner_sort, winner_raw, winner_evidence = ordered[0]
        losers: list[tuple[tuple[int, float, int], _RawExtractedClaim, EvidenceRef]] = []

        for candidate in ordered[1:]:
            cand_sort, cand_raw, cand_evidence = candidate
            if _should_supersede(winner_raw, winner_sort, cand_raw, cand_sort):
                losers.append((winner_sort, winner_raw, winner_evidence))
                winner_sort, winner_raw, winner_evidence = cand_sort, cand_raw, cand_evidence
            else:
                losers.append(candidate)

        claim_id = f"claim_{claim_idx:03d}_{claim_key}"
        superseded_for_claim: list[SupersededClaim] = []

        for _, loser_raw, loser_evidence in losers:
            reason = (
                winner_raw.revisionNote
                or loser_raw.revisionNote
                or (
                    f"Superseded by {winner_raw.certainty} at "
                    f"{_evidence_timestamp_label(winner_evidence)}"
                )
            )
            superseded_entry = SupersededClaim(
                claimKey=claim_key,
                domainPillar=loser_raw.domainPillar,
                value=loser_raw.value,
                unit=loser_raw.unit,
                certainty=loser_raw.certainty,
                evidence=loser_evidence,
                supersededByClaimId=claim_id,
                reason=reason,
            )
            superseded_for_claim.append(superseded_entry)
            all_superseded.append(superseded_entry)

        filtered_item_ids = list(
            dict.fromkeys(
                item_id
                for item_id in winner_raw.candidateItemIds
                if valid_item_ids is None or item_id in valid_item_ids
            )
        )
        deduped_risks = list(dict.fromkeys(sig.strip() for sig in winner_raw.riskSignals if sig.strip()))

        active_claims.append(
            ExtractedClaim(
                claimId=claim_id,
                claimKey=claim_key,
                domainPillar=winner_raw.domainPillar,
                label=winner_raw.label.strip(),
                value=winner_raw.value,
                unit=winner_raw.unit,
                confidence=winner_raw.confidence,
                certainty=winner_raw.certainty,
                evidence=winner_evidence,
                candidateItemIds=filtered_item_ids,
                riskSignals=deduped_risks,
                revisionNote=winner_raw.revisionNote,
                supersededClaims=superseded_for_claim,
            )
        )

    return active_claims, all_superseded


def _format_transcript_prompt(
    transcript: Optional[MeetingTranscript],
    supplemental_notes: list[SupplementalNote],
    checklist_catalog: list[dict[str, Any]],
) -> str:
    """Build a structured prompt containing chronological transcript lines, notes, and catalog."""
    sections: list[str] = []

    if transcript is not None and transcript.segments:
        lines = [f"MEETING TRANSCRIPT ({transcript.meetingName}):"]
        for idx, segment in enumerate(transcript.segments):
            lines.append(f"[{idx}] @{segment.timeSeconds:.2f}s {segment.speaker}: {segment.text}")
        sections.append("\n".join(lines))
    else:
        sections.append("MEETING TRANSCRIPT: (none provided)")

    if supplemental_notes:
        note_lines = ["SUPPLEMENTAL VOICE NOTES & HOMEOWNER EMAILS (chronological post/mid-visit):"]
        for note in supplemental_notes:
            note_lines.append(
                f"[{note.kind} | sourceId={note.sourceId} | createdAt={note.createdAt}]: {note.text}"
            )
        sections.append("\n".join(note_lines))

    if checklist_catalog:
        compact_catalog = [
            {
                "itemId": entry["itemId"],
                "itemType": entry["itemType"],
                "segmentName": entry["segmentName"],
                "title": entry["title"],
                "parts": [part["text"] for part in entry.get("parts", [])],
            }
            for entry in checklist_catalog
        ]
        sections.append(
            "VISIBLE FILLABLE CHECKLIST ITEMS (use `itemId` in `candidateItemIds` where relevant):\n"
            + json.dumps(compact_catalog, ensure_ascii=False)
        )

    sections.append(
        "Extract all factual claims across the 6 domain pillars, preserving chronological revisions "
        "with exact segmentIndex, timeSeconds, speaker, sourceId, and verbatim quotes."
    )
    return "\n\n".join(sections)


def _env_flag_enabled(name: str, default: bool = False) -> bool:
    """Parse a boolean environment variable flag with a safe fallback."""
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _stage_b_use_fast_model() -> bool:
    """Return True when Stage B transcript extraction should route to GEMINI_FAST_MODEL."""
    return _env_flag_enabled("STAGE_B_USE_FAST_MODEL", default=True)


def _router_supports_fast_model(router_obj: Any) -> bool:
    """Check whether a router's generate_structured_reasoning accepts use_fast_model."""
    fn = getattr(router_obj, "generate_structured_reasoning", None)
    if fn is None:
        return False
    try:
        params = inspect.signature(fn).parameters
    except (TypeError, ValueError):
        return False
    return "use_fast_model" in params or any(
        p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values()
    )


async def extract_transcript_claims(
    transcript: Optional[MeetingTranscript],
    supplemental_notes: Optional[list[SupplementalNote]] = None,
    checklist: Optional[Checklist] = None,
    visible_item_ids: Optional[set[str]] = None,
    router: Optional[ModelRouter] = None,
    use_fast_model: Optional[bool] = None,
) -> tuple[TranscriptExtractionResult, StageTrace]:
    """Run Stage B structured claim extraction across transcript, voice notes, and emails.

    Returns ``(TranscriptExtractionResult, StageTrace)`` with ``stage="transcript_extraction"``.
    """
    started = time.perf_counter()
    notes = list(supplemental_notes or [])
    segment_count = len(transcript.segments) if transcript is not None else 0
    voice_note_count = sum(1 for note in notes if note.kind == "voice_note")
    email_count = sum(1 for note in notes if note.kind == "email")

    if segment_count == 0 and not notes:
        duration_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
        empty_result = TranscriptExtractionResult(
            activeClaims=[],
            supersededClaims=[],
            claimsByPillar={pillar: [] for pillar in ALL_DOMAIN_PILLARS},
            summaryNotes=[],
            sourceStats={
                "segmentCount": 0,
                "voiceNoteCount": 0,
                "emailCount": 0,
                "activeClaimCount": 0,
                "supersededClaimCount": 0,
            },
        )
        empty_trace = StageTrace(
            stage="transcript_extraction",
            provider="deterministic",
            model="none",
            durationMs=duration_ms,
            fallbackUsed=False,
            summary={
                "reason": "empty_input",
                "segmentCount": 0,
                "voiceNoteCount": 0,
                "emailCount": 0,
                "activeClaimCount": 0,
                "supersededClaimCount": 0,
            },
        )
        return empty_result, empty_trace

    catalog = build_fillable_item_catalog(checklist, visible_item_ids) if checklist is not None else []
    valid_item_ids = {entry["itemId"] for entry in catalog} if catalog else None
    prompt = _format_transcript_prompt(transcript, notes, catalog)

    active_router = router or model_router
    should_use_fast = _stage_b_use_fast_model() if use_fast_model is None else use_fast_model
    reasoning_kwargs: dict[str, Any] = {
        "stage": "transcript_extraction",
        "prompt": prompt,
        "response_model": _RawTranscriptExtractionResponse,
        "system_instruction": TRANSCRIPT_SYSTEM_INSTRUCTION,
    }
    if should_use_fast and _router_supports_fast_model(active_router):
        reasoning_kwargs["use_fast_model"] = True

    raw_response, trace = await active_router.generate_structured_reasoning(**reasoning_kwargs)

    active_claims, superseded_claims = resolve_chronological_revisions(
        raw_claims=raw_response.claims,
        transcript=transcript,
        supplemental_notes=notes,
        valid_item_ids=valid_item_ids,
    )

    claims_by_pillar: dict[DomainPillar, list[ExtractedClaim]] = {
        pillar: [] for pillar in ALL_DOMAIN_PILLARS
    }
    for claim in active_claims:
        claims_by_pillar[claim.domainPillar].append(claim)

    pillars_covered = [pillar for pillar, items in claims_by_pillar.items() if items]
    source_stats = {
        "segmentCount": segment_count,
        "voiceNoteCount": voice_note_count,
        "emailCount": email_count,
        "activeClaimCount": len(active_claims),
        "supersededClaimCount": len(superseded_claims),
    }

    result = TranscriptExtractionResult(
        activeClaims=active_claims,
        supersededClaims=superseded_claims,
        claimsByPillar=claims_by_pillar,
        summaryNotes=list(raw_response.summaryNotes),
        sourceStats=source_stats,
    )

    duration_ms = max(trace.durationMs, int(round((time.perf_counter() - started) * 1000)))
    enriched_trace = trace.model_copy(
        update={
            "durationMs": duration_ms,
            "summary": {
                **trace.summary,
                **source_stats,
                "pillarsCovered": pillars_covered,
            },
        }
    )
    return result, enriched_trace


def _resolve_part_id(candidate: str, parts: list[dict[str, Any]]) -> Optional[tuple[str, str]]:
    """Match a candidate string against a checklist item's ``parts`` by exact ID or label."""
    stripped = candidate.strip()
    if not stripped:
        return None
    for part in parts:
        if part["id"] == stripped:
            return part["id"], part["text"]
    lowered = stripped.lower()
    for part in parts:
        if part["text"].strip().lower() == lowered:
            return part["id"], part["text"]
    return None


def _validate_voice_override(
    raw: _RawVoiceOverride,
    catalog_by_id: dict[str, dict[str, Any]],
    command_text: str,
    source_id: str,
    created_at: str,
) -> Optional[VoiceFieldOverride]:
    """Validate and normalize a raw spoken field override against the fillable checklist catalog."""
    entry = catalog_by_id.get(raw.itemId)
    if entry is None:
        return None

    item_type = entry["itemType"]
    parts = entry.get("parts", [])
    quote = _verbatim_quote(raw.quote, command_text)
    evidence = NoteOrEmailEvidenceRef(
        type="voice_note",
        sourceId=source_id,
        quote=quote,
        createdAt=created_at,
    )

    if item_type == "Radio":
        if not isinstance(raw.value, str):
            return None
        matched = _resolve_part_id(raw.value, parts)
        if matched is None:
            return None
        part_id, part_text = matched
        return VoiceFieldOverride(
            itemId=entry["itemId"],
            itemTitle=entry["title"],
            itemType="Radio",
            value=part_id,
            displayValue=raw.displayValue.strip() if raw.displayValue else part_text,
            confidence=raw.confidence,
            evidence=evidence,
            reasoning=raw.reasoning.strip(),
        )

    if item_type == "Checkbox":
        raw_values = raw.value if isinstance(raw.value, list) else [raw.value]
        resolved_ids: list[str] = []
        resolved_labels: list[str] = []
        for candidate in raw_values:
            if not isinstance(candidate, str):
                continue
            matched = _resolve_part_id(candidate, parts)
            if matched is not None and matched[0] not in resolved_ids:
                resolved_ids.append(matched[0])
                resolved_labels.append(matched[1])
        if not resolved_ids:
            return None
        return VoiceFieldOverride(
            itemId=entry["itemId"],
            itemTitle=entry["title"],
            itemType="Checkbox",
            value=resolved_ids,
            displayValue=raw.displayValue.strip() if raw.displayValue else ", ".join(resolved_labels),
            confidence=raw.confidence,
            evidence=evidence,
            reasoning=raw.reasoning.strip(),
        )

    if item_type == "Freetext":
        text_value = raw.value if isinstance(raw.value, str) else ", ".join(raw.value)
        cleaned_text = text_value.strip()
        if not cleaned_text:
            return None
        return VoiceFieldOverride(
            itemId=entry["itemId"],
            itemTitle=entry["title"],
            itemType="Freetext",
            value=cleaned_text,
            displayValue=raw.displayValue.strip() if raw.displayValue else cleaned_text,
            confidence=raw.confidence,
            evidence=evidence,
            reasoning=raw.reasoning.strip(),
        )

    return None


async def parse_spoken_field_overrides(
    command_text: str,
    checklist: Checklist,
    visible_item_ids: Optional[set[str]] = None,
    source_id: str = "voice_command",
    created_at: str = "",
    router: Optional[ModelRouter] = None,
) -> VoiceCommandExtractionResult:
    """Parse spoken consultant field-override commands into validated checklist updates.

    Suitable for direct consumption by ``refinement_service.py`` and ``voice_router.py``.
    """
    started = time.perf_counter()
    cleaned_command = command_text.strip()
    catalog = build_fillable_item_catalog(checklist, visible_item_ids)

    if not cleaned_command or not catalog:
        duration_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
        empty_trace = StageTrace(
            stage="transcript_extraction",
            provider="deterministic",
            model="none",
            durationMs=duration_ms,
            fallbackUsed=False,
            summary={
                "mode": "voice_field_override",
                "overrideCount": 0,
                "unmatchedCount": 0,
            },
        )
        return VoiceCommandExtractionResult(
            commandText=cleaned_command,
            overrides=[],
            unmatchedInstructions=[],
            provider="deterministic",
            trace=empty_trace,
        )

    prompt = (
        f"SPOKEN CONSULTANT COMMAND:\n{cleaned_command}\n\n"
        "VISIBLE FILLABLE CHECKLIST CATALOG:\n"
        + json.dumps(catalog, ensure_ascii=False)
    )

    active_router = router or model_router
    raw_response, trace = await active_router.generate_structured_reasoning(
        stage="transcript_extraction",
        prompt=prompt,
        response_model=_RawVoiceCommandResponse,
        system_instruction=VOICE_COMMAND_SYSTEM_INSTRUCTION,
    )

    catalog_by_id = {entry["itemId"]: entry for entry in catalog}
    overrides: list[VoiceFieldOverride] = []
    unmatched = list(raw_response.unmatchedInstructions)
    seen_item_ids: set[str] = set()

    for raw_override in raw_response.overrides:
        validated = _validate_voice_override(
            raw=raw_override,
            catalog_by_id=catalog_by_id,
            command_text=cleaned_command,
            source_id=source_id,
            created_at=created_at,
        )
        if validated is None:
            unmatched.append(raw_override.quote)
            continue
        if validated.itemId in seen_item_ids:
            overrides = [item for item in overrides if item.itemId != validated.itemId]
        seen_item_ids.add(validated.itemId)
        overrides.append(validated)

    duration_ms = max(trace.durationMs, int(round((time.perf_counter() - started) * 1000)))
    enriched_trace = trace.model_copy(
        update={
            "durationMs": duration_ms,
            "summary": {
                **trace.summary,
                "mode": "voice_field_override",
                "overrideCount": len(overrides),
                "unmatchedCount": len(unmatched),
            },
        }
    )

    return VoiceCommandExtractionResult(
        commandText=cleaned_command,
        overrides=overrides,
        unmatchedInstructions=unmatched,
        provider=enriched_trace.provider,
        trace=enriched_trace,
    )
