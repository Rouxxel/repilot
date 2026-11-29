"""Executive A4 PDF Inspection Report generator for Reonic site visits."""

from __future__ import annotations

import io
import re
from datetime import datetime
from pathlib import Path
from typing import Any, Optional
from xml.sax.saxutils import escape

from PIL import Image as PILImage
from PIL import ImageOps
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as pdf_canvas
from reportlab.platypus import (
    Image as RLImage,
)
from reportlab.platypus import (
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from src.models.visit_models import (
    EvidenceRef,
    FlagItem,
    ItemResult,
    PhotoAsset,
    VisitSession,
)

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent
LOGO_PATH = (REPO_ROOT / "frontend" / "public" / "repilot-logo.png").resolve()
ALLOWED_PHOTO_ROOTS: tuple[Path, ...] = (
    (REPO_ROOT / "documentation" / "challenge" / "images").resolve(),
    (BACKEND_DIR / "data" / "uploads").resolve(),
)

# Brand palette
NAVY = colors.HexColor("#0B2545")
TEAL = colors.HexColor("#0D9488")
TEAL_DARK = colors.HexColor("#0F766E")
TEAL_SOFT = colors.HexColor("#F0FDFA")
SLATE_900 = colors.HexColor("#0F172A")
SLATE_700 = colors.HexColor("#334155")
SLATE_600 = colors.HexColor("#475569")
SLATE_400 = colors.HexColor("#94A3B8")
SLATE_200 = colors.HexColor("#E2E8F0")
SLATE_100 = colors.HexColor("#F1F5F9")
SLATE_50 = colors.HexColor("#F8FAFC")

EMERALD_TEXT = colors.HexColor("#047857")
EMERALD_BG = colors.HexColor("#ECFDF5")
AMBER_TEXT = colors.HexColor("#B45309")
AMBER_BG = colors.HexColor("#FFFBEB")
RED_TEXT = colors.HexColor("#B91C1C")
RED_BG = colors.HexColor("#FEF2F2")
SKY_TEXT = colors.HexColor("#0369A1")
SKY_BG = colors.HexColor("#F0F9FF")

_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

_STAGE_LABELS: dict[str, str] = {
    "checklist_index": "Checklist Index",
    "vision_quality": "Vision & Photo Quality",
    "transcript_extraction": "Transcript Extraction",
    "cross_modal_synthesis": "Cross-Modal Synthesis",
    "regulatory_grounding": "Regulatory Grounding",
}


class _NumberedCanvas(pdf_canvas.Canvas):
    """Canvas subclass that renders running header and 'Page X of Y' footer."""

    def __init__(self, *args: Any, report_title: str = "", generated_at: str = "", **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._saved_page_states: list[dict[str, Any]] = []
        self._report_title = report_title
        self._generated_at = generated_at

    def showPage(self) -> None:  # noqa: N802
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self) -> None:
        total_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self._draw_chrome(total_pages)
            super().showPage()
        super().save()

    def _draw_chrome(self, total_pages: int) -> None:
        page_num = self._pageNumber
        width, height = A4
        margin_x = 16 * mm

        self.saveState()

        # Running header on pages 2+
        if page_num > 1:
            self.setFillColor(TEAL)
            self.rect(0, height - 3 * mm, width, 3 * mm, stroke=0, fill=1)

            self.setFont("Helvetica-Bold", 8)
            self.setFillColor(NAVY)
            self.drawString(margin_x, height - 11 * mm, "REPILOT  ·  SITE VISIT INSPECTION REPORT")

            self.setFont("Helvetica", 8)
            self.setFillColor(SLATE_600)
            truncated_title = (
                self._report_title[:65] + "…"
                if len(self._report_title) > 66
                else self._report_title
            )
            self.drawRightString(width - margin_x, height - 11 * mm, truncated_title)

            self.setStrokeColor(SLATE_200)
            self.setLineWidth(0.6)
            self.line(margin_x, height - 13.5 * mm, width - margin_x, height - 13.5 * mm)

        # Running footer on every page
        self.setStrokeColor(SLATE_200)
        self.setLineWidth(0.6)
        self.line(margin_x, 14 * mm, width - margin_x, 14 * mm)

        self.setFont("Helvetica", 7.5)
        self.setFillColor(SLATE_600)
        self.drawString(
            margin_x,
            9.5 * mm,
            f"Repilot AI Site Visit Copilot  ·  Zero-Hallucination Evidence Report  ·  {self._generated_at}",
        )
        self.setFont("Helvetica-Bold", 7.5)
        self.setFillColor(NAVY)
        self.drawRightString(width - margin_x, 9.5 * mm, f"Page {page_num} of {total_pages}")

        self.restoreState()


def _safe_text(value: Any) -> str:
    """Escape arbitrary text for safe use inside ReportLab Paragraph markup."""
    if value is None:
        return ""
    return escape(str(value)).replace("\n", "<br/>")


def _human_label(raw: Optional[str]) -> str:
    """Convert snake_case or slug strings into clean title-case labels."""
    if not raw:
        return "General"
    cleaned = raw.replace("_", " ").replace("-", " ").strip()
    return " ".join(part.capitalize() for part in cleaned.split()) if cleaned else "General"


def _format_iso_timestamp(raw: Optional[str]) -> str:
    """Format an ISO-8601 timestamp into a readable UTC string."""
    if not raw:
        return "—"
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        return dt.strftime("%d %b %Y, %H:%M UTC")
    except ValueError:
        return raw


def _format_duration(ms: int) -> str:
    """Format milliseconds into adaptive ms / seconds / minutes."""
    if ms < 1000:
        return f"{ms} ms"
    seconds = ms / 1000.0
    if seconds < 60:
        return f"{seconds:.1f} s"
    minutes = int(seconds // 60)
    rem = int(round(seconds % 60))
    return f"{minutes}m {rem}s"


def _parse_hex_color(raw: Optional[str], fallback: colors.Color = NAVY) -> colors.Color:
    """Safely parse a 6-digit hex color or return fallback."""
    if raw and _HEX_COLOR_RE.match(raw.strip()):
        return colors.HexColor(raw.strip())
    return fallback


def _slugify_filename(name: str) -> str:
    """Build a filesystem-safe ASCII filename stem for Content-Disposition."""
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", name.strip().lower()).strip("-")
    return slug[:60] or "site-visit"


def build_report_filename(session: VisitSession) -> str:
    """Return a clean download filename for a VisitSession PDF report."""
    return f"repilot-inspection-{_slugify_filename(session.name)}.pdf"


def _load_safe_image_flowable(
    raw_path: Optional[str],
    max_width: float,
    max_height: float,
    *,
    allow_logo: bool = False,
) -> Optional[RLImage]:
    """Load, EXIF-orient, resize, and wrap a verified image file into a ReportLab Image."""
    if not raw_path:
        return None
    try:
        candidate = Path(raw_path).resolve()
    except (OSError, ValueError):
        return None

    is_allowed = (allow_logo and candidate == LOGO_PATH) or any(
        candidate.is_relative_to(root) for root in ALLOWED_PHOTO_ROOTS
    )
    if not is_allowed or not candidate.is_file():
        return None

    try:
        with PILImage.open(candidate) as img:
            oriented = ImageOps.exif_transpose(img)
            if oriented is None:
                oriented = img
            if oriented.mode not in ("RGB", "RGBA"):
                oriented = oriented.convert("RGB")

            # Downsample large photos so the PDF stays fast and compact
            max_px = 960
            oriented.thumbnail((max_px, max_px), PILImage.Resampling.LANCZOS)

            buf = io.BytesIO()
            if oriented.mode == "RGBA":
                oriented.save(buf, format="PNG", optimize=True)
            else:
                oriented.save(buf, format="JPEG", quality=84, optimize=True)
            buf.seek(0)

            px_w, px_h = oriented.size
            if px_w <= 0 or px_h <= 0:
                return None

            scale = min(max_width / px_w, max_height / px_h)
            draw_w = px_w * scale
            draw_h = px_h * scale
            return RLImage(buf, width=draw_w, height=draw_h)
    except Exception:
        return None


def _build_styles() -> dict[str, ParagraphStyle]:
    """Construct cohesive typography styles for the inspection PDF."""
    base = getSampleStyleSheet()
    return {
        "hero_kicker": ParagraphStyle(
            "HeroKicker",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=8,
            leading=10,
            textColor=colors.HexColor("#5EEAD4"),
        ),
        "hero_title": ParagraphStyle(
            "HeroTitle",
            parent=base["Title"],
            fontName="Helvetica-Bold",
            fontSize=16.5,
            leading=20,
            textColor=colors.white,
            alignment=TA_LEFT,
            spaceAfter=3,
        ),
        "hero_meta": ParagraphStyle(
            "HeroMeta",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=8.5,
            leading=12,
            textColor=colors.HexColor("#CBD5E1"),
        ),
        "section_heading": ParagraphStyle(
            "SectionHeading",
            parent=base["Heading2"],
            fontName="Helvetica-Bold",
            fontSize=12,
            leading=15,
            textColor=NAVY,
            spaceBefore=10,
            spaceAfter=5,
        ),
        "block_heading": ParagraphStyle(
            "BlockHeading",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=10,
            leading=13,
            textColor=colors.white,
        ),
        "segment_heading": ParagraphStyle(
            "SegmentHeading",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=9,
            leading=12,
            textColor=NAVY,
        ),
        "body": ParagraphStyle(
            "Body",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=8.5,
            leading=11.5,
            textColor=SLATE_900,
        ),
        "body_muted": ParagraphStyle(
            "BodyMuted",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=7.8,
            leading=10.5,
            textColor=SLATE_600,
        ),
        "cell_title": ParagraphStyle(
            "CellTitle",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=8.2,
            leading=10.8,
            textColor=SLATE_900,
        ),
        "cell_value": ParagraphStyle(
            "CellValue",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=8.2,
            leading=10.8,
            textColor=SLATE_900,
        ),
        "cell_small": ParagraphStyle(
            "CellSmall",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=7.3,
            leading=9.8,
            textColor=SLATE_600,
        ),
        "table_header": ParagraphStyle(
            "TableHeader",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=7.8,
            leading=10,
            textColor=SLATE_700,
        ),
        "kpi_value": ParagraphStyle(
            "KpiValue",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=14,
            leading=17,
            textColor=NAVY,
            alignment=TA_CENTER,
        ),
        "kpi_label": ParagraphStyle(
            "KpiLabel",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=7,
            leading=9,
            textColor=SLATE_600,
            alignment=TA_CENTER,
        ),
        "badge_center": ParagraphStyle(
            "BadgeCenter",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=7.5,
            leading=9.5,
            alignment=TA_CENTER,
        ),
        "right_small": ParagraphStyle(
            "RightSmall",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=7.8,
            leading=10,
            textColor=SLATE_600,
            alignment=TA_RIGHT,
        ),
    }


def _build_item_maps(
    session: VisitSession,
) -> tuple[dict[str, str], dict[str, str], dict[str, bool], dict[str, dict[str, str]]]:
    """Build lookup maps for item titles, image part titles, required flags, and option text."""
    item_titles: dict[str, str] = {}
    part_titles: dict[str, str] = {}
    required_map: dict[str, bool] = {}
    option_labels: dict[str, dict[str, str]] = {}

    for block in session.checklist.blocks:
        for segment in block.segments:
            for item in segment.items:
                title = getattr(item, "title", None) or getattr(item, "text", None) or item.id
                item_titles[item.id] = str(title)

                if hasattr(item, "required"):
                    required_map[item.id] = bool(getattr(item, "required", False))
                elif item.type in ("Checkbox", "Image"):
                    parts = getattr(item, "parts", [])
                    required_map[item.id] = any(bool(getattr(p, "required", False)) for p in parts)
                else:
                    required_map[item.id] = False

                if item.type in ("Radio", "Checkbox"):
                    option_labels[item.id] = {
                        part.id: part.text for part in getattr(item, "parts", [])
                    }
                elif item.type == "Image":
                    for part in getattr(item, "parts", []):
                        part_titles[part.id] = part.title

    return item_titles, part_titles, required_map, option_labels


def _format_item_value(
    item_result: Optional[ItemResult],
    option_map: dict[str, str],
    photo_names: dict[str, str],
    part_titles: dict[str, str],
) -> str:
    """Produce a crisp human-readable value string for a checklist item."""
    if item_result is None:
        return "Not recorded"

    if item_result.displayValue and item_result.displayValue.strip():
        return item_result.displayValue.strip()

    val = item_result.value
    if val is None or val == "" or val == [] or val == {}:
        return "Not recorded"

    if isinstance(val, str):
        return option_map.get(val, val)

    if isinstance(val, list):
        resolved = [option_map.get(str(v), str(v)) for v in val]
        return ", ".join(resolved) if resolved else "Not recorded"

    if isinstance(val, dict):
        lines: list[str] = []
        for part_id, photo_ids in val.items():
            if not photo_ids:
                continue
            slot_name = part_titles.get(part_id, "Photo Slot")
            names = [photo_names.get(pid, pid) for pid in photo_ids]
            lines.append(f"{slot_name}: {len(photo_ids)} photo(s) ({', '.join(names[:2])})")
        return "\n".join(lines) if lines else "No photos assigned"

    return str(val)


def _format_evidence_lines(evidence_list: list[EvidenceRef], user_overridden: bool) -> str:
    """Summarize grounding evidence references for the audit trail column."""
    snippets: list[str] = []
    for ref in evidence_list[:2]:
        if ref.type == "transcript":
            mins = int(ref.timeSeconds // 60)
            secs = int(ref.timeSeconds % 60)
            quote = ref.quote.strip()
            if len(quote) > 110:
                quote = quote[:109].rstrip() + "…"
            snippets.append(f"Transcript ({mins:02d}:{secs:02d}, {ref.speaker}): \"{quote}\"")
        elif ref.type == "photo":
            summary = ref.visualSummary.strip()
            if len(summary) > 110:
                summary = summary[:109].rstrip() + "…"
            snippets.append(f"Photo ({ref.fileName}): {summary}")
        else:
            label = "Voice Note" if ref.type == "voice_note" else "Homeowner Email"
            quote = ref.quote.strip()
            if len(quote) > 110:
                quote = quote[:109].rstrip() + "…"
            snippets.append(f"{label}: \"{quote}\"")

    if user_overridden:
        snippets.append("Confirmed / edited manually by consultant")

    return "\n".join(snippets) if snippets else "—"


def _status_badge_markup(result: Optional[ItemResult]) -> str:
    """Return colored inline status & confidence markup."""
    status = result.status if result else "missing"
    label_map = {
        "filled": ("FILLED", "#047857"),
        "conflict": ("CONFLICT", "#B91C1C"),
        "needs_human": ("NEEDS REVIEW", "#B45309"),
        "missing": ("MISSING", "#64748B"),
        "hidden": ("HIDDEN", "#94A3B8"),
    }
    label, hex_color = label_map.get(status, (status.upper(), "#475569"))
    conf_str = ""
    if result and result.confidence is not None:
        pct = int(round(result.confidence * 100))
        conf_str = f"<br/><font color='#64748B' size='7'>{pct}% confidence</font>"
    return f"<font color='{hex_color}'><b>{label}</b></font>{conf_str}"


def _compute_metrics(
    session: VisitSession,
    required_map: dict[str, bool],
) -> dict[str, Any]:
    """Compute KPI summary and Pre-Proposal Technical Readiness verdict."""
    visible_items = [r for r in session.items.values() if r.status != "hidden"]
    total_visible = len(visible_items)
    filled_count = sum(1 for r in visible_items if r.status == "filled")
    conflict_count = sum(1 for r in visible_items if r.status == "conflict")
    missing_required = sum(
        1
        for r in visible_items
        if r.status != "filled" and required_map.get(r.itemId, False)
    )
    open_flags = [f for f in session.flags if not f.resolved]
    high_flags = [f for f in open_flags if f.level == "high"]
    completion_pct = int(round((filled_count / total_visible) * 100)) if total_visible else 0

    if high_flags or conflict_count > 0:
        verdict = "BLOCKED"
        verdict_color = RED_TEXT
        verdict_bg = RED_BG
        verdict_note = (
            f"{len(high_flags)} high-severity flag(s) and {conflict_count} unresolved conflict(s) "
            "must be cleared before issuing a final installation proposal."
        )
    elif missing_required > 0 or open_flags:
        verdict = "REVIEW REQUIRED"
        verdict_color = AMBER_TEXT
        verdict_bg = AMBER_BG
        verdict_note = (
            f"{missing_required} required checklist item(s) remaining and {len(open_flags)} open "
            "advisory flag(s) to verify prior to proposal sign-off."
        )
    else:
        verdict = "READY FOR PROPOSAL"
        verdict_color = EMERALD_TEXT
        verdict_bg = EMERALD_BG
        verdict_note = (
            "All required site-visit checklist items are verified with grounded evidence "
            "and zero unresolved high-severity hazards or conflicts."
        )

    return {
        "total_visible": total_visible,
        "filled_count": filled_count,
        "completion_pct": completion_pct,
        "missing_required": missing_required,
        "conflict_count": conflict_count,
        "open_flags_count": len(open_flags),
        "high_flags_count": len(high_flags),
        "photo_count": len(session.photos),
        "verdict": verdict,
        "verdict_color": verdict_color,
        "verdict_bg": verdict_bg,
        "verdict_note": verdict_note,
    }


def _build_flag_section(
    flags: list[FlagItem],
    item_titles: dict[str, str],
    styles: dict[str, ParagraphStyle],
    content_width: float,
) -> list[Any]:
    """Build the Safety, Compliance & Regulatory Findings section."""
    if not flags:
        return []

    elements: list[Any] = [
        Paragraph("1. Safety, Compliance &amp; Regulatory Findings", styles["section_heading"]),
    ]

    level_order = {"high": 0, "medium": 1, "low": 2}
    ordered_flags = sorted(flags, key=lambda f: (f.resolved, level_order.get(f.level, 3)))

    for flag in ordered_flags:
        if flag.resolved:
            accent = EMERALD_TEXT
            bg = EMERALD_BG
            badge = "RESOLVED"
        elif flag.level == "high":
            accent = RED_TEXT
            bg = RED_BG
            badge = "HIGH SEVERITY"
        elif flag.level == "medium":
            accent = AMBER_TEXT
            bg = AMBER_BG
            badge = "MEDIUM"
        else:
            accent = SKY_TEXT
            bg = SKY_BG
            badge = "ADVISORY"

        cat_label = _human_label(flag.category).upper()
        pillar_label = f"  ·  {_human_label(flag.domainPillar)}" if flag.domainPillar else ""
        header_html = (
            f"<font color='{accent.hexval()}'><b>{badge}</b></font>"
            f"  <font color='#475569'><b>[{cat_label}]</b>{_safe_text(pillar_label)}</font>"
            f"<br/><b>{_safe_text(flag.title)}</b>"
        )

        body_parts = [f"{_safe_text(flag.description)}"]
        if flag.relatedItemIds:
            related_names = [item_titles.get(iid, iid) for iid in flag.relatedItemIds]
            body_parts.append(
                f"<br/><font color='#475569' size='7.5'><b>Related Checklist Item(s):</b> "
                f"{_safe_text(', '.join(related_names))}</font>"
            )

        if flag.regulatoryCitation:
            cit = flag.regulatoryCitation
            link_html = ""
            if cit.url:
                safe_url = escape(cit.url, {'"': "&quot;"})
                link_html = f"  <a href='{safe_url}' color='#0F766E'><u>Reference Link</u></a>"
            body_parts.append(
                f"<br/><font color='#0F766E' size='7.6'><b>Regulatory Grounding:</b> "
                f"{_safe_text(cit.title)} — {_safe_text(cit.summary)}</font>{link_html}"
            )

        card = Table(
            [
                [Paragraph(header_html, styles["body"])],
                [Paragraph("".join(body_parts), styles["body_muted"])],
            ],
            colWidths=[content_width],
        )
        card.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), bg),
                    ("BACKGROUND", (0, 1), (-1, 1), colors.white),
                    ("LINEBEFORE", (0, 0), (0, -1), 3.0, accent),
                    ("BOX", (0, 0), (-1, -1), 0.5, SLATE_200),
                    ("LEFTPADDING", (0, 0), (-1, -1), 9),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 9),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ]
            )
        )
        elements.append(KeepTogether([card, Spacer(1, 3 * mm)]))

    return elements


def _build_conflicts_section(
    session: VisitSession,
    item_titles: dict[str, str],
    styles: dict[str, ParagraphStyle],
    content_width: float,
) -> list[Any]:
    """Build a dedicated Cross-Modal Conflict resolution summary when conflicts exist."""
    conflict_items = [
        res for res in session.items.values() if res.status == "conflict" or res.conflictOptions
    ]
    if not conflict_items:
        return []

    elements: list[Any] = [
        Paragraph("Cross-Modal Conflicts Detected", styles["section_heading"]),
    ]

    rows: list[list[Any]] = [
        [
            Paragraph("Checklist Item", styles["table_header"]),
            Paragraph("Conflicting Evidence Sources", styles["table_header"]),
            Paragraph("Current Status", styles["table_header"]),
        ]
    ]

    for res in conflict_items:
        title = item_titles.get(res.itemId, res.itemId)
        opts_lines = [
            f"<b>{_human_label(opt.source)}:</b> {_safe_text(opt.label)} — {_safe_text(opt.summary)}"
            for opt in res.conflictOptions
        ]
        opts_html = "<br/>".join(opts_lines) if opts_lines else "Contradictory photo &amp; audio evidence"
        rows.append(
            [
                Paragraph(_safe_text(title), styles["cell_title"]),
                Paragraph(opts_html, styles["cell_small"]),
                Paragraph(_status_badge_markup(res), styles["cell_small"]),
            ]
        )

    table = Table(
        rows,
        colWidths=[content_width * 0.30, content_width * 0.50, content_width * 0.20],
        repeatRows=1,
    )
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), RED_BG),
                ("GRID", (0, 0), (-1, -1), 0.5, SLATE_200),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    elements.append(table)
    elements.append(Spacer(1, 4 * mm))
    return elements


def _build_checklist_section(
    session: VisitSession,
    part_titles: dict[str, str],
    required_map: dict[str, bool],
    option_labels: dict[str, dict[str, str]],
    photo_names: dict[str, str],
    styles: dict[str, ParagraphStyle],
    content_width: float,
    section_num: int,
) -> list[Any]:
    """Build the full structured Reonic inspection checklist tables."""
    elements: list[Any] = [
        Paragraph(
            f"{section_num}. Detailed Inspection Checklist ({_safe_text(session.checklist.name)})",
            styles["section_heading"],
        )
    ]

    fillable_types = {"Radio", "Checkbox", "Freetext", "Image", "Signature"}

    for block in session.checklist.blocks:
        visible_segments_data: list[tuple[str, list[list[Any]]]] = []

        for segment in block.segments:
            rows: list[list[Any]] = []
            for item in segment.items:
                if item.type not in fillable_types:
                    continue
                res = session.items.get(item.id)
                if res is not None and res.status == "hidden":
                    continue

                title = getattr(item, "title", None) or item.id
                req_tag = (
                    " <font color='#0D9488' size='7'><b>*Required</b></font>"
                    if required_map.get(item.id, False)
                    else ""
                )
                val_str = _format_item_value(
                    res,
                    option_labels.get(item.id, {}),
                    photo_names,
                    part_titles,
                )
                ev_str = _format_evidence_lines(
                    res.evidence if res else [],
                    bool(res.userOverridden) if res else False,
                )
                if res and res.note:
                    ev_str = f"{ev_str}\nNote: {res.note}" if ev_str != "—" else f"Note: {res.note}"

                rows.append(
                    [
                        Paragraph(f"{_safe_text(title)}{req_tag}", styles["cell_title"]),
                        Paragraph(_safe_text(val_str), styles["cell_value"]),
                        Paragraph(_status_badge_markup(res), styles["cell_small"]),
                        Paragraph(_safe_text(ev_str), styles["cell_small"]),
                    ]
                )

            if rows:
                visible_segments_data.append((segment.name, rows))

        if not visible_segments_data:
            continue

        # Block color banner matching Reonic's checklist colors
        block_bg = _parse_hex_color(block.backgroundColor, fallback=NAVY)
        banner_label = block.name
        if len(visible_segments_data) == 1:
            banner_label = f"{block.name}  ·  {visible_segments_data[0][0]}"

        block_banner = Table(
            [[Paragraph(_safe_text(banner_label), styles["block_heading"])]],
            colWidths=[content_width],
        )
        block_banner.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), block_bg),
                    ("LEFTPADDING", (0, 0), (-1, -1), 9),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 9),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ]
            )
        )
        elements.append(block_banner)

        for seg_idx, (seg_name, seg_rows) in enumerate(visible_segments_data):
            if len(visible_segments_data) > 1 or seg_idx > 0:
                seg_bar = Table(
                    [[Paragraph(_safe_text(seg_name), styles["segment_heading"])]],
                    colWidths=[content_width],
                )
                seg_bar.setStyle(
                    TableStyle(
                        [
                            ("BACKGROUND", (0, 0), (-1, -1), TEAL_SOFT),
                            ("LINEBELOW", (0, 0), (-1, -1), 0.6, TEAL),
                            ("LEFTPADDING", (0, 0), (-1, -1), 8),
                            ("TOPPADDING", (0, 0), (-1, -1), 4),
                            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                        ]
                    )
                )
                elements.append(seg_bar)

            header_row = [
                Paragraph("Checklist Item", styles["table_header"]),
                Paragraph("Recorded Value", styles["table_header"]),
                Paragraph("Status", styles["table_header"]),
                Paragraph("Grounding Evidence &amp; Notes", styles["table_header"]),
            ]
            table_data = [header_row, *seg_rows]
            tbl = Table(
                table_data,
                colWidths=[
                    content_width * 0.28,
                    content_width * 0.27,
                    content_width * 0.14,
                    content_width * 0.31,
                ],
                repeatRows=1,
            )
            tbl_style: list[tuple[Any, ...]] = [
                ("BACKGROUND", (0, 0), (-1, 0), SLATE_100),
                ("GRID", (0, 0), (-1, -1), 0.45, SLATE_200),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 5.5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5.5),
                ("TOPPADDING", (0, 0), (-1, -1), 4.5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
            ]
            for row_idx in range(1, len(table_data)):
                if row_idx % 2 == 0:
                    tbl_style.append(("BACKGROUND", (0, row_idx), (-1, row_idx), SLATE_50))
            tbl.setStyle(TableStyle(tbl_style))
            elements.append(tbl)

        elements.append(Spacer(1, 4.5 * mm))

    return elements


def _build_photo_gallery_section(
    photos: list[PhotoAsset],
    part_titles: dict[str, str],
    styles: dict[str, ParagraphStyle],
    content_width: float,
    section_num: int,
) -> list[Any]:
    """Build a 2-column embedded site photo gallery with visual quality audit."""
    if not photos:
        return []

    elements: list[Any] = [
        Paragraph(
            f"{section_num}. Site Photo Evidence &amp; Visual Quality Audit ({len(photos)} photos)",
            styles["section_heading"],
        )
    ]

    col_gap = 4 * mm
    col_width = (content_width - col_gap) / 2.0
    img_max_w = col_width - 8 * mm
    img_max_h = 48 * mm

    cards: list[Table] = []
    for idx, photo in enumerate(photos, start=1):
        img_flow = _load_safe_image_flowable(photo.storagePath, img_max_w, img_max_h)
        if img_flow is None:
            img_cell: Any = Paragraph(
                f"<i>Photo preview unavailable ({_safe_text(photo.fileName)})</i>",
                styles["body_muted"],
            )
        else:
            img_cell = img_flow

        caption = photo.caption.strip() if photo.caption else photo.fileName
        category = _human_label(photo.detectedCategory)
        pillar = _human_label(photo.domainPillar) if photo.domainPillar else ""
        meta_line = f"<b>Photo {idx}</b>  ·  {_safe_text(category)}"
        if pillar:
            meta_line += f" ({_safe_text(pillar)})"

        q = photo.quality
        q_ok = q.noReflections and q.correctBrightness and q.noFingersOrObstructions and not q.issues
        if q_ok:
            quality_html = "<font color='#047857'><b>Quality: Passed</b> (Clear, well-lit, unobstructed)</font>"
        else:
            issue_bits: list[str] = []
            if not q.noReflections:
                issue_bits.append("Glare / reflection")
            if not q.correctBrightness:
                issue_bits.append("Low / uneven brightness")
            if not q.noFingersOrObstructions:
                issue_bits.append("Obstruction / fingers in frame")
            for extra in q.issues:
                if extra.strip():
                    issue_bits.append(extra.strip())
            quality_html = (
                f"<font color='#B45309'><b>Quality Warning:</b> "
                f"{_safe_text('; '.join(issue_bits))}</font>"
            )

        slot_names = [
            part_titles.get(slot.partId, slot.partId) for slot in photo.assignedSlots[:2]
        ]
        slot_html = (
            f"<br/><font color='#0F766E'><b>Assigned Slot:</b> {_safe_text(', '.join(slot_names))}</font>"
            if slot_names
            else ""
        )

        card = Table(
            [
                [img_cell],
                [Paragraph(meta_line, styles["cell_title"])],
                [Paragraph(_safe_text(caption), styles["cell_small"])],
                [Paragraph(f"{quality_html}{slot_html}", styles["cell_small"])],
            ],
            colWidths=[col_width],
        )
        card.setStyle(
            TableStyle(
                [
                    ("BOX", (0, 0), (-1, -1), 0.5, SLATE_200),
                    ("BACKGROUND", (0, 0), (-1, 0), SLATE_100),
                    ("BACKGROUND", (0, 1), (-1, -1), colors.white),
                    ("ALIGN", (0, 0), (-1, 0), "CENTER"),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 6),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ]
            )
        )
        cards.append(card)

    for i in range(0, len(cards), 2):
        left_card = cards[i]
        right_card: Any = cards[i + 1] if i + 1 < len(cards) else Spacer(col_width, 1)
        row_tbl = Table([[left_card, "", right_card]], colWidths=[col_width, col_gap, col_width])
        row_tbl.setStyle(
            TableStyle(
                [
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 0),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                    ("TOPPADDING", (0, 0), (-1, -1), 0),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
                ]
            )
        )
        elements.append(KeepTogether([row_tbl, Spacer(1, 3.5 * mm)]))

    return elements


def _build_trace_section(
    session: VisitSession,
    styles: dict[str, ParagraphStyle],
    content_width: float,
    section_num: int,
) -> list[Any]:
    """Build a compact AI Pipeline & Verification Audit Trail table."""
    if not session.pipelineTrace:
        return []

    elements: list[Any] = [
        Paragraph(f"{section_num}. AI Pipeline Verification Trail", styles["section_heading"]),
    ]
    rows: list[list[Any]] = [
        [
            Paragraph("Pipeline Stage", styles["table_header"]),
            Paragraph("Provider", styles["table_header"]),
            Paragraph("Model", styles["table_header"]),
            Paragraph("Duration", styles["table_header"]),
        ]
    ]
    total_ms = 0
    for trace in session.pipelineTrace:
        total_ms += trace.durationMs
        stage_name = _STAGE_LABELS.get(trace.stage, _human_label(trace.stage))
        provider = _human_label(trace.provider)
        if trace.fallbackUsed:
            provider += " (Fallback)"
        rows.append(
            [
                Paragraph(_safe_text(stage_name), styles["cell_title"]),
                Paragraph(_safe_text(provider), styles["cell_small"]),
                Paragraph(_safe_text(trace.model), styles["cell_small"]),
                Paragraph(_safe_text(_format_duration(trace.durationMs)), styles["right_small"]),
            ]
        )

    rows.append(
        [
            Paragraph("<b>Total Pipeline Execution</b>", styles["cell_title"]),
            Paragraph("", styles["cell_small"]),
            Paragraph("", styles["cell_small"]),
            Paragraph(f"<b>{_safe_text(_format_duration(total_ms))}</b>", styles["right_small"]),
        ]
    )

    tbl = Table(
        rows,
        colWidths=[
            content_width * 0.30,
            content_width * 0.22,
            content_width * 0.33,
            content_width * 0.15,
        ],
        repeatRows=1,
    )
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), SLATE_100),
                ("BACKGROUND", (0, -1), (-1, -1), TEAL_SOFT),
                ("GRID", (0, 0), (-1, -1), 0.45, SLATE_200),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 4.5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
            ]
        )
    )
    elements.append(KeepTogether([tbl]))
    return elements


def generate_inspection_pdf(session: VisitSession) -> bytes:
    """Render a styled, client-ready A4 PDF inspection report for a VisitSession."""
    buffer = io.BytesIO()
    margin_x = 16 * mm
    page_w, _ = A4
    content_width = page_w - 2 * margin_x

    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=margin_x,
        rightMargin=margin_x,
        topMargin=18 * mm,
        bottomMargin=18 * mm,
        title=f"Repilot Inspection Report — {session.name}",
        author="Repilot AI Site Visit Copilot",
    )

    styles = _build_styles()
    item_titles, part_titles, required_map, option_labels = _build_item_maps(session)
    photo_names = {photo.photoId: photo.fileName for photo in session.photos}
    metrics = _compute_metrics(session, required_map)

    generated_at = _format_iso_timestamp(session.updatedAt or session.createdAt)
    story: list[Any] = []

    # ── Executive Hero Banner ────────────────────────────────────────────────
    logo_img = _load_safe_image_flowable(str(LOGO_PATH), 14 * mm, 14 * mm, allow_logo=True)
    hero_text = [
        Paragraph("REPILOT  ·  REONIC SITE VISIT INSPECTION REPORT", styles["hero_kicker"]),
        Paragraph(_safe_text(session.name), styles["hero_title"]),
        Paragraph(
            f"Checklist: <b>{_safe_text(session.checklist.name)}</b>   ·   "
            f"Status: <b>{_safe_text(_human_label(session.analysisStatus))}</b>   ·   "
            f"Updated: {_safe_text(generated_at)}",
            styles["hero_meta"],
        ),
    ]

    if logo_img is not None:
        hero_table = Table([[logo_img, hero_text]], colWidths=[18 * mm, content_width - 18 * mm])
    else:
        hero_table = Table([[hero_text]], colWidths=[content_width])

    hero_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), NAVY),
                ("LINEABOVE", (0, 0), (-1, 0), 3.0, TEAL),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 10),
                ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                ("TOPPADDING", (0, 0), (-1, -1), 10),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
            ]
        )
    )
    story.append(hero_table)
    story.append(Spacer(1, 4 * mm))

    # ── Pre-Proposal Technical Readiness Gate ────────────────────────────────
    verdict_badge = Paragraph(
        f"<font color='{metrics['verdict_color'].hexval()}'><b>{metrics['verdict']}</b></font>",
        styles["badge_center"],
    )
    verdict_desc = Paragraph(
        f"<b>Pre-Proposal Technical Readiness Gate</b><br/>{_safe_text(metrics['verdict_note'])}",
        styles["body"],
    )
    gate_tbl = Table([[verdict_badge, verdict_desc]], colWidths=[38 * mm, content_width - 38 * mm])
    gate_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), metrics["verdict_bg"]),
                ("BOX", (0, 0), (-1, -1), 0.75, metrics["verdict_color"]),
                ("LINEAFTER", (0, 0), (0, 0), 0.6, metrics["verdict_color"]),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(gate_tbl)
    story.append(Spacer(1, 3.5 * mm))

    # ── Executive KPI Strip ──────────────────────────────────────────────────
    kpi_items = [
        (f"{metrics['completion_pct']}%", f"COMPLETION ({metrics['filled_count']}/{metrics['total_visible']})"),
        (str(metrics["missing_required"]), "REQUIRED REMAINING"),
        (str(metrics["conflict_count"]), "CONFLICTS"),
        (str(metrics["open_flags_count"]), f"OPEN FLAGS ({metrics['high_flags_count']} HIGH)"),
        (str(metrics["photo_count"]), "SITE PHOTOS"),
    ]
    kpi_row = [
        [Paragraph(val, styles["kpi_value"]), Paragraph(lbl, styles["kpi_label"])]
        for val, lbl in kpi_items
    ]
    kpi_tbl = Table([kpi_row], colWidths=[content_width / 5.0] * 5)
    kpi_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), SLATE_50),
                ("BOX", (0, 0), (-1, -1), 0.6, SLATE_200),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, SLATE_200),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story.append(kpi_tbl)
    story.append(Spacer(1, 3 * mm))

    # ── Dynamic Numbered Sections ────────────────────────────────────────────
    section_num = 1
    if session.flags:
        story.extend(_build_flag_section(session.flags, item_titles, styles, content_width))
        section_num += 1

    story.extend(_build_conflicts_section(session, item_titles, styles, content_width))

    story.extend(
        _build_checklist_section(
            session,
            part_titles,
            required_map,
            option_labels,
            photo_names,
            styles,
            content_width,
            section_num,
        )
    )
    section_num += 1

    if session.photos:
        story.extend(
            _build_photo_gallery_section(
                session.photos,
                part_titles,
                styles,
                content_width,
                section_num,
            )
        )
        section_num += 1

    if session.pipelineTrace:
        story.extend(_build_trace_section(session, styles, content_width, section_num))

    def _canvas_factory(*args: Any, **kwargs: Any) -> _NumberedCanvas:
        return _NumberedCanvas(
            *args,
            report_title=session.name,
            generated_at=generated_at,
            **kwargs,
        )

    doc.build(story, canvasmaker=_canvas_factory)
    return buffer.getvalue()
