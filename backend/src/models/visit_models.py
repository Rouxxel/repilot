"""Shared Pydantic v2 API and pipeline contracts for site visits, evidence, flags, and traces."""

from __future__ import annotations

from typing import Annotated, Any, Literal, Optional, Union

from pydantic import BaseModel, ConfigDict, Field

from src.models.checklist_models import Checklist

DomainPillar = Literal[
    "customer_profile_consumption",
    "roof_and_scaffolding",
    "electrical_and_meter_cabinet",
    "equipment_and_cable_routing",
    "existing_heating_and_dhw",
    "outdoor_hp_noise_condensate",
]

ItemStatus = Literal["filled", "missing", "conflict", "needs_human", "hidden"]

FillableItemType = Literal["Radio", "Checkbox", "Freetext", "Image", "Signature"]

ItemValue = Union[str, list[str], dict[str, list[str]], None]

AnalysisStatus = Literal["idle", "running", "completed", "failed"]

StageName = Literal[
    "checklist_index",
    "vision_quality",
    "transcript_extraction",
    "cross_modal_synthesis",
    "regulatory_grounding",
]

StageProvider = Literal["gemini", "nebius", "deterministic", "tavily", "gradium"]


class VisitContractModel(BaseModel):
    """Base model enforcing strict camelCase API contract validation."""

    model_config = ConfigDict(extra="forbid")


class PhotoEvidenceRef(VisitContractModel):
    """Evidence pointer grounding an item or flag in a specific uploaded photo."""

    type: Literal["photo"] = "photo"
    photoId: str
    fileName: str
    url: str
    visualSummary: str


class TranscriptEvidenceRef(VisitContractModel):
    """Evidence pointer grounding an item or flag in a timestamped transcript segment."""

    type: Literal["transcript"] = "transcript"
    segmentIndex: int
    timeSeconds: float
    speaker: str
    quote: str


class NoteOrEmailEvidenceRef(VisitContractModel):
    """Evidence pointer grounding an item or flag in a voice note or homeowner reply."""

    type: Literal["voice_note", "email"]
    sourceId: str
    quote: str
    createdAt: str


EvidenceRef = Annotated[
    Union[PhotoEvidenceRef, TranscriptEvidenceRef, NoteOrEmailEvidenceRef],
    Field(discriminator="type"),
]


class QualityReport(VisitContractModel):
    """Per-photo visual quality inspection result."""

    noReflections: bool
    correctBrightness: bool
    noFingersOrObstructions: bool
    issues: list[str] = Field(default_factory=list)


class AssignedSlot(VisitContractModel):
    """Confidence-ranked assignment of a photo to an ImageItem part slot."""

    itemId: str
    partId: str
    confidence: float


class PhotoAsset(VisitContractModel):
    """Uploaded or preset site-visit photo and its Stage A visual findings."""

    photoId: str
    fileName: str
    url: str
    storagePath: Optional[str] = None
    caption: str = ""
    domainPillar: Optional[DomainPillar] = None
    detectedCategory: str = "unclassified"
    extractedFacts: dict[str, Union[str, int, float, bool, None]] = Field(default_factory=dict)
    quality: QualityReport
    assignedSlots: list[AssignedSlot] = Field(default_factory=list)


class TranscriptSegment(VisitContractModel):
    """Single diarized utterance within a site-visit conversation transcript."""

    timeSeconds: float
    speaker: str
    text: str


class MeetingTranscript(VisitContractModel):
    """Chronological conversation transcript captured during a site visit."""

    meetingName: str = "Site Visit"
    segments: list[TranscriptSegment] = Field(default_factory=list)


class SupplementalNote(VisitContractModel):
    """Post-visit or mid-visit voice note or homeowner follow-up message."""

    sourceId: str
    kind: Literal["voice_note", "email"]
    text: str
    createdAt: str


class ConflictOption(VisitContractModel):
    """Candidate resolution choice when photo evidence contradicts spoken claims."""

    label: str
    value: Any
    source: Literal["photo", "transcript"]
    summary: str


class RegulatoryCitation(VisitContractModel):
    """External or curated German regulatory reference attached to a flag."""

    title: str
    summary: str
    url: Optional[str] = None


class ItemResult(VisitContractModel):
    """Evaluated state, value, confidence, and grounding evidence for a checklist item."""

    itemId: str
    itemType: FillableItemType
    status: ItemStatus
    confidence: Optional[float] = None
    value: ItemValue = None
    displayValue: str = ""
    conflictOptions: list[ConflictOption] = Field(default_factory=list)
    evidence: list[EvidenceRef] = Field(default_factory=list)
    note: Optional[str] = None
    userOverridden: bool = False


class FlagItem(VisitContractModel):
    """Prioritized hazard, conflict, missing-info, quality, or regulatory warning."""

    flagId: str
    level: Literal["high", "medium", "low"]
    category: Literal["hazard", "conflict", "missing", "quality", "regulatory"]
    domainPillar: Optional[DomainPillar] = None
    title: str
    description: str
    relatedItemIds: list[str] = Field(default_factory=list)
    evidence: list[EvidenceRef] = Field(default_factory=list)
    regulatoryCitation: Optional[RegulatoryCitation] = None
    resolved: bool = False


class StageTrace(VisitContractModel):
    """Observability metadata for one stage of the multimodal analysis pipeline."""

    stage: StageName
    provider: StageProvider
    model: str
    durationMs: int
    fallbackUsed: bool = False
    summary: dict[str, Any] = Field(default_factory=dict)


class VisitPresetSummary(VisitContractModel):
    """Summary descriptor for a built-in 1-click demo or benchmark site visit."""

    presetId: str
    name: str
    description: str
    scenarioTag: str
    photoCount: int
    hasTranscript: bool


class CreateVisitRequest(VisitContractModel):
    """Payload to initialize a blank, custom-checklist, or preset site visit."""

    name: Optional[str] = None
    presetId: Optional[str] = None
    checklist: Optional[Checklist] = None


class PatchItemRequest(VisitContractModel):
    """Payload to manually edit a checklist item or resolve a conflict."""

    value: ItemValue = None
    status: Optional[ItemStatus] = None
    note: Optional[str] = None
    resolveRelatedFlags: bool = True


class IngestMessageRequest(VisitContractModel):
    """Payload to ingest a homeowner email or text reply into an active visit."""

    sender: str = "Homeowner"
    messageText: str


class FollowupDraftResponse(VisitContractModel):
    """Generated plain-language outreach message requesting missing visit details."""

    subject: str
    messageBody: str
    missingItemIds: list[str] = Field(default_factory=list)
    missingPhotoSlots: list[str] = Field(default_factory=list)


class HealthStatusResponse(VisitContractModel):
    """Health check and partner SDK configuration readiness payload."""

    status: str
    service: str
    version: str
    integrations: dict[str, bool]


class VisitSession(VisitContractModel):
    """Complete persisted and API-serialized state of a Reonic site visit."""

    visitId: str
    name: str
    createdAt: str
    updatedAt: str
    presetId: Optional[str] = None
    checklist: Checklist
    photos: list[PhotoAsset] = Field(default_factory=list)
    transcript: Optional[MeetingTranscript] = None
    supplementalNotes: list[SupplementalNote] = Field(default_factory=list)
    items: dict[str, ItemResult] = Field(default_factory=dict)
    flags: list[FlagItem] = Field(default_factory=list)
    pipelineTrace: list[StageTrace] = Field(default_factory=list)
    analysisStatus: AnalysisStatus = "idle"
    currentStage: Optional[str] = None


class VoiceNoteResponse(VisitContractModel):
    """Result of processing a spoken or text voice-copilot check-in."""

    transcriptText: str
    appliedUpdates: list[str] = Field(default_factory=list)
    briefingText: str
    audioBase64: Optional[str] = None
    audioMimeType: Optional[str] = None
    provider: str = "deterministic"
    visit: VisitSession


class TranscribeAudioResponse(VisitContractModel):
    """Result of standalone speech-to-text audio transcription."""

    transcriptText: str
    provider: Literal["gradium", "fallback"]
