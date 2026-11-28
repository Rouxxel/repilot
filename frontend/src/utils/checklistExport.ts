import type {
  Checklist,
  ChecklistBlock,
  ChecklistItem,
  ChecklistSegment,
} from '../types/checklist.types';
import type {
  FlagItem,
  ItemResult,
  ItemStatus,
  ItemValue,
  VisitSession,
} from '../types/visit.types';

export type ReadinessGateStatus = 'blocked' | 'needs_evidence' | 'ready';

export type ReadinessGateLabel =
  | 'Blocked for Proposal'
  | 'Needs Evidence'
  | 'Ready for Quote';

export interface ReadinessGateResult {
  status: ReadinessGateStatus;
  label: ReadinessGateLabel;
  readinessPercent: number;
  estimatedMinutesSaved: number;
  blockerSummary: string;
  filledCount: number;
  totalCount: number;
  conflictCount: number;
  highFlagCount: number;
  missingCount: number;
}

export interface ExportedChecklistItem {
  id: string;
  type: ChecklistItem['type'];
  title?: string;
  populatedValue?: ItemValue;
  displayValue?: string;
  status?: ItemStatus;
  confidence?: number | null;
  userOverridden?: boolean;
  evidenceCount?: number;
}

export interface ExportedChecklistSegment {
  name: string;
  items: ExportedChecklistItem[];
}

export interface ExportedChecklistBlock {
  name: string;
  segments: ExportedChecklistSegment[];
}

export interface PopulatedChecklistExport {
  name?: string;
  type: Checklist['type'];
  blocks: ExportedChecklistBlock[];
}

export interface ChecklistExportPayload {
  schemaVersion: '1.0.0';
  exportedAt: string;
  visitId: string;
  title: string;
  readinessGate: ReadinessGateResult;
  checklist: PopulatedChecklistExport;
  items: Record<string, ItemResult>;
  unresolvedFlags: FlagItem[];
}

function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/**
 * Computes the Pre-Proposal Technical Readiness Gate for a site visit session.
 *
 * - `blocked`: any unresolved high-severity flag or unresolved `conflict` item exists
 * - `needs_evidence`: no blockers, but fillable items remain `missing` or `needs_human`
 * - `ready`: zero unresolved high flags, zero conflicts, zero missing/needs_human items
 */
export function computeReadinessGate(visit: VisitSession): ReadinessGateResult {
  let filledCount = 0;
  let totalCount = 0;
  let conflictCount = 0;
  let missingCount = 0;
  let needsHumanCount = 0;

  for (const item of Object.values(visit.items)) {
    if (item.status === 'hidden') {
      continue;
    }
    totalCount += 1;
    if (item.status === 'filled') {
      filledCount += 1;
    } else if (item.status === 'conflict') {
      conflictCount += 1;
    } else if (item.status === 'missing') {
      missingCount += 1;
    } else if (item.status === 'needs_human') {
      needsHumanCount += 1;
    }
  }

  const highFlagCount = visit.flags.filter(
    (flag) => !flag.resolved && flag.level === 'high',
  ).length;

  const sortedPhotoCount = visit.photos.filter(
    (photo) =>
      photo.assignedSlots.length > 0 || photo.detectedCategory.trim().length > 0,
  ).length;

  const readinessPercent =
    totalCount === 0
      ? highFlagCount > 0
        ? 0
        : 100
      : Math.max(0, Math.min(100, Math.round((filledCount / totalCount) * 100)));

  const estimatedMinutesSaved = Math.max(5, filledCount * 2 + sortedPhotoCount);

  if (conflictCount > 0 || highFlagCount > 0) {
    const parts: string[] = [];
    if (conflictCount > 0) {
      parts.push(pluralize(conflictCount, 'conflict', 'conflicts'));
    }
    if (highFlagCount > 0) {
      parts.push(pluralize(highFlagCount, 'high hazard', 'high hazards'));
    }
    return {
      status: 'blocked',
      label: 'Blocked for Proposal',
      readinessPercent,
      estimatedMinutesSaved,
      blockerSummary: parts.join(' · '),
      filledCount,
      totalCount,
      conflictCount,
      highFlagCount,
      missingCount,
    };
  }

  const pendingEvidenceCount = missingCount + needsHumanCount;
  if (pendingEvidenceCount > 0) {
    const parts: string[] = [];
    if (missingCount > 0) {
      parts.push(pluralize(missingCount, 'missing field', 'missing fields'));
    }
    if (needsHumanCount > 0) {
      parts.push(pluralize(needsHumanCount, 'review item', 'review items'));
    }
    return {
      status: 'needs_evidence',
      label: 'Needs Evidence',
      readinessPercent,
      estimatedMinutesSaved,
      blockerSummary: parts.join(' · '),
      filledCount,
      totalCount,
      conflictCount,
      highFlagCount,
      missingCount,
    };
  }

  return {
    status: 'ready',
    label: 'Ready for Quote',
    readinessPercent,
    estimatedMinutesSaved,
    blockerSummary: 'All technical checks verified',
    filledCount,
    totalCount,
    conflictCount,
    highFlagCount,
    missingCount,
  };
}

function mapExportedItem(
  item: ChecklistItem,
  itemsMap: Record<string, ItemResult>,
): ExportedChecklistItem {
  const result = itemsMap[item.id];
  const title = 'title' in item ? item.title : undefined;

  if (!result) {
    return {
      id: item.id,
      type: item.type,
      title,
    };
  }

  return {
    id: item.id,
    type: item.type,
    title,
    populatedValue: result.value,
    displayValue: result.displayValue,
    status: result.status,
    confidence: result.confidence,
    userOverridden: result.userOverridden,
    evidenceCount: result.evidence.length,
  };
}

function mapExportedSegment(
  segment: ChecklistSegment,
  itemsMap: Record<string, ItemResult>,
): ExportedChecklistSegment {
  return {
    name: segment.name,
    items: segment.items.map((item) => mapExportedItem(item, itemsMap)),
  };
}

function mapExportedBlock(
  block: ChecklistBlock,
  itemsMap: Record<string, ItemResult>,
): ExportedChecklistBlock {
  return {
    name: block.name,
    segments: block.segments.map((segment) =>
      mapExportedSegment(segment, itemsMap),
    ),
  };
}

/**
 * Builds a clean, interoperable JSON payload for a site visit checklist.
 */
export function buildChecklistExportPayload(
  visit: VisitSession,
): ChecklistExportPayload {
  return {
    schemaVersion: '1.0.0',
    exportedAt: new Date().toISOString(),
    visitId: visit.visitId,
    title: visit.name,
    readinessGate: computeReadinessGate(visit),
    checklist: {
      name: visit.checklist.name,
      type: visit.checklist.type,
      blocks: visit.checklist.blocks.map((block) =>
        mapExportedBlock(block, visit.items),
      ),
    },
    items: visit.items,
    unresolvedFlags: visit.flags.filter((flag) => !flag.resolved),
  };
}

export function slugifyVisitTitle(title: string): string {
  const normalized = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return normalized.length > 0 ? normalized : 'site-visit';
}

/**
 * Triggers a browser download of `checklist-<slug>.json` containing the
 * structured checklist export payload.
 */
export function downloadChecklistJson(
  visit: VisitSession,
): ChecklistExportPayload {
  const payload = buildChecklistExportPayload(visit);
  const serialized = JSON.stringify(payload, null, 2);
  const fileName = `checklist-${slugifyVisitTitle(visit.name)}.json`;

  if (
    typeof document === 'undefined' ||
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return payload;
  }

  const blob = new Blob([serialized], {
    type: 'application/json;charset=utf-8',
  });
  const objectUrl = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  link.rel = 'noopener';
  link.style.display = 'none';

  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  if (typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(objectUrl);
  }

  return payload;
}
