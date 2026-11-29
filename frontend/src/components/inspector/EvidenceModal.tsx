import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Crosshair,
  FileText,
  Image as ImageIcon,
  MessageSquareQuote,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  EvidenceRef,
  MeetingTranscript,
  PhotoAsset,
  TranscriptEvidenceRef,
} from '../../types/visit.types';
import {
  formatCamelOrSnakeLabel,
  formatHumanTag,
} from '../../utils/formatters';

export type EvidenceModalProps = {
  isOpen: boolean;
  onClose: () => void;
  activeEvidence: EvidenceRef | null;
  photos: PhotoAsset[];
  transcript: MeetingTranscript | null;
  relatedTranscriptRefs?: TranscriptEvidenceRef[];
};

function formatTimeSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatFactValue(value: string | number | boolean | null): string {
  if (value === null) return 'N/A';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return 'N/A';
    if (trimmed.includes('_') && !trimmed.includes('://')) {
      const spaced = trimmed.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
      return spaced.charAt(0).toUpperCase() + spaced.slice(1);
    }
    return trimmed;
  }
  return String(value);
}

function formatFactKey(key: string): string {
  return key
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function EvidenceModal({
  isOpen,
  onClose,
  activeEvidence,
  photos,
  transcript,
  relatedTranscriptRefs = [],
}: EvidenceModalProps) {
  const [isZoomed, setIsZoomed] = useState(false);
  const [focusedSegmentIndex, setFocusedSegmentIndex] = useState<number | null>(
    null,
  );
  const [isJumpMenuOpen, setIsJumpMenuOpen] = useState(false);
  const segmentRefs = useRef<Record<number, HTMLLIElement | null>>({});

  const relevantTranscriptRefs = useMemo(() => {
    const byIndex = new Map<number, TranscriptEvidenceRef>();
    if (activeEvidence?.type === 'transcript') {
      byIndex.set(activeEvidence.segmentIndex, activeEvidence);
    }
    for (const ref of relatedTranscriptRefs) {
      if (!byIndex.has(ref.segmentIndex)) {
        byIndex.set(ref.segmentIndex, ref);
      }
    }
    return Array.from(byIndex.values()).sort(
      (a, b) => a.segmentIndex - b.segmentIndex,
    );
  }, [activeEvidence, relatedTranscriptRefs]);

  const relevantIndexSet = useMemo(
    () => new Set(relevantTranscriptRefs.map((ref) => ref.segmentIndex)),
    [relevantTranscriptRefs],
  );

  const scrollToSegment = useCallback((segmentIndex: number) => {
    setFocusedSegmentIndex(segmentIndex);
    setIsJumpMenuOpen(false);
    const node = segmentRefs.current[segmentIndex];
    if (node && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (isJumpMenuOpen) {
          setIsJumpMenuOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isJumpMenuOpen, onClose]);

  useEffect(() => {
    setIsZoomed(false);
    setIsJumpMenuOpen(false);
    if (!isOpen) {
      setFocusedSegmentIndex(null);
      return;
    }
    const initialIndex =
      activeEvidence?.type === 'transcript'
        ? activeEvidence.segmentIndex
        : (relevantTranscriptRefs[0]?.segmentIndex ?? null);
    setFocusedSegmentIndex(initialIndex);

    if (initialIndex !== null) {
      const timer = window.setTimeout(() => {
        const node = segmentRefs.current[initialIndex];
        if (node && typeof node.scrollIntoView === 'function') {
          node.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          });
        }
      }, 40);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, activeEvidence, relevantTranscriptRefs]);

  if (!isOpen) {
    return null;
  }

  const matchedPhoto: PhotoAsset | null =
    activeEvidence?.type === 'photo'
      ? (photos.find((photo) => photo.photoId === activeEvidence.photoId) ??
        null)
      : null;

  const photoUrl =
    matchedPhoto?.url ??
    (activeEvidence?.type === 'photo' ? activeEvidence.url : null);
  const photoFileName =
    matchedPhoto?.fileName ??
    (activeEvidence?.type === 'photo' ? activeEvidence.fileName : '');
  const photoCaption =
    matchedPhoto?.caption ??
    (activeEvidence?.type === 'photo' ? activeEvidence.visualSummary : '');

  const citedSegmentIndex =
    activeEvidence?.type === 'transcript' ? activeEvidence.segmentIndex : null;

  const showPhotoPane = activeEvidence?.type === 'photo' && Boolean(photoUrl);
  const showNotePane =
    activeEvidence?.type === 'voice_note' || activeEvidence?.type === 'email';
  const showTranscriptPane = Boolean(transcript);
  const isSplitView = (showPhotoPane || showNotePane) && showTranscriptPane;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="evidence-modal-title"
      data-testid="evidence-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
    >
      {/* Backdrop */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs"
      />

      {/* Modal Container */}
      <div className="relative z-10 flex max-h-[90dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-reonic-navy px-4 py-3 text-white sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            {activeEvidence?.type === 'photo' ? (
              <ImageIcon
                className="h-5 w-5 shrink-0 text-reonic-pv"
                aria-hidden="true"
              />
            ) : activeEvidence?.type === 'transcript' ? (
              <MessageSquareQuote
                className="h-5 w-5 shrink-0 text-reonic-pv"
                aria-hidden="true"
              />
            ) : (
              <FileText
                className="h-5 w-5 shrink-0 text-reonic-pv"
                aria-hidden="true"
              />
            )}
            <div className="min-w-0">
              <h2
                id="evidence-modal-title"
                className="truncate text-sm font-semibold sm:text-base"
              >
                {activeEvidence?.type === 'photo'
                  ? `Photo Evidence · ${photoFileName}`
                  : activeEvidence?.type === 'transcript'
                    ? `Transcript Evidence · ${formatTimeSeconds(activeEvidence.timeSeconds)}`
                    : activeEvidence?.type === 'voice_note'
                      ? 'Voice Note Evidence'
                      : activeEvidence?.type === 'email'
                        ? 'Homeowner Email Evidence'
                        : 'Evidence Inspector'}
              </h2>
              {transcript && (
                <p className="truncate text-xs text-slate-300">
                  {transcript.meetingName}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close evidence modal"
            className="rounded-lg p-1.5 text-slate-200 hover:bg-white/10 hover:text-white transition"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        {/* Body */}
        <div
          className={`flex-1 overflow-y-auto p-4 sm:p-6 ${
            isSplitView
              ? 'grid grid-cols-1 gap-5 lg:grid-cols-12'
              : 'flex flex-col gap-5'
          }`}
        >
          {/* Zoomed Photo Preview Pane */}
          {showPhotoPane && photoUrl && (
            <section
              aria-label="Photo evidence details"
              className={`flex flex-col gap-4 ${
                isSplitView ? 'lg:col-span-7' : 'w-full'
              }`}
            >
              <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                <div
                  className={`${
                    isZoomed
                      ? 'max-h-[60vh] overflow-auto'
                      : 'flex max-h-[45vh] items-center justify-center overflow-hidden'
                  }`}
                >
                  <img
                    src={photoUrl}
                    alt={photoCaption || photoFileName}
                    className={
                      isZoomed
                        ? 'min-w-[140%] cursor-zoom-out object-contain'
                        : 'max-h-[45vh] w-full cursor-zoom-in object-contain'
                    }
                    onClick={() => setIsZoomed((prev) => !prev)}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setIsZoomed((prev) => !prev)}
                  aria-label={isZoomed ? 'Zoom out photo' : 'Zoom in photo'}
                  className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-900/85 px-2.5 py-1.5 text-xs font-medium text-white ring-1 ring-white/20 hover:bg-slate-900 transition"
                >
                  {isZoomed ? (
                    <>
                      <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                      Fit
                    </>
                  ) : (
                    <>
                      <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                      Zoom
                    </>
                  )}
                </button>
              </div>

              {/* Caption & Category */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-reonic-navy">
                    Visual Assessment
                  </span>
                  {matchedPhoto?.detectedCategory && (
                    <span className="rounded-full bg-reonic-cobalt/10 px-2.5 py-0.5 text-xs font-semibold text-reonic-cobalt">
                      {formatCamelOrSnakeLabel(matchedPhoto.detectedCategory)}
                    </span>
                  )}
                </div>
                {photoCaption && (
                  <p className="mt-2 text-xs leading-relaxed text-slate-700">
                    {photoCaption}
                  </p>
                )}

                {/* Quality Report Badges */}
                {matchedPhoto && (
                  <div className="mt-3 border-t border-slate-200/80 pt-3">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Photo Quality Report
                    </h3>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          matchedPhoto.quality.noReflections
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {matchedPhoto.quality.noReflections ? (
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        )}
                        No Reflections
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          matchedPhoto.quality.correctBrightness
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {matchedPhoto.quality.correctBrightness ? (
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        )}
                        Correct Brightness
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          matchedPhoto.quality.noFingersOrObstructions
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {matchedPhoto.quality.noFingersOrObstructions ? (
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        )}
                        No Obstructions
                      </span>

                      {matchedPhoto.quality.issues.map((issue) => (
                        <span
                          key={issue}
                          className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800"
                        >
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          {formatHumanTag(issue)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Extracted Facts Key-Value List */}
                {matchedPhoto &&
                  Object.keys(matchedPhoto.extractedFacts).length > 0 && (
                    <div className="mt-3 border-t border-slate-200/80 pt-3">
                      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Extracted Visual Facts
                      </h3>
                      <dl className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {Object.entries(matchedPhoto.extractedFacts).map(
                          ([key, value]) => (
                            <div
                              key={key}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                            >
                              <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                                {formatFactKey(key)}
                              </dt>
                              <dd className="mt-0.5 text-xs font-semibold text-slate-900">
                                {formatFactValue(value)}
                              </dd>
                            </div>
                          ),
                        )}
                      </dl>
                    </div>
                  )}
              </div>
            </section>
          )}

          {/* Voice Note / Email Quote Pane */}
          {showNotePane &&
            (activeEvidence?.type === 'voice_note' ||
              activeEvidence?.type === 'email') && (
              <section
                aria-label="Supplemental note evidence"
                className={`rounded-xl border border-amber-200 bg-reonic-callout p-4 ${
                  isSplitView ? 'lg:col-span-7' : 'w-full'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-reonic-navy">
                  <span>
                    {activeEvidence.type === 'voice_note'
                      ? 'Consultant Voice Note'
                      : 'Homeowner Follow-Up Email'}
                  </span>
                  <span className="font-mono text-[11px] text-slate-600">
                    {activeEvidence.createdAt}
                  </span>
                </div>
                <blockquote className="mt-3 rounded-lg border border-amber-200/80 bg-white p-3 text-sm leading-relaxed text-slate-800">
                  &ldquo;{activeEvidence.quote}&rdquo;
                </blockquote>
              </section>
            )}

          {/* Scrollable MeetingTranscript Timeline */}
          {showTranscriptPane && transcript && (
            <section
              aria-label="Meeting transcript timeline"
              className={`flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 ${
                isSplitView ? 'lg:col-span-5' : 'w-full'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <Clock
                    className="h-4 w-4 shrink-0 text-reonic-cobalt"
                    aria-hidden="true"
                  />
                  <h3 className="truncate text-xs font-semibold text-reonic-navy">
                    Transcript Timeline
                  </h3>
                  <span className="shrink-0 text-[11px] text-slate-500">
                    ({transcript.segments.length})
                  </span>
                </div>

                {relevantTranscriptRefs.length === 1 && (
                  <button
                    type="button"
                    data-testid="jump-to-relevant-transcript-btn"
                    onClick={() =>
                      scrollToSegment(relevantTranscriptRefs[0].segmentIndex)
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 transition hover:bg-teal-100"
                  >
                    <Crosshair className="h-3 w-3" aria-hidden="true" />
                    Jump to{' '}
                    {formatTimeSeconds(relevantTranscriptRefs[0].timeSeconds)}
                  </button>
                )}

                {relevantTranscriptRefs.length > 1 && (
                  <div className="relative">
                    <button
                      type="button"
                      data-testid="relevant-transcript-dropdown-trigger"
                      aria-expanded={isJumpMenuOpen}
                      aria-haspopup="menu"
                      onClick={() => setIsJumpMenuOpen((prev) => !prev)}
                      className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 transition hover:bg-teal-100"
                    >
                      <Crosshair className="h-3 w-3" aria-hidden="true" />
                      <span>
                        Relevant ({relevantTranscriptRefs.length})
                      </span>
                      <ChevronDown
                        className={`h-3 w-3 transition-transform ${
                          isJumpMenuOpen ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    {isJumpMenuOpen && (
                      <div
                        role="menu"
                        data-testid="relevant-transcript-dropdown-menu"
                        className="absolute right-0 z-30 mt-1.5 w-64 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
                      >
                        <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                          Jump to relevant mention
                        </p>
                        {relevantTranscriptRefs.map((ref) => {
                          const isCurrent =
                            focusedSegmentIndex === ref.segmentIndex;
                          return (
                            <button
                              key={`jump-${ref.segmentIndex}`}
                              type="button"
                              role="menuitem"
                              data-testid={`jump-relevant-segment-${ref.segmentIndex}`}
                              onClick={() => scrollToSegment(ref.segmentIndex)}
                              className={`flex w-full flex-col items-start gap-0.5 rounded-lg px-2.5 py-1.5 text-left transition ${
                                isCurrent
                                  ? 'bg-amber-50 text-amber-950'
                                  : 'text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 text-[11px] font-semibold">
                                <span className="font-mono text-reonic-cobalt">
                                  {formatTimeSeconds(ref.timeSeconds)}
                                </span>
                                <span>{ref.speaker}</span>
                              </span>
                              <span className="line-clamp-2 text-[11px] text-slate-500">
                                {ref.quote}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <ol className="max-h-[55vh] space-y-2 overflow-y-auto p-3">
                {transcript.segments.map((segment, index) => {
                  const isFocused =
                    focusedSegmentIndex === index ||
                    (focusedSegmentIndex === null &&
                      citedSegmentIndex === index);
                  const isRelevant = relevantIndexSet.has(index);
                  return (
                    <li
                      key={`${segment.timeSeconds}-${index}`}
                      ref={(el) => {
                        segmentRefs.current[index] = el;
                      }}
                      data-testid={`transcript-segment-${index}`}
                      data-highlighted={
                        isFocused || isRelevant ? 'true' : 'false'
                      }
                      aria-current={isFocused ? 'true' : undefined}
                      className={`rounded-lg border p-3 transition ${
                        isFocused
                          ? 'border-amber-400 bg-reonic-callout ring-2 ring-amber-300/70 shadow-xs'
                          : isRelevant
                            ? 'border-teal-300 bg-teal-50/40 ring-1 ring-teal-200/70'
                            : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-reonic-navy/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-reonic-navy">
                            {formatTimeSeconds(segment.timeSeconds)}
                          </span>
                          <span className="text-xs font-semibold text-slate-800">
                            {segment.speaker}
                          </span>
                        </div>
                        {isFocused ? (
                          <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                            {citedSegmentIndex === index ? 'Cited' : 'Relevant'}
                          </span>
                        ) : isRelevant ? (
                          <span className="rounded-full bg-teal-600 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                            Relevant
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                        {segment.text}
                      </p>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}

          {/* Empty State */}
          {!showPhotoPane && !showNotePane && !showTranscriptPane && (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 py-10 text-center">
              <FileText
                className="h-8 w-8 text-slate-400"
                aria-hidden="true"
              />
              <p className="mt-2 text-sm font-medium text-slate-700">
                No evidence selected
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Select a photo or transcript citation from the checklist or
                flags panel to inspect source details.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default EvidenceModal;
