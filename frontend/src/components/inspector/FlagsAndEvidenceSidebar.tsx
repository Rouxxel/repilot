import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowUpRight,
  Camera,
  CheckCircle2,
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
  onJumpToItem?: (itemId: string) => void;
  onInspectEvidence?: (evidence: EvidenceRef) => void;
  onSelectPhoto?: (photo: PhotoAsset) => void;
  isOpenMobile?: boolean;
  onCloseMobile?: () => void;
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
  onJumpToItem,
  onInspectEvidence,
  onSelectPhoto,
  isOpenMobile,
  onCloseMobile,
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
        className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert
              className="h-4 w-4 shrink-0 text-amber-600"
              aria-hidden="true"
            />
            <h2
              id="flags-sidebar-heading"
              className="truncate text-sm font-semibold text-reonic-navy"
            >
              Flags &amp; Evidence Inspector
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                unresolvedFlags.length > 0
                  ? 'bg-red-100 text-red-800'
                  : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {unresolvedFlags.length} Active
            </span>
            {isOpenMobile && onCloseMobile && (
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close flags sheet"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 lg:hidden"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {unresolvedFlags.length === 0 ? (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-100 bg-emerald-50/70 p-3 text-xs text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>No active hazards, conflicts, or regulatory blockers.</span>
          </div>
        ) : (
          <ul
            aria-label="Prioritized active flags"
            className="mt-3 space-y-3"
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
                  ? 'border-l-4 border-l-red-500 border-slate-200'
                  : flag.level === 'medium'
                    ? 'border-l-4 border-l-amber-500 border-slate-200'
                    : 'border-l-4 border-l-slate-400 border-slate-200';

              return (
                <li
                  key={flag.flagId}
                  data-testid={`flag-card-${flag.flagId}`}
                  data-severity={flag.level}
                  className={`rounded-lg border bg-slate-50/60 p-3 ${borderAccent}`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    {renderSeverityBadge(flag.level)}
                    <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200">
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

                  <h3 className="mt-2 text-xs font-semibold text-slate-900">
                    {flag.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {flag.description}
                  </p>

                  {/* Regulatory Citation Card (Tavily / Curated Rule) */}
                  {flag.regulatoryCitation && (
                    <div
                      data-testid={`citation-${flag.flagId}`}
                      className="mt-2.5 rounded-lg border border-amber-200/80 bg-reonic-callout p-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-reonic-navy">
                          <Scale
                            className="h-3.5 w-3.5 shrink-0 text-reonic-cobalt"
                            aria-hidden="true"
                          />
                          <span>{flag.regulatoryCitation.title}</span>
                        </div>
                        {flag.regulatoryCitation.url && (
                          <a
                            href={flag.regulatoryCitation.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex shrink-0 items-center gap-1 rounded bg-white px-1.5 py-0.5 text-[11px] font-medium text-reonic-cobalt ring-1 ring-amber-200 hover:bg-reonic-cobalt hover:text-white transition"
                          >
                            Source
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-700">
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
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-reonic-cobalt hover:text-reonic-cobalt transition"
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

                      {flag.relatedItemIds.map((itemId) => (
                        <button
                          key={`${flag.flagId}-jump-${itemId}`}
                          type="button"
                          onClick={() => onJumpToItem?.(itemId)}
                          aria-label={`Jump to item ${itemId}`}
                          className="inline-flex items-center gap-1 rounded-md bg-reonic-navy px-2 py-1 text-[11px] font-medium text-white hover:bg-reonic-cobalt transition"
                        >
                          <span>
                            {flag.relatedItemIds.length === 1
                              ? 'Jump to item'
                              : `Jump to ${itemId}`}
                          </span>
                          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {resolvedFlags.length > 0 && (
          <div className="mt-3 border-t border-slate-100 pt-2.5">
            <button
              type="button"
              onClick={() => setShowResolved((prev) => !prev)}
              aria-expanded={showResolved}
              className="text-xs font-medium text-slate-500 hover:text-reonic-navy"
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
                    className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 opacity-70"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-700 line-through">
                        {flag.title}
                      </span>
                      <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800">
                        Resolved
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Unsorted / All Photos Tray */}
      <section
        aria-labelledby="photos-tray-heading"
        className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Camera
              className="h-4 w-4 text-reonic-cobalt"
              aria-hidden="true"
            />
            <h3
              id="photos-tray-heading"
              className="text-sm font-semibold text-reonic-navy"
            >
              Site Photos Tray
            </h3>
          </div>
          <div
            role="group"
            aria-label="Photo tray filter"
            className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-medium"
          >
            <button
              type="button"
              onClick={() => setPhotoFilter('all')}
              aria-pressed={photoFilter === 'all'}
              className={`rounded-md px-2 py-0.5 transition ${
                photoFilter === 'all'
                  ? 'bg-white text-reonic-navy shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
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
                  ? 'bg-white text-reonic-navy shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Unsorted ({unsortedPhotoCount})
            </button>
          </div>
        </div>

        {displayedPhotos.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            {photoFilter === 'unsorted'
              ? 'All uploaded photos have been assigned to checklist slots.'
              : 'No site photos uploaded yet.'}
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            {displayedPhotos.map((photo) => {
              const qualityBadges = getPhotoQualityBadges(photo);
              const isUnsorted = photo.assignedSlots.length === 0;

              return (
                <button
                  key={photo.photoId}
                  type="button"
                  onClick={() => handlePhotoClick(photo)}
                  data-testid={`photo-tray-item-${photo.photoId}`}
                  className="group flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-left transition hover:border-reonic-cobalt hover:shadow-xs focus:outline-none focus:ring-2 focus:ring-reonic-cobalt/40"
                >
                  <div className="relative aspect-4/3 w-full overflow-hidden bg-slate-200">
                    <img
                      src={photo.url}
                      alt={photo.caption || photo.fileName}
                      className="h-full w-full object-cover transition group-hover:scale-105"
                    />
                    <span
                      className={`absolute left-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        isUnsorted
                          ? 'bg-amber-900/85 text-amber-100'
                          : 'bg-reonic-navy/85 text-white'
                      }`}
                    >
                      {isUnsorted
                        ? 'Unsorted'
                        : `${photo.assignedSlots.length} slot${photo.assignedSlots.length > 1 ? 's' : ''}`}
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col gap-1 p-2">
                    <span className="truncate text-[11px] font-semibold text-slate-800">
                      {photo.detectedCategory
                        ? formatCamelOrSnakeLabel(photo.detectedCategory)
                        : photo.fileName}
                    </span>
                    <span className="truncate text-[10px] text-slate-500">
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
      </section>
    </div>
  );

  // Mobile slide-up sheet when explicitly opened on mobile viewports
  if (isOpenMobile) {
    return (
      <>
        {/* Mobile Slide-Up Bottom Sheet */}
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Flags and Evidence Inspector"
          data-testid="flags-mobile-sheet"
          className="fixed inset-0 z-40 flex flex-col justify-end lg:hidden"
        >
          <div
            aria-hidden="true"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
          />
          <div className="relative z-10 max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-slate-50 px-4 pb-6 pt-3 shadow-2xl pb-safe">
            <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-slate-300" />
            {panelContent}
          </div>
        </div>

        {/* Desktop Sticky Sidebar */}
        <aside className="hidden lg:block lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
          {panelContent}
        </aside>
      </>
    );
  }

  return (
    <aside
      className={`${
        isOpenMobile === false ? 'hidden lg:block' : 'block'
      } lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto`}
    >
      {panelContent}
    </aside>
  );
}

export default FlagsAndEvidenceSidebar;
