"""Unit tests for Stage B chronological transcript, voice note & email claim extraction."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Optional, TypeVar

import pytest
from pydantic import BaseModel

from src.models.checklist_models import Checklist
from src.models.visit_models import (
    MeetingTranscript,
    NoteOrEmailEvidenceRef,
    StageName,
    StageProvider,
    StageTrace,
    SupplementalNote,
    TranscriptEvidenceRef,
)
from src.services.integrations.model_router import ModelRouter
from src.services.pipeline.transcript_stage import (
    ALL_DOMAIN_PILLARS,
    _RawExtractedClaim,
    _RawTranscriptExtractionResponse,
    _RawVoiceCommandResponse,
    _RawVoiceOverride,
    extract_transcript_claims,
    parse_spoken_field_overrides,
)

T = TypeVar("T", bound=BaseModel)

CHALLENGE_JSON_DIR = (
    Path(__file__).resolve().parents[2]
    / "documentation"
    / "challenge"
    / "images"
    / "image_jsons"
)


def _load_transcript(file_name: str) -> MeetingTranscript:
    raw = json.loads((CHALLENGE_JSON_DIR / file_name).read_text(encoding="utf-8"))
    return MeetingTranscript.model_validate(raw)


def _load_example_checklist() -> Checklist:
    raw = json.loads((CHALLENGE_JSON_DIR / "checklist.example.en.json").read_text(encoding="utf-8"))
    return Checklist.model_validate(raw)


class FakeModelRouter(ModelRouter):
    """Deterministic async ModelRouter stand-in capturing prompt calls and returning canned payloads."""

    def __init__(
        self,
        payload: BaseModel,
        provider: StageProvider = "gemini",
        model: str = "gemini-2.5-pro",
        fallback_used: bool = False,
    ) -> None:
        self.payload = payload
        self.provider: StageProvider = provider
        self.model = model
        self.fallback_used = fallback_used
        self.calls: list[dict[str, Any]] = []

    async def generate_structured_reasoning(
        self,
        stage: StageName,
        prompt: str,
        response_model: type[T],
        system_instruction: Optional[str] = None,
    ) -> tuple[T, StageTrace]:
        self.calls.append(
            {
                "stage": stage,
                "prompt": prompt,
                "response_model": response_model,
                "system_instruction": system_instruction,
            }
        )
        validated = response_model.model_validate(self.payload.model_dump())
        trace = StageTrace(
            stage=stage,
            provider=self.provider,
            model=self.model,
            durationMs=42,
            fallbackUsed=self.fallback_used,
            summary={"tier": "deep_reasoning"},
        )
        return validated, trace


@pytest.mark.asyncio
async def test_transcript_3_resolves_roofer_invoice_and_tape_measurement_revisions() -> None:
    """Verify 35° roofer invoice overrides 40° guess and 3.60 m overrides 6 m on transcript-3.json."""
    transcript = _load_transcript("transcript-3.json")
    checklist = _load_example_checklist()

    # Verify real segments in transcript-3.json match expected quotes
    assert "Six metres at least" in transcript.segments[167].text
    assert "Three sixty. To the neighbour's kitchen window." in transcript.segments[169].text
    assert "forty degrees" in transcript.segments[187].text
    assert "Thirty-five degrees. Not forty." in transcript.segments[285].text

    canned = _RawTranscriptExtractionResponse(
        claims=[
            _RawExtractedClaim(
                claimKey="neighbor_window_distance_m",
                domainPillar="outdoor_hp_noise_condensate",
                label="Distance to neighbor kitchen window",
                value=6.0,
                unit="m",
                confidence=0.6,
                certainty="rough_estimate",
                sourceType="transcript",
                segmentIndex=167,
                # Deliberately pass stale timestamp/speaker to verify authoritative grounding
                timeSeconds=0.0,
                speaker="Wrong Speaker",
                quote="Six metres at least, I'd say.",
            ),
            _RawExtractedClaim(
                claimKey="neighbor_window_distance_m",
                domainPillar="outdoor_hp_noise_condensate",
                label="Distance to neighbor kitchen window",
                value=3.6,
                unit="m",
                confidence=0.98,
                certainty="verified_measurement",
                sourceType="transcript",
                segmentIndex=169,
                timeSeconds=1084.362,
                speaker="Speaker 1",
                quote="Three sixty. To the neighbour's kitchen window.",
                revisionNote="Tape-measured 3.60 m supersedes homeowner's 6 m estimate",
                candidateItemIds=["a2aa5384-bca5-49f5-8528-3055955fa440"],
                riskSignals=["ta_laerm_setback"],
            ),
            _RawExtractedClaim(
                claimKey="roof_pitch_degrees",
                domainPillar="roof_and_scaffolding",
                label="Roof pitch",
                value=40,
                unit="°",
                confidence=0.65,
                certainty="rough_estimate",
                sourceType="transcript",
                segmentIndex=187,
                timeSeconds=1189.136,
                speaker="Speaker 2",
                quote="The roofer said forty degrees, I think. Roughly.",
            ),
            _RawExtractedClaim(
                claimKey="roof_pitch_degrees",
                domainPillar="roof_and_scaffolding",
                label="Roof pitch",
                value=35,
                unit="°",
                confidence=0.99,
                certainty="document_invoice",
                sourceType="transcript",
                segmentIndex=285,
                timeSeconds=1750.61,
                speaker="Speaker 2",
                quote="Here. Thirty-five degrees. Not forty.",
                revisionNote="Roofer invoice confirms 35° instead of earlier 40° guess",
                candidateItemIds=["faf31360-166e-49e0-b2e1-0448c2138fc5"],
            ),
            _RawExtractedClaim(
                claimKey="boiler_doorway_dimensions_cm",
                domainPillar="existing_heating_and_dhw",
                label="Narrowest doorway passage",
                value="71 x 198 cm",
                unit="cm",
                confidence=0.96,
                certainty="verified_measurement",
                sourceType="transcript",
                segmentIndex=68,
                timeSeconds=415.567,
                speaker="Speaker 1",
                quote="Seventy-one wide, and one ninety-eight high.",
                candidateItemIds=["4de79312-09c1-4786-af04-56ff91d32a12"],
                riskSignals=["narrow_einbringweg"],
            ),
        ],
        summaryNotes=["Roofer invoice corrected roof pitch from 40° to 35°; TA Lärm risk at 3.60 m."],
    )
    router = FakeModelRouter(payload=canned)

    result, trace = await extract_transcript_claims(
        transcript=transcript,
        checklist=checklist,
        router=router,
    )

    assert trace.stage == "transcript_extraction"
    assert trace.provider == "gemini"
    assert trace.summary["segmentCount"] == len(transcript.segments)
    assert trace.summary["activeClaimCount"] == 3
    assert trace.summary["supersededClaimCount"] == 2
    assert set(result.claimsByPillar.keys()) == set(ALL_DOMAIN_PILLARS)

    claims_by_key = {claim.claimKey: claim for claim in result.activeClaims}

    pitch = claims_by_key["roof_pitch_degrees"]
    assert pitch.value == 35
    assert pitch.certainty == "document_invoice"
    assert isinstance(pitch.evidence, TranscriptEvidenceRef)
    assert pitch.evidence.segmentIndex == 285
    assert pitch.evidence.timeSeconds == pytest.approx(transcript.segments[285].timeSeconds)
    assert pitch.evidence.speaker == transcript.segments[285].speaker
    assert pitch.evidence.quote in transcript.segments[285].text
    assert len(pitch.supersededClaims) == 1
    assert pitch.supersededClaims[0].value == 40
    assert isinstance(pitch.supersededClaims[0].evidence, TranscriptEvidenceRef)
    assert pitch.supersededClaims[0].evidence.segmentIndex == 187

    distance = claims_by_key["neighbor_window_distance_m"]
    assert distance.value == 3.6
    assert distance.certainty == "verified_measurement"
    assert "ta_laerm_setback" in distance.riskSignals
    assert isinstance(distance.evidence, TranscriptEvidenceRef)
    assert distance.evidence.segmentIndex == 169
    assert distance.evidence.timeSeconds == pytest.approx(transcript.segments[169].timeSeconds)
    assert len(distance.supersededClaims) == 1
    # Verify authoritative grounding corrected the deliberately wrong speaker/timestamp on seg 167
    superseded_dist_ev = distance.supersededClaims[0].evidence
    assert isinstance(superseded_dist_ev, TranscriptEvidenceRef)
    assert superseded_dist_ev.segmentIndex == 167
    assert superseded_dist_ev.timeSeconds == pytest.approx(transcript.segments[167].timeSeconds)
    assert superseded_dist_ev.speaker == transcript.segments[167].speaker


@pytest.mark.asyncio
async def test_transcript_1_post_quote_timeline_and_drone_pitch_override() -> None:
    """Verify post-quote timeline 'In 4-6 months' overrides 'As soon as possible' on transcript-1.json."""
    transcript = _load_transcript("transcript-1.json")

    assert "as soon as possible" in transcript.segments[12].text.lower()
    assert "four, five, six months" in transcript.segments[294].text.lower()
    assert "twenty-eight degrees" in transcript.segments[210].text.lower()

    canned = _RawTranscriptExtractionResponse(
        claims=[
            _RawExtractedClaim(
                claimKey="project_timeline",
                domainPillar="customer_profile_consumption",
                label="Desired project timeline",
                value="As soon as possible",
                confidence=0.85,
                certainty="stated",
                sourceType="transcript",
                segmentIndex=12,
                timeSeconds=55.05,
                speaker="Speaker 2",
                quote="Honestly, as soon as possible. The old boiler is really struggling.",
            ),
            _RawExtractedClaim(
                claimKey="project_timeline",
                domainPillar="customer_profile_consumption",
                label="Desired project timeline",
                value="In 4-6 months",
                confidence=0.97,
                certainty="post_quote_revision",
                sourceType="transcript",
                segmentIndex=294,
                timeSeconds=1610.32,
                speaker="Speaker 2",
                quote="Realistically, beginning of next year. So four, five, six months from now.",
                revisionNote="Homeowner revised timeline after seeing quote",
                candidateItemIds=["9e6950c6-70b7-4121-acb7-f4a348826585"],
            ),
            _RawExtractedClaim(
                claimKey="roof_pitch_degrees",
                domainPillar="roof_and_scaffolding",
                label="Roof pitch",
                value=25,
                unit="°",
                confidence=0.6,
                certainty="rough_estimate",
                sourceType="transcript",
                segmentIndex=208,
                timeSeconds=1158.56,
                speaker="Speaker 1",
                quote="Earlier I said about twenty-five, didn't I?",
            ),
            _RawExtractedClaim(
                claimKey="roof_pitch_degrees",
                domainPillar="roof_and_scaffolding",
                label="Roof pitch",
                value=28,
                unit="°",
                confidence=0.95,
                certainty="verified_measurement",
                sourceType="transcript",
                segmentIndex=210,
                timeSeconds=1164.67,
                speaker="Speaker 1",
                quote="The drone says twenty-eight degrees.",
            ),
        ],
    )
    router = FakeModelRouter(payload=canned, provider="nebius", model="nvidia/nemotron", fallback_used=True)

    result, trace = await extract_transcript_claims(transcript=transcript, router=router)

    assert trace.stage == "transcript_extraction"
    assert trace.provider == "nebius"
    assert trace.fallbackUsed is True
    assert trace.summary["supersededClaimCount"] == 2

    by_key = {claim.claimKey: claim for claim in result.activeClaims}
    assert by_key["project_timeline"].value == "In 4-6 months"
    timeline_ev = by_key["project_timeline"].evidence
    assert isinstance(timeline_ev, TranscriptEvidenceRef)
    assert timeline_ev.segmentIndex == 294
    assert by_key["project_timeline"].supersededClaims[0].value == "As soon as possible"
    assert by_key["roof_pitch_degrees"].value == 28
    assert by_key["roof_pitch_degrees"].supersededClaims[0].value == 25


@pytest.mark.asyncio
async def test_transcript_2_with_voice_note_and_homeowner_email_ingestion() -> None:
    """Verify mid-visit balcony solar/second meter discovery plus voice note & email grounding."""
    transcript = _load_transcript("transcript-2.json")

    assert "plug-in thing on his balcony" in transcript.segments[83].text
    assert "two meters in here" in transcript.segments[112].text

    notes = [
        SupplementalNote(
            sourceId="vn_001",
            kind="voice_note",
            text="Measured cellar ceiling height in boiler room at 2.02 meters, tight for buffer cylinder.",
            createdAt="2026-11-28T15:10:00Z",
        ),
        SupplementalNote(
            sourceId="email_001",
            kind="email",
            text="Checked our utility bill: annual electricity is 6,400 kWh and we confirmed no heritage listing.",
            createdAt="2026-11-28T18:30:00Z",
        ),
    ]

    canned = _RawTranscriptExtractionResponse(
        claims=[
            _RawExtractedClaim(
                claimKey="balcony_solar_present",
                domainPillar="electrical_and_meter_cabinet",
                label="Existing balcony solar system",
                value=True,
                confidence=0.95,
                certainty="stated",
                sourceType="transcript",
                segmentIndex=83,
                timeSeconds=481.425,
                speaker="Speaker 2",
                quote="Well, Jonas has that plug-in thing on his balcony. Up top.",
            ),
            _RawExtractedClaim(
                claimKey="active_meters_count",
                domainPillar="electrical_and_meter_cabinet",
                label="Active electricity meters",
                value=2,
                confidence=0.98,
                certainty="verified_measurement",
                sourceType="transcript",
                segmentIndex=112,
                timeSeconds=666.278,
                speaker="Speaker 1",
                quote="You've got two meters in here.",
            ),
            _RawExtractedClaim(
                claimKey="cellar_ceiling_height_m",
                domainPillar="existing_heating_and_dhw",
                label="Boiler room ceiling height",
                value=2.02,
                unit="m",
                confidence=0.96,
                certainty="verified_measurement",
                sourceType="voice_note",
                sourceId="vn_001",
                quote="cellar ceiling height in boiler room at 2.02 meters",
                riskSignals=["low_cellar_ceiling"],
            ),
            _RawExtractedClaim(
                claimKey="annual_electricity_kwh",
                domainPillar="customer_profile_consumption",
                label="Annual electricity consumption",
                value=6400,
                unit="kWh/yr",
                confidence=0.97,
                certainty="document_invoice",
                sourceType="email",
                sourceId="email_001",
                quote="annual electricity is 6,400 kWh",
            ),
        ]
    )
    router = FakeModelRouter(payload=canned)

    result, trace = await extract_transcript_claims(
        transcript=transcript,
        supplemental_notes=notes,
        router=router,
    )

    assert trace.summary["voiceNoteCount"] == 1
    assert trace.summary["emailCount"] == 1
    assert trace.summary["activeClaimCount"] == 4
    assert "vn_001" in router.calls[0]["prompt"]
    assert "email_001" in router.calls[0]["prompt"]

    by_key = {claim.claimKey: claim for claim in result.activeClaims}

    assert by_key["balcony_solar_present"].value is True
    assert by_key["active_meters_count"].value == 2

    vn_claim = by_key["cellar_ceiling_height_m"]
    assert isinstance(vn_claim.evidence, NoteOrEmailEvidenceRef)
    assert vn_claim.evidence.type == "voice_note"
    assert vn_claim.evidence.sourceId == "vn_001"
    assert vn_claim.evidence.createdAt == "2026-11-28T15:10:00Z"
    assert vn_claim.evidence.quote in notes[0].text

    email_claim = by_key["annual_electricity_kwh"]
    assert isinstance(email_claim.evidence, NoteOrEmailEvidenceRef)
    assert email_claim.evidence.type == "email"
    assert email_claim.evidence.sourceId == "email_001"
    assert email_claim.evidence.createdAt == "2026-11-28T18:30:00Z"
    assert email_claim.evidence.quote in notes[1].text


@pytest.mark.asyncio
async def test_spoken_consultant_field_override_parser_validates_against_catalog() -> None:
    """Verify spoken field-override commands map to valid Radio/Checkbox/Freetext items and reject Signatures."""
    checklist = _load_example_checklist()
    command = (
        "Set boiler doorway dimensions to 71 by 198 cm, "
        "meter cabinet replacement to Yes, and hot water supply to Hot water storage tank."
    )

    canned = _RawVoiceCommandResponse(
        overrides=[
            _RawVoiceOverride(
                itemId="4de79312-09c1-4786-af04-56ff91d32a12",
                value="71 x 198 cm",
                confidence=0.96,
                quote="boiler doorway dimensions to 71 by 198 cm",
                reasoning="Consultant provided measured narrowest passage dimensions.",
            ),
            _RawVoiceOverride(
                itemId="9e18fc3f-02f8-4064-bc94-9179ee9393de",
                # Provide label text "Yes" to verify deterministic resolution to exact partId
                value="Yes",
                confidence=0.98,
                quote="meter cabinet replacement to Yes",
                reasoning="Explicit Yes selection for meter cabinet replacement.",
            ),
            _RawVoiceOverride(
                itemId="b4da743f-5a00-4b3f-b8d5-2a2760ad8a3a",
                value=["Hot water storage tank"],
                confidence=0.94,
                quote="hot water supply to Hot water storage tank",
                reasoning="Selected Hot water storage tank checkbox part.",
            ),
            # Attempt to target a Signature item — must be rejected into unmatchedInstructions
            _RawVoiceOverride(
                itemId="e0d8bd3b-0d3e-4a17-b804-9d4e11145ecd",
                value="Signed",
                confidence=0.5,
                quote="sign the consultant signature",
                reasoning="Should be rejected because Signature is never AI-fillable.",
            ),
        ],
        unmatchedInstructions=[],
    )
    router = FakeModelRouter(payload=canned)

    parsed = await parse_spoken_field_overrides(
        command_text=command,
        checklist=checklist,
        source_id="vn_override_01",
        created_at="2026-11-28T16:00:00Z",
        router=router,
    )

    assert parsed.trace.stage == "transcript_extraction"
    assert parsed.trace.summary["mode"] == "voice_field_override"
    assert parsed.trace.summary["overrideCount"] == 3
    assert parsed.trace.summary["unmatchedCount"] == 1
    assert parsed.unmatchedInstructions == ["sign the consultant signature"]

    by_id = {ov.itemId: ov for ov in parsed.overrides}
    assert by_id["4de79312-09c1-4786-af04-56ff91d32a12"].itemType == "Freetext"
    assert by_id["4de79312-09c1-4786-af04-56ff91d32a12"].value == "71 x 198 cm"

    assert by_id["9e18fc3f-02f8-4064-bc94-9179ee9393de"].itemType == "Radio"
    assert by_id["9e18fc3f-02f8-4064-bc94-9179ee9393de"].value == "b174a574-ffc1-40ec-9b8d-82e9fa590dd1"
    assert by_id["9e18fc3f-02f8-4064-bc94-9179ee9393de"].displayValue == "Yes"

    assert by_id["b4da743f-5a00-4b3f-b8d5-2a2760ad8a3a"].itemType == "Checkbox"
    assert by_id["b4da743f-5a00-4b3f-b8d5-2a2760ad8a3a"].value == ["9bf40ee2-5231-49c2-af35-8b44eccbd5eb"]
    assert by_id["b4da743f-5a00-4b3f-b8d5-2a2760ad8a3a"].evidence.sourceId == "vn_override_01"


@pytest.mark.asyncio
async def test_empty_inputs_emit_deterministic_stage_trace_without_calling_llm() -> None:
    """Verify empty transcript/notes and blank voice commands skip LLM calls cleanly."""
    checklist = _load_example_checklist()
    router = FakeModelRouter(payload=_RawTranscriptExtractionResponse())

    empty_res, empty_trace = await extract_transcript_claims(
        transcript=None,
        supplemental_notes=[],
        router=router,
    )
    assert empty_res.activeClaims == []
    assert empty_res.supersededClaims == []
    assert empty_trace.stage == "transcript_extraction"
    assert empty_trace.provider == "deterministic"
    assert router.calls == []

    voice_res = await parse_spoken_field_overrides(
        command_text="   ",
        checklist=checklist,
        router=router,
    )
    assert voice_res.overrides == []
    assert voice_res.trace.stage == "transcript_extraction"
    assert voice_res.trace.provider == "deterministic"
    assert router.calls == []


@pytest.mark.asyncio
async def test_stage_b_use_fast_model_env_routes_to_fast_tier(monkeypatch: pytest.MonkeyPatch) -> None:
    """STAGE_B_USE_FAST_MODEL=true passes use_fast_model=True to ModelRouter."""
    monkeypatch.setenv("STAGE_B_USE_FAST_MODEL", "true")
    transcript = _load_transcript("transcript-1.json")

    class _FastAwareRouter(ModelRouter):
        def __init__(self) -> None:
            self.calls: list[dict[str, Any]] = []

        async def generate_structured_reasoning(
            self,
            stage: StageName,
            prompt: str,
            response_model: type[T],
            system_instruction: Optional[str] = None,
            use_fast_model: bool = False,
        ) -> tuple[T, StageTrace]:
            self.calls.append({"stage": stage, "use_fast_model": use_fast_model})
            validated = response_model.model_validate({"claims": [], "summaryNotes": []})
            trace = StageTrace(
                stage=stage,
                provider="gemini",
                model="gemini-4-hydrogen" if use_fast_model else "gemini-4-carbon",
                durationMs=15,
                fallbackUsed=False,
                summary={"tier": "fast_reasoning" if use_fast_model else "deep_reasoning"},
            )
            return validated, trace

    router = _FastAwareRouter()
    _, trace = await extract_transcript_claims(transcript=transcript, router=router)
    assert len(router.calls) == 1
    assert router.calls[0]["use_fast_model"] is True
    assert trace.model == "gemini-4-hydrogen"
    assert trace.summary["tier"] == "fast_reasoning"
