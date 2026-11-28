"""Pydantic v2 contracts for synthetic site-visit benchmarks and ClickHouse telemetry."""

from __future__ import annotations

from typing import Any, Optional, Union

from pydantic import BaseModel, ConfigDict, Field

from src.models.visit_models import DomainPillar, ItemStatus, MeetingTranscript


class EvalContractModel(BaseModel):
    """Base contract model enforcing strict schema validation for evals and telemetry."""

    model_config = ConfigDict(extra="forbid")


class ExpectedItemExpectation(EvalContractModel):
    """Ground-truth status and value expected for a single checklist item."""

    itemId: str
    expectedStatus: ItemStatus
    expectedValue: Union[str, list[str], dict[str, list[str]], None] = None


class ExpectedFlagExpectation(EvalContractModel):
    """Ground-truth hazard, conflict, missing, or regulatory flag expectation."""

    category: str
    domainPillar: Optional[DomainPillar] = None
    keyword: str


class BenchmarkCase(EvalContractModel):
    """Synthetic site-visit evaluation case pairing images, transcript, and ground truth."""

    caseId: str
    name: str
    scenarioTag: str
    description: str
    imageFileNames: list[str]
    transcript: MeetingTranscript
    expectedItems: list[ExpectedItemExpectation]
    expectedFlags: list[ExpectedFlagExpectation]


class ItemComparisonResult(EvalContractModel):
    """Per-item diff comparing expected ground truth against pipeline prediction."""

    itemId: str
    expectedStatus: ItemStatus
    predictedStatus: ItemStatus
    expectedValue: Any = None
    predictedValue: Any = None
    passed: bool


class BenchmarkCaseScore(EvalContractModel):
    """Quantitative accuracy, recall, and hallucination metrics for one benchmark case."""

    caseId: str
    name: str
    fieldAccuracy: float
    slotAccuracy: float
    conflictRecall: float
    hazardRecall: float
    zeroHallucinationRate: float
    durationMs: int
    itemComparisons: list[ItemComparisonResult] = Field(default_factory=list)


class BenchmarkScorecard(EvalContractModel):
    """Aggregated scorecard across an entire synthetic benchmark run."""

    runId: str
    createdAt: str
    overallFieldAccuracy: float
    overallSlotAccuracy: float
    overallConflictRecall: float
    overallHazardRecall: float
    overallZeroHallucinationRate: float
    cases: list[BenchmarkCaseScore] = Field(default_factory=list)


class TelemetryRecord(EvalContractModel):
    """Single pipeline execution telemetry row mirrored to ClickHouse and local JSONL."""

    runId: str
    visitId: str
    createdAt: str
    totalDurationMs: int
    photoCount: int
    filledCount: int
    missingCount: int
    conflictCount: int
    flagCount: int
    averageConfidence: float
    primaryProvider: str
    fallbackUsed: bool


class TelemetrySummaryResponse(EvalContractModel):
    """Aggregated telemetry and latest benchmark scorecard returned to the dashboard."""

    clickhouseEnabled: bool
    clickhouseConnected: bool
    totalRuns: int
    averageDurationMs: float
    averageConfidence: float
    providerBreakdown: dict[str, int]
    flagCategoryBreakdown: dict[str, int]
    recentRuns: list[TelemetryRecord] = Field(default_factory=list)
    latestScorecard: Optional[BenchmarkScorecard] = None
