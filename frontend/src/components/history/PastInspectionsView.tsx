import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  FolderOpen,
  FolderPlus,
  History,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type { VisitSession } from '../../types/visit.types';
import { formatHumanTag } from '../../utils/formatters';

export type PastInspectionsViewProps = {
  visits: VisitSession[];
  activeVisitId?: string | null;
  isLoading?: boolean;
  openingVisitId?: string | null;
  deletingVisitId?: string | null;
  onOpenVisit: (visitId: string) => Promise<void> | void;
  onDeleteVisit: (visitId: string) => Promise<void> | void;
  onRefresh: () => Promise<void> | void;
  onStartNewInspection: () => void;
};

type StatusFilter = 'all' | 'analyzed' | 'draft';

function formatTimestamp(iso: string | undefined): string {
  if (!iso) {
    return 'Unknown date';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function getVisitTitle(visit: VisitSession): string {
  const trimmed = visit.name?.trim();
  if (trimmed) {
    return trimmed;
  }
  return `Site Visit ${visit.visitId.slice(-6)}`;
}

function computeVisitStats(visit: VisitSession) {
  let filled = 0;
  let missing = 0;
  let conflicts = 0;
  let total = 0;

  for (const item of Object.values(visit.items ?? {})) {
    if (item.status === 'hidden') {
      continue;
    }
    total += 1;
    if (item.status === 'filled') {
      filled += 1;
    } else if (item.status === 'conflict') {
      conflicts += 1;
    } else if (item.status === 'missing') {
      missing += 1;
    }
  }

  const unresolvedFlags = (visit.flags ?? []).filter((flag) => !flag.resolved).length;
  const photoCount = (visit.photos ?? []).length;

  return { filled, missing, conflicts, total, unresolvedFlags, photoCount };
}

function getStatusBadgeClasses(status: VisitSession['analysisStatus']): string {
  switch (status) {
    case 'completed':
      return 'border-[#0D9488]/30 bg-[#CCFBF1] text-[#0F766E]';
    case 'running':
      return 'border-sky-200 bg-sky-50 text-[#0284C7]';
    case 'failed':
      return 'border-red-200 bg-[#FEF2F2] text-[#DC2626]';
    case 'idle':
    default:
      return 'border-[#D8EAE6] bg-[#F4FBF9] text-[#475569]';
  }
}

export default function PastInspectionsView({
  visits,
  activeVisitId = null,
  isLoading = false,
  openingVisitId = null,
  deletingVisitId = null,
  onOpenVisit,
  onDeleteVisit,
  onRefresh,
  onStartNewInspection,
}: PastInspectionsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);

  const sortedVisits = useMemo(() => {
    return [...visits].sort((a, b) => {
      const timeA = Date.parse(a.updatedAt || a.createdAt || '') || 0;
      const timeB = Date.parse(b.updatedAt || b.createdAt || '') || 0;
      if (timeB !== timeA) {
        return timeB - timeA;
      }
      return b.visitId.localeCompare(a.visitId);
    });
  }, [visits]);

  const filteredVisits = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return sortedVisits.filter((visit) => {
      if (statusFilter === 'analyzed' && visit.analysisStatus !== 'completed') {
        return false;
      }
      if (statusFilter === 'draft' && visit.analysisStatus === 'completed') {
        return false;
      }
      if (!query) {
        return true;
      }
      const haystack = [
        visit.name,
        visit.visitId,
        visit.presetId ?? '',
        visit.checklist?.name ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [searchQuery, sortedVisits, statusFilter]);

  const analyzedCount = useMemo(
    () => sortedVisits.filter((v) => v.analysisStatus === 'completed').length,
    [sortedVisits],
  );
  const draftCount = sortedVisits.length - analyzedCount;

  return (
    <section
      aria-labelledby="past-inspections-heading"
      data-testid="past-inspections-view"
      className="space-y-4"
    >
      {/* Header & Controls Card */}
      <div className="overflow-hidden rounded-2xl border-[1.5px] border-[#B5D2C9] border-t-4 border-t-[#0D9488] bg-white shadow-[0_3px_12px_-4px_rgba(15,23,42,0.09)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b-[1.5px] border-[#B5D2C9] bg-[#DCEEE8] px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#CCFBF1] text-[#0D9488]">
              <History className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="past-inspections-heading"
                  className="text-base font-semibold tracking-tight text-[#0F172A]"
                >
                  Past Inspections
                </h2>
                <span
                  data-testid="past-inspections-count"
                  className="rounded-full border border-[#0D9488]/25 bg-[#CCFBF1] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#0F766E]"
                >
                  {sortedVisits.length}{' '}
                  {sortedVisits.length === 1 ? 'Saved Visit' : 'Saved Visits'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#475569]">
                Re-open previous site assessments, review unresolved hazards, or clean up test visits.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-[#C8E2DC] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] transition hover:border-[#0D9488] hover:text-[#0F766E] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#0D9488] ${isLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </button>

            <button
              type="button"
              onClick={onStartNewInspection}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0F766E]"
            >
              <FolderPlus className="h-3.5 w-3.5 text-[#CCFBF1]" aria-hidden="true" />
              New Inspection
            </button>
          </div>
        </div>

        {/* Search & Status Filter Strip */}
        <div className="flex flex-col gap-3 bg-[#F1F7F5] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="relative flex-1 max-w-md">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search by title, visit ID, or preset…"
              aria-label="Search past inspections"
              className="w-full rounded-lg border-[1.5px] border-[#D8EAE6] bg-[#F4FBF9]/60 py-1.5 pl-9 pr-3 text-xs text-[#0F172A] placeholder:text-slate-400 focus:border-[#0D9488] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
            />
          </div>

          <div
            role="group"
            aria-label="Filter inspections by status"
            className="flex flex-wrap items-center gap-1.5"
          >
            {(
              [
                { id: 'all', label: 'All', count: sortedVisits.length },
                { id: 'analyzed', label: 'Analyzed', count: analyzedCount },
                { id: 'draft', label: 'Draft', count: draftCount },
              ] as const
            ).map((pill) => {
              const active = statusFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStatusFilter(pill.id)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold tabular-nums transition ${
                    active
                      ? 'border-[#0D9488] bg-[#0D9488] text-white shadow-xs'
                      : 'border-[#D8EAE6] bg-[#F4FBF9] text-[#475569] hover:border-[#0D9488]/50 hover:text-[#0F172A]'
                  }`}
                >
                  <span>{pill.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-white text-[#475569]'
                    }`}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Opening Inspection Loading Banner */}
      {openingVisitId && (
        <div
          role="status"
          aria-live="polite"
          data-testid="opening-inspection-banner"
          className="flex items-center gap-2.5 rounded-xl border-[1.5px] border-[#0D9488]/40 bg-[#CCFBF1]/85 px-4 py-3 text-xs font-semibold text-[#0F3D38] shadow-xs"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#0D9488]" aria-hidden="true" />
          <span>Loading saved inspection workspace, photos, and evidence…</span>
        </div>
      )}

      {/* Empty State: No Saved Visits */}
      {sortedVisits.length === 0 ? (
        <div
          data-testid="past-inspections-empty"
          className="flex flex-col items-center justify-center rounded-2xl border-[1.5px] border-dashed border-[#C8E2DC] bg-white px-6 py-12 text-center shadow-[0_2px_10px_-3px_rgba(13,148,136,0.06)]"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#CCFBF1] text-[#0D9488]">
            <History className="h-6 w-6" aria-hidden="true" />
          </span>
          <h3 className="mt-3 text-sm font-semibold text-[#0F172A]">
            No Saved Site Inspections Yet
          </h3>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#475569]">
            Start a new inspection from a 1-click demo scenario or upload site photos and transcripts to build your history.
          </p>
          <button
            type="button"
            onClick={onStartNewInspection}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0F766E]"
          >
            <FolderPlus className="h-4 w-4 text-[#CCFBF1]" aria-hidden="true" />
            Start New Inspection
          </button>
        </div>
      ) : filteredVisits.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border-[1.5px] border-[#D8EAE6] bg-white px-6 py-10 text-center">
          <p className="text-sm font-semibold text-[#0F172A]">
            No inspections match your current filter
          </p>
          <p className="mt-1 text-xs text-[#475569]">
            Try clearing your search query or switching back to All inspections.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setStatusFilter('all');
            }}
            className="mt-3 rounded-lg border border-[#C8E2DC] bg-[#F4FBF9] px-3 py-1.5 text-xs font-semibold text-[#0F766E] hover:border-[#0D9488]"
          >
            Clear Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filteredVisits.map((visit) => {
            const stats = computeVisitStats(visit);
            const title = getVisitTitle(visit);
            const isActive = visit.visitId === activeVisitId;
            const isConfirming = confirmingDeleteId === visit.visitId;
            const isDeleting = deletingVisitId === visit.visitId;
            const statusLabel = formatHumanTag(visit.analysisStatus);

            return (
              <article
                key={visit.visitId}
                data-testid={`past-inspection-card-${visit.visitId}`}
                className={`rounded-2xl border-[1.5px] bg-white p-4 shadow-[0_2px_10px_-3px_rgba(13,148,136,0.08)] transition ${
                  isActive
                    ? 'border-[#0D9488] ring-2 ring-[#0D9488]/15'
                    : 'border-[#D8EAE6] hover:border-[#0D9488]/60'
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-sm font-semibold text-[#0F172A]">
                        {title}
                      </h3>
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${getStatusBadgeClasses(visit.analysisStatus)}`}
                      >
                        {statusLabel}
                      </span>
                      {isActive && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#0D9488]/30 bg-[#EBF8F5] px-2 py-0.5 text-[10px] font-semibold text-[#0F766E]">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Active
                        </span>
                      )}
                      {visit.presetId && (
                        <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-[#0284C7]">
                          {formatHumanTag(visit.presetId)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#475569]">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="h-3.5 w-3.5 text-[#0D9488]" aria-hidden="true" />
                        Updated {formatTimestamp(visit.updatedAt || visit.createdAt)}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {visit.visitId}
                      </span>
                    </div>

                    {/* Tabular-nums Summary Pills */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] font-semibold tabular-nums">
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#D8EAE6] bg-[#F4FBF9] px-2.5 py-0.5 text-[#0F172A]">
                        <Camera className="h-3 w-3 text-[#0D9488]" aria-hidden="true" />
                        {stats.photoCount} {stats.photoCount === 1 ? 'Photo' : 'Photos'}
                      </span>

                      <span className="rounded-full border border-[#0D9488]/25 bg-[#CCFBF1]/80 px-2.5 py-0.5 text-[#0F766E]">
                        {stats.filled}/{stats.total} Filled
                      </span>

                      <span className="rounded-full border border-indigo-200 bg-[#EEF2FF] px-2.5 py-0.5 text-[#4F46E5]">
                        {stats.missing} Missing
                      </span>

                      {stats.conflicts > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-[#FEF2F2] px-2.5 py-0.5 text-[#DC2626]">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          {stats.conflicts} {stats.conflicts === 1 ? 'Conflict' : 'Conflicts'}
                        </span>
                      )}

                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 ${
                          stats.unresolvedFlags > 0
                            ? 'border-amber-200 bg-amber-50 text-[#D97706]'
                            : 'border-[#D8EAE6] bg-[#F4FBF9] text-[#475569]'
                        }`}
                      >
                        <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                        {stats.unresolvedFlags}{' '}
                        {stats.unresolvedFlags === 1 ? 'Flag' : 'Flags'}
                      </span>
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <button
                      type="button"
                      disabled={isDeleting || openingVisitId !== null}
                      onClick={() => void onOpenVisit(visit.visitId)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0F766E] disabled:opacity-60"
                    >
                      {openingVisitId === visit.visitId ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#CCFBF1]" aria-hidden="true" />
                          Opening Inspection...
                        </>
                      ) : (
                        <>
                          <FolderOpen className="h-3.5 w-3.5 text-[#CCFBF1]" aria-hidden="true" />
                          Open Inspection
                        </>
                      )}
                    </button>

                    {isConfirming ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={async () => {
                            await onDeleteVisit(visit.visitId);
                            setConfirmingDeleteId(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#DC2626] px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-red-700 disabled:opacity-50"
                        >
                          {isDeleting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => setConfirmingDeleteId(null)}
                          className="rounded-lg border border-[#D8EAE6] bg-white px-2.5 py-2 text-xs font-semibold text-[#475569] transition hover:border-slate-300 hover:text-[#0F172A] disabled:opacity-50"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => setConfirmingDeleteId(visit.visitId)}
                        className="inline-flex items-center gap-1 rounded-lg border-[1.5px] border-[#D8EAE6] bg-white px-3 py-2 text-xs font-semibold text-[#475569] transition hover:border-red-300 hover:bg-[#FEF2F2] hover:text-[#DC2626] disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
