import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowUpRight,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Info,
  MessageSquareQuote,
  Scale,
  ShieldAlert,
  X,
} from 'lucide-react';
import type {
  DomainPillar,
  EvidenceRef,
  FlagItem,
  PhotoAsset,
} from '../../types/visit.types';
import {
  formatCamelOrSnakeLabel,
  formatHumanTag,
} from '../../utils/formatters';

export type FlagsAndEvidenceSidebarProps = {
  flags: FlagItem[];
  photos: PhotoAsset[];
  itemTitles?: Record<string, string>;
  onJumpToItem?: (itemId: string) => void;
  onInspectEvidence?: (evidence: EvidenceRef) => void;
  onSelectPhoto?: (photo: PhotoAsset) => void;
  isOpenMobile?: boolean;
  onCloseMobile?: () => void;
  isDesktopExpanded?: boolean;
  onToggleDesktopExpanded?: () => void;
  forceMobileMode?: boolean;
};

const SEVERITY_RANK: Record<FlagItem['level'], number> = {
  high: 0,
  medium: 1,
  low: 2,
};

const DOMAIN_PILLAR_META: Record<
  DomainPillar,
  { label: string; badgeClass: string }
> = {
  electrical_and_meter_cabinet: {
    label: 'VDE-AR-N 4100 · Electrical',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  roof_and_scaffolding: {
    label: 'TRGS 519 · Roof & Scaffolding',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  outdoor_hp_noise_condensate: {
    label: 'TA Lärm · Outdoor HP',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  customer_profile_consumption: {
    label: 'Customer & Consumption',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  equipment_and_cable_routing: {
    label: 'Equipment & Cable Routing',
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-200',
  },
  existing_heating_and_dhw: {
    label: 'Heating & Hot Water',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
};

const CATEGORY_LABELS: Record<FlagItem['category'], string> = {
  hazard: 'Hazard',
  conflict: 'Conflict',
  missing: 'Missing',
  quality: 'Photo Quality',
  regulatory: 'Regulatory',
};

function formatTimeSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getPhotoQualityBadges(photo: PhotoAsset): string[] {
  const badges = new Set<string>();
  for (const issue of photo.quality.issues) {
    if (issue.trim()) {
      badges.add(issue.trim());
    }
  }
  if (!photo.quality.noFingersOrObstructions && badges.size === 0) {
    badges.add('fingers_in_frame');
  }
  if (!photo.quality.noReflections && badges.size === 0) {
    badges.add('glare');
  }
  if (!photo.quality.correctBrightness && badges.size === 0) {
    badges.add('poor_lighting');
  }
  return Array.from(badges);
}

function renderSeverityBadge(level: FlagItem['level']) {
  if (level === 'high') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-red-800">
        <AlertOctagon className="h-3 w-3" aria-hidden="true" />
        High
      </span>
    );
  }
  if (level === 'medium') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-900">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        Medium
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
      <Info className="h-3 w-3" aria-hidden="true" />
      Low
    </span>
  );
}

function renderEvidenceLabel(evidence: EvidenceRef): string {
  if (evidence.type === 'photo') {
    return `Photo: ${evidence.fileName}`;
  }
  if (evidence.type === 'transcript') {
    return `Transcript @ ${formatTimeSeconds(evidence.timeSeconds)}`;
  }
  return evidence.type === 'voice_note' ? 'Voice Note' : 'Email';
}

export function FlagsAndEvidenceSidebar({
  flags,
  photos,
  itemTitles,
  onJumpToItem,
  onInspectEvidence,
  onSelectPhoto,
  isOpenMobile,
  onCloseMobile,
  isDesktopExpanded = true,
  onToggleDesktopExpanded,
  forceMobileMode = false,
}: FlagsAndEvidenceSidebarProps) {
  const [photoFilter, setPhotoFilter] = useState<'all' | 'unsorted'>('all');
  const [showResolved, setShowResolved] = useState(false);

  const unresolvedFlags = useMemo(
    () =>
      flags
        .filter((flag) => !flag.resolved)
        .sort((a, b) => SEVERITY_RANK[a.level] - SEVERITY_RANK[b.level]),
    [flags],
  );

  const hasHighSeverityFlags = useMemo(
    () => unresolvedFlags.some((flag) => flag.level === 'high'),
    [unresolvedFlags],
  );

  const resolvedFlags = useMemo(
    () =>
      flags
        .filter((flag) => flag.resolved)
        .sort((a, b) => SEVERITY_RANK[a.level] - SEVERITY_RANK[b.level]),
    [flags],
  );

  const unsortedPhotoCount = useMemo(
    () => photos.filter((photo) => photo.assignedSlots.length === 0).length,
    [photos],
  );

  const displayedPhotos = useMemo(
    () =>
      photoFilter === 'unsorted'
        ? photos.filter((photo) => photo.assignedSlots.length === 0)
        : photos,
    [photos, photoFilter],
  );

  const desktopLeftAccentClass = hasHighSeverityFlags
    ? 'border-l-4 border-l-[#DC2626]'
    : unresolvedFlags.length > 0
      ? 'border-l-4 border-l-[#D97706]'
      : 'border-l-4 border-l-[#0D9488]';

  const handlePhotoClick = (photo: PhotoAsset) => {
    if (onSelectPhoto) {
      onSelectPhoto(photo);
      return;
    }
    if (onInspectEvidence) {
      onInspectEvidence({
        type: 'photo',
        photoId: photo.photoId,
        fileName: photo.fileName,
        url: photo.url,
        visualSummary: photo.caption,
      });
    }
  };

  const panelContent = (
    <div className="flex flex-col gap-4">
      {/* Flags & Regulatory Alerts Card */}
      <section
        aria-labelledby="flags-sidebar-heading"
        className="overflow-hidden rounded-xl border-[1.5px] border-[#C8E2DC] bg-white shadow-[0_2px_10px_-3px_rgba(13,148,136,0.08)]"
      >
        <div className="flex items-center justify-between gap-2 border-b border-[#D8EAE6] bg-[#EBF8F5]/75 px-4 py-3 backdrop-blur-md">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                hasHighSeverityFlags
                  ? 'bg-[#FEF2F2] text-[#DC2626]'
                  : unresolvedFlags.length > 0
                    ? 'bg-amber-100 text-[#D97706]'
                    : 'bg-[#CCFBF1] text-[#0D9488]'
              }`}
            >
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2
              id="flags-sidebar-heading"
              className="truncate text-sm font-semibold text-[#0F172A]"
            >
              Flags &amp; Evidence Inspector
            </h2>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              data-testid="flags-active-count"
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                hasHighSeverityFlags
                  ? 'bg-[#FEF2F2] text-[#DC2626] ring-1 ring-red-200'
                  : unresolvedFlags.length > 0
                    ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-200'
                    : 'bg-[#CCFBF1] text-[#0F766E] ring-1 ring-[#0D9488]/25'
              }`}
            >
              {unresolvedFlags.length} Active
            </span>
            {onToggleDesktopExpanded && (
              <button
                type="button"
                onClick={onToggleDesktopExpanded}
                aria-label="Collapse Flags & Evidence Inspector"
                title="Collapse Flags & Evidence Inspector"
                data-testid="flags-inspector-collapse-btn"
                className="hidden lg:inline-flex items-center justify-center rounded-lg border border-[#C8E2DC] bg-white/90 p-1 text-[#475569] hover:border-[#0D9488] hover:text-[#0F766E] transition"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            {isOpenMobile && onCloseMobile && (
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close flags sheet"
                className="rounded-lg p-1 text-[#475569] hover:bg-white hover:text-[#0F172A] lg:hidden"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        <div className="p-4">
          {unresolvedFlags.length === 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-[#0D9488]/25 bg-[#F4FBF9] p-3 text-xs text-[#0F766E]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0D9488]" aria-hidden="true" />
              <span>No active hazards, conflicts, or regulatory blockers.</span>
            </div>
          ) : (
            <ul
              aria-label="Prioritized active flags"
              className="space-y-3"
            >
              {unresolvedFlags.map((flag) => {
                const pillarMeta = flag.domainPillar
                  ? (DOMAIN_PILLAR_META[flag.domainPillar] ?? {
                      label: formatCamelOrSnakeLabel(flag.domainPillar),
                      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
                    })
                  : null;
                const categoryLabel =
                  CATEGORY_LABELS[flag.category] ??
                  formatCamelOrSnakeLabel(flag.category);
                const borderAccent =
                  flag.level === 'high'
                    ? 'border-l-4 border-l-[#DC2626] border-[#D8EAE6] bg-[#FEF2F2]/35'
                    : flag.level === 'medium'
                      ? 'border-l-4 border-l-[#D97706] border-[#D8EAE6] bg-amber-50/35'
                      : 'border-l-4 border-l-slate-400 border-[#D8EAE6] bg-[#F4FBF9]/70';

                return (
                  <li
                    key={flag.flagId}
                    data-testid={`flag-card-${flag.flagId}`}
                    data-severity={flag.level}
                    className={`rounded-lg border p-3 ${borderAccent}`}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      {renderSeverityBadge(flag.level)}
                      <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-[#475569] ring-1 ring-[#D8EAE6]">
                        {categoryLabel}
                      </span>
                      {pillarMeta && (
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${pillarMeta.badgeClass}`}
                        >
                          {pillarMeta.label}
                        </span>
                      )}
                    </div>

                    <h3 className="mt-2 text-xs font-semibold text-[#0F172A]">
                      {flag.title}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                      {flag.description}
                    </p>

                    {/* Regulatory Citation Card (Tavily / Curated Rule) */}
                    {flag.regulatoryCitation && (
                      <div
                        data-testid={`citation-${flag.flagId}`}
                        className="mt-2.5 rounded-lg border border-amber-200/80 bg-reonic-callout p-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#0F172A]">
                            <Scale
                              className="h-3.5 w-3.5 shrink-0 text-[#0284C7]"
                              aria-hidden="true"
                            />
                            <span>{flag.regulatoryCitation.title}</span>
                          </div>
                          {flag.regulatoryCitation.url && (
                            <a
                              href={flag.regulatoryCitation.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex shrink-0 items-center gap-1 rounded bg-white px-1.5 py-0.5 text-[11px] font-medium text-[#0284C7] ring-1 ring-amber-200 hover:bg-[#0284C7] hover:text-white transition"
                            >
                              Source
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-[#475569]">
                          {flag.regulatoryCitation.summary}
                        </p>
                      </div>
                    )}

                    {/* Evidence Chips & Jump-to-Item Actions */}
                    {(flag.evidence.length > 0 ||
                      flag.relatedItemIds.length > 0) && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 pt-1">
                        {flag.evidence.map((ev, index) => (
                          <button
                            key={`${flag.flagId}-ev-${index}`}
                            type="button"
                            onClick={() => onInspectEvidence?.(ev)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#C8E2DC] bg-white px-2 py-1 text-[11px] font-medium tabular-nums text-[#475569] hover:border-[#0284C7] hover:text-[#0284C7] transition"
                          >
                            {ev.type === 'photo' ? (
                              <ImageIcon className="h-3 w-3" aria-hidden="true" />
                            ) : ev.type === 'transcript' ? (
                              <MessageSquareQuote
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                            ) : (
                              <FileText className="h-3 w-3" aria-hidden="true" />
                            )}
                            <span>{renderEvidenceLabel(ev)}</span>
                          </button>
                        ))}

                        {flag.relatedItemIds.map((itemId, idx) => {
                          const resolvedTitle = itemTitles?.[itemId]?.trim();
                          const buttonLabel = resolvedTitle
                            ? `Jump to ${resolvedTitle}`
                            : flag.relatedItemIds.length === 1
                              ? 'Jump to item'
                              : `Jump to item ${idx + 1}`;
                          return (
                            <button
                              key={`${flag.flagId}-jump-${itemId}`}
                              type="button"
                              onClick={() => onJumpToItem?.(itemId)}
                              aria-label={
                                resolvedTitle
                                  ? `Jump to ${resolvedTitle}`
                                  : `Jump to item ${idx + 1}`
                              }
                              title={resolvedTitle ?? undefined}
                              className="inline-flex max-w-full items-center gap-1 rounded-md bg-[#0D9488] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#0F766E] transition"
                            >
                              <span className="max-w-[210px] truncate">
                                {buttonLabel}
                              </span>
                              <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {resolvedFlags.length > 0 && (
            <div className="mt-3 border-t border-[#D8EAE6] pt-2.5">
              <button
                type="button"
                onClick={() => setShowResolved((prev) => !prev)}
                aria-expanded={showResolved}
                className="text-xs font-medium text-[#475569] hover:text-[#0F766E]"
              >
                {showResolved
                  ? `Hide resolved flags (${resolvedFlags.length})`
                  : `Show resolved flags (${resolvedFlags.length})`}
              </button>
              {showResolved && (
                <ul className="mt-2 space-y-2">
                  {resolvedFlags.map((flag) => (
                    <li
                      key={flag.flagId}
                      className="rounded-lg border border-[#D8EAE6] bg-[#F4FBF9] p-2.5 opacity-75"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#475569] line-through">
                          {flag.title}
                        </span>
                        <span className="rounded-full bg-[#CCFBF1] px-1.5 py-0.5 text-[10px] font-semibold text-[#0F766E]">
                          Resolved
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Unsorted / All Photos Tray */}
      <section
        aria-labelledby="photos-tray-heading"
        className="overflow-hidden rounded-xl border-[1.5px] border-[#C8E2DC] bg-white shadow-[0_2px_10px_-3px_rgba(13,148,136,0.08)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D8EAE6] bg-[#F4FBF9]/90 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-100 text-[#0284C7]">
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <h3
              id="photos-tray-heading"
              className="text-sm font-semibold text-[#0F172A]"
            >
              Site Photos Tray
            </h3>
          </div>
          <div
            role="group"
            aria-label="Photo tray filter"
            className="inline-flex rounded-lg border border-[#D8EAE6] bg-white p-0.5 text-[11px] font-medium tabular-nums"
          >
            <button
              type="button"
              onClick={() => setPhotoFilter('all')}
              aria-pressed={photoFilter === 'all'}
              className={`rounded-md px-2 py-0.5 transition ${
                photoFilter === 'all'
                  ? 'bg-[#0D9488] text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              All ({photos.length})
            </button>
            <button
              type="button"
              onClick={() => setPhotoFilter('unsorted')}
              aria-pressed={photoFilter === 'unsorted'}
              className={`rounded-md px-2 py-0.5 transition ${
                photoFilter === 'unsorted'
                  ? 'bg-[#0D9488] text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Unsorted ({unsortedPhotoCount})
            </button>
          </div>
        </div>

        <div className="p-4">
          {displayedPhotos.length === 0 ? (
            <p className="text-xs text-[#475569]">
              {photoFilter === 'unsorted'
                ? 'All uploaded photos have been assigned to checklist slots.'
                : 'No site photos uploaded yet.'}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {displayedPhotos.map((photo) => {
                const qualityBadges = getPhotoQualityBadges(photo);
                const isUnsorted = photo.assignedSlots.length === 0;

                return (
                  <button
                    key={photo.photoId}
                    type="button"
                    onClick={() => handlePhotoClick(photo)}
                    data-testid={`photo-tray-item-${photo.photoId}`}
                    className="group flex flex-col overflow-hidden rounded-lg border-[1.5px] border-[#D8EAE6] bg-[#F4FBF9]/60 text-left transition hover:border-[#0D9488] hover:shadow-xs focus:outline-none focus:ring-2 focus:ring-[#0D9488]/40"
                  >
                    <div className="relative aspect-4/3 w-full overflow-hidden bg-slate-200">
                      <img
                        src={photo.url}
                        alt={photo.caption || photo.fileName}
                        className="h-full w-full object-cover transition group-hover:scale-105"
                      />
                      <span
                        className={`absolute left-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                          isUnsorted
                            ? 'bg-amber-900/85 text-amber-100'
                            : 'bg-[#0F766E]/90 text-white'
                        }`}
                      >
                        {isUnsorted
                          ? 'Unsorted'
                          : `${photo.assignedSlots.length} slot${photo.assignedSlots.length > 1 ? 's' : ''}`}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col gap-1 p-2">
                      <span className="truncate text-[11px] font-semibold text-[#0F172A]">
                        {photo.detectedCategory
                          ? formatCamelOrSnakeLabel(photo.detectedCategory)
                          : photo.fileName}
                      </span>
                      <span className="truncate text-[10px] text-[#475569]">
                        {photo.fileName}
                      </span>
                      {qualityBadges.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {qualityBadges.map((issue) => (
                            <span
                              key={`${photo.photoId}-${issue}`}
                              className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900"
                            >
                              {formatHumanTag(issue)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );

  // Desktop fixed right-edge inspector (expanded panel OR retracted floating eco-glass pill)
  const desktopInspector = isDesktopExpanded ? (
    <aside
      data-testid="flags-desktop-panel"
      aria-label="Flags and Evidence Inspector"
      className={`${
        isOpenMobile === false ? 'hidden lg:flex' : 'flex'
      } flex-col lg:fixed lg:right-4 lg:top-52 lg:bottom-4 lg:z-30 lg:w-[380px] xl:w-[410px] lg:rounded-2xl lg:border-2 lg:border-[#9EC4B8] ${desktopLeftAccentClass} lg:bg-[#E4F0EC]/95 lg:backdrop-blur-md lg:p-3 lg:shadow-[0_14px_34px_-8px_rgba(15,23,42,0.22)] lg:overflow-y-auto`}
    >
      {panelContent}
    </aside>
  ) : (
    <button
      type="button"
      onClick={onToggleDesktopExpanded}
      aria-label="Expand Flags & Evidence Inspector"
      data-testid="flags-inspector-expand-pill"
      className={`hidden lg:inline-flex fixed right-6 bottom-6 z-30 items-center gap-2.5 rounded-full border-[2.5px] px-4 py-2.5 text-xs font-bold text-[#0F172A] backdrop-blur-md shadow-[0_10px_28px_-6px_rgba(15,23,42,0.28)] transition hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-[#0D9488]/50 ${
        hasHighSeverityFlags
          ? 'border-[#DC2626] bg-[#FEF2F2]/95 hover:bg-[#FEE2E2]'
          : unresolvedFlags.length > 0
            ? 'border-[#D97706] bg-[#FFFBEB]/95 hover:bg-[#FEF3C7]'
            : 'border-[#0D9488] bg-[#E6F8F3]/95 hover:bg-[#CCFBF1]'
      }`}
    >
      <ChevronLeft className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
      <ShieldAlert
        className={`h-4 w-4 ${
          hasHighSeverityFlags
            ? 'text-[#DC2626]'
            : unresolvedFlags.length > 0
              ? 'text-[#D97706]'
              : 'text-[#0D9488]'
        }`}
        aria-hidden="true"
      />
      <span>Flags &amp; Evidence</span>
      <span
        data-testid="flags-collapsed-count-badge"
        className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
          hasHighSeverityFlags
            ? 'animate-pulse bg-[#DC2626] text-white'
            : unresolvedFlags.length > 0
              ? 'bg-[#D97706] text-white'
              : 'bg-[#CCFBF1] text-[#0F766E]'
        }`}
      >
        {unresolvedFlags.length}
      </span>
    </button>
  );

  // Mobile slide-up sheet when explicitly opened on mobile viewports (or in Mobile Field Mode)
  if (isOpenMobile) {
    return (
      <>
        {/* Mobile Slide-Up Bottom Sheet */}
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Flags and Evidence Inspector"
          data-testid="flags-mobile-sheet"
          className={`fixed inset-0 z-40 flex flex-col justify-end ${
            forceMobileMode ? '' : 'lg:hidden'
          }`}
        >
          <div
            aria-hidden="true"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
          />
          <div
            className={`relative z-10 max-h-[85dvh] overflow-y-auto rounded-t-2xl border-t border-[#C8E2DC] bg-[#F4FBF9] px-4 pb-6 pt-3 shadow-2xl pb-safe ${
              forceMobileMode ? 'mx-auto w-full max-w-[430px]' : ''
            }`}
          >
            <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-[#C8E2DC]" />
            {panelContent}
          </div>
        </div>

        {/* Desktop Fixed Collapsible Sidebar */}
        {!forceMobileMode && desktopInspector}
      </>
    );
  }

  if (forceMobileMode) {
    return null;
  }

  return desktopInspector;
}

export default FlagsAndEvidenceSidebar;
