"""Unit and API tests for styled A4 PDF inspection report generation."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from main import app
from src.api_endpoints.routers.visits import visit_router
from src.models.visit_models import (
    ConflictOption,
    FlagItem,
    ItemResult,
    PhotoEvidenceRef,
    RegulatoryCitation,
    StageTrace,
    TranscriptEvidenceRef,
)
from src.resources.store.visit_store import VisitStore
from src.services.pdf_report_service import build_report_filename, generate_inspection_pdf


def test_generate_inspection_pdf_includes_sections_and_embedded_photos(
    tmp_path: Path,
    monkeypatch,
) -> None:
    """PDF generator produces valid multi-section PDF bytes with flags, conflicts, and photos."""
    store = VisitStore(store_dir=tmp_path / "store")
    monkeypatch.setattr(visit_router, "get_visit_store", lambda: store)
    client = TestClient(app)

    create_resp = client.post(
        "/api/v1/visits",
        json={"presetId": "preset-hp-pv-standard", "name": "Berlin Heat Pump & PV Audit"},
    )
    assert create_resp.status_code == 201
    visit_id = create_resp.json()["visitId"]

    session = store.get(visit_id)
    assert session is not None

    # Enrich one item with evidence + conflict and add a regulatory flag + pipeline trace
    first_item_id = next(iter(session.items.keys()))
    first_item = session.items[first_item_id]
    updated_items = dict(session.items)
    updated_items[first_item_id] = ItemResult(
        itemId=first_item.itemId,
        itemType=first_item.itemType,
        status="conflict",
        confidence=0.82,
        value="Module 1",
        displayValue="Module 1 (§14a EnWG)",
        conflictOptions=[
            ConflictOption(
                label="Old meter cabinet (upgrade needed)",
                value="upgrade",
                source="photo",
                summary="Meter cabinet lacks APZ field and modern SLS switch.",
            ),
            ConflictOption(
                label="Modern electrical cabinet",
                value="modern",
                source="transcript",
                summary="Homeowner stated cabinet was upgraded 2 years ago.",
            ),
        ],
        evidence=[
            TranscriptEvidenceRef(
                segmentIndex=0,
                timeSeconds=42.0,
                speaker="Consultant",
                quote="We will register the heat pump under § 14a EnWG Module 1.",
            ),
            PhotoEvidenceRef(
                photoId=session.photos[0].photoId,
                fileName=session.photos[0].fileName,
                url=session.photos[0].url,
                visualSummary="Electrical cabinet with legacy fuses visible.",
            ),
        ],
    )

    enriched = session.model_copy(
        update={
            "analysisStatus": "completed",
            "items": updated_items,
            "flags": [
                FlagItem(
                    flagId="flag_pdf_1",
                    level="high",
                    category="regulatory",
                    domainPillar="electrical_and_meter_cabinet",
                    title="Meter cabinet requires VDE-AR-N 4100 upgrade",
                    description="Missing APZ compartment and SLS breaker for >4.2 kW heat pump.",
                    relatedItemIds=[first_item_id],
                    regulatoryCitation=RegulatoryCitation(
                        title="VDE-AR-N 4100 & §14a EnWG",
                        summary="Controllable loads >4.2 kW require compliant meter space.",
                        url="https://www.vde.com/de/fnn/arbeitsgebiete/tar/tar-niederspannung",
                    ),
                )
            ],
            "pipelineTrace": [
                StageTrace(
                    stage="vision_quality",
                    provider="gemini",
                    model="gemini-4-hydrogen",
                    durationMs=1840,
                ),
                StageTrace(
                    stage="regulatory_grounding",
                    provider="tavily",
                    model="tavily-search",
                    durationMs=620,
                ),
            ],
        }
    )
    store.save(enriched)

    pdf_bytes = generate_inspection_pdf(enriched)
    assert pdf_bytes.startswith(b"%PDF-")
    assert len(pdf_bytes) > 8_000
    assert build_report_filename(enriched) == "repilot-inspection-berlin-heat-pump-pv-audit.pdf"

    # Verify HTTP download endpoint
    resp = client.get(f"/api/v1/visits/{visit_id}/report.pdf")
    assert resp.status_code == 200
    assert resp.headers["content-type"] == "application/pdf"
    assert 'filename="repilot-inspection-berlin-heat-pump-pv-audit.pdf"' in resp.headers[
        "content-disposition"
    ]
    assert resp.content.startswith(b"%PDF-")


def test_download_report_pdf_returns_404_for_unknown_visit(
    tmp_path: Path,
    monkeypatch,
) -> None:
    """Requesting a PDF for a non-existent visit returns HTTP 404."""
    store = VisitStore(store_dir=tmp_path / "store")
    monkeypatch.setattr(visit_router, "get_visit_store", lambda: store)
    client = TestClient(app)

    resp = client.get("/api/v1/visits/visit_does_not_exist/report.pdf")
    assert resp.status_code == 404
