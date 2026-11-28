import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Camera,
  CheckCircle2,
  CircleDashed,
  FileText,
  Image as ImageIcon,
  Lock,
  MessageSquareQuote,
  Pencil,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type {
  CheckboxItem,
  ChecklistItem,
  FreetextItem,
  ImageItem,
  RadioItem,
  SignatureItem,
} from '../../types/checklist.types';
import type {
  ConflictOption,
  EvidenceRef,
  ItemResult,
  ItemStatus,
  ItemValue,
  PhotoAsset,
} from '../../types/visit.types';
import { ImageSlotDropzone } from './ImageSlotDropzone';
import type { ImageSlotTarget } from './ImageSlotDropzone';
import { formatCamelOrSnakeLabel } from '../../utils/formatters';

export type ItemUpdateOptions = {
  resolveConflict?: boolean;
  status?: ItemStatus;
  note?: string | null;
};

export type ItemCardProps = {
  item: ChecklistItem;
  result?: ItemResult;
  photos?: PhotoAsset[];
  highlighted?: boolean;
  getThumbnailUrl?: (photo: PhotoAsset) => string;
  onUpdateItem?: (
    itemId: string,
    value: ItemValue,
    options?: ItemUpdateOptions,
  ) => void;
  onResolveConflict?: (
    itemId: string,
    value: ItemValue,
    resolveConflict: boolean,
  ) => void;
  onInspectEvidence?: (evidence: EvidenceRef) => void;
  onInspectPhoto?: (photo: PhotoAsset) => void;
  onUploadPhotoToSlot?: (files: File[], target: ImageSlotTarget) => void;
};

function formatTimeSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function cleanDescriptionText(raw: string): string {
  return raw
    .replace(/<\/?mark>/gi, '')
    .replace(/\*\*/g, '')
    .trim();
}

function formatEvidenceChipLabel(evidence: EvidenceRef): string {
  if (evidence.type === 'photo') {
    return `Photo: ${evidence.fileName}`;
  }
  if (evidence.type === 'transcript') {
    return `Transcript @ ${formatTimeSeconds(evidence.timeSeconds)}`;
  }
  return evidence.type === 'voice_note' ? 'Voice Note' : 'Email';
}

function normalizeConflictValue(raw: unknown): ItemValue {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (typeof raw === 'string') {
    return raw;
  }
  if (typeof raw === 'number' || typeof raw === 'boolean') {
    return String(raw);
  }
  if (Array.isArray(raw)) {
    return raw.map((entry) => String(entry));
  }
  if (typeof raw === 'object') {
    const record: Record<string, string[]> = {};
    for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
      if (Array.isArray(val)) {
        record[key] = val.map((entry) => String(entry));
      } else if (val !== null && val !== undefined) {
        record[key] = [String(val)];
      }
    }
    return record;
  }
  return null;
}

function getEffectiveStatus(item: ChecklistItem, result?: ItemResult): ItemStatus {
  if (item.type === 'Signature') {
    return result?.status === 'filled' ? 'filled' : 'needs_human';
  }
  return result?.status ?? 'missing';
}

function renderStatusBadge(status: ItemStatus) {
  switch (status) {
    case 'filled':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          Filled
        </span>
      );
    case 'conflict':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">
          <AlertOctagon className="h-3 w-3" aria-hidden="true" />
          Conflict
        </span>
      );
    case 'needs_human':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
          <Lock className="h-3 w-3" aria-hidden="true" />
          Needs Human
        </span>
      );
    case 'missing':
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
          <CircleDashed className="h-3 w-3" aria-hidden="true" />
          Missing
        </span>
      );
  }
}

function RadioItemControl({
  item,
  value,
  onChange,
}: {
  item: RadioItem;
  value: ItemValue;
  onChange: (next: string | null) => void;
}) {
  const selectedId = typeof value === 'string' ? value : '';

  if (item.isDropdown) {
    return (
      <select
        aria-label={item.title}
        value={selectedId}
        onChange={(event) => onChange(event.target.value || null)}
        className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs transition focus:border-reonic-cobalt focus:outline-none focus:ring-2 focus:ring-reonic-cobalt/30"
      >
        <option value="">Select an option…</option>
        {item.parts.map((part) => (
          <option key={part.id} value={part.id}>
            {part.text}
          </option>
        ))}
      </select>
    );
  }

  return (
    <div
      role="radiogroup"
      aria-label={item.title}
      className="flex flex-wrap gap-2"
    >
      {item.parts.map((part) => {
        const isSelected = selectedId === part.id;
        return (
          <button
            key={part.id}
            type="button"
            role="radio"
            aria-checked={isSelected}
            onClick={() => onChange(part.id)}
            className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3.5 py-2 text-left text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-reonic-cobalt/40 ${
              isSelected
                ? 'border-reonic-cobalt bg-reonic-navy text-white shadow-xs'
                : 'border-slate-300 bg-white text-slate-800 hover:border-reonic-cobalt/60 hover:bg-slate-50'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-3.5 w-3.5 shrink-0 rounded-full border ${
                isSelected
                  ? 'border-white bg-reonic-pv ring-2 ring-reonic-navy'
                  : 'border-slate-400 bg-white'
              }`}
            />
            <span>{part.text}</span>
          </button>
        );
      })}
    </div>
  );
}

function CheckboxItemControl({
  item,
  value,
  onChange,
}: {
  item: CheckboxItem;
  value: ItemValue;
  onChange: (next: string[]) => void;
}) {
  const checkedIds = Array.isArray(value) ? value : [];

  const handleToggle = (partId: string) => {
    const exists = checkedIds.includes(partId);
    const next = exists
      ? checkedIds.filter((id) => id !== partId)
      : [...checkedIds, partId];
    onChange(next);
  };

  return (
    <div className="space-y-2">
      {item.parts.map((part) => {
        const isChecked = checkedIds.includes(part.id);
        return (
          <label
            key={part.id}
            className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-xs transition ${
              isChecked
                ? 'border-reonic-cobalt/60 bg-reonic-navy/5 text-slate-900'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
            }`}
          >
            <input
              type="checkbox"
              checked={isChecked}
              onChange={() => handleToggle(part.id)}
              className="h-4 w-4 rounded border-slate-300 text-reonic-cobalt focus:ring-reonic-cobalt"
            />
            <span className="flex-1 font-medium">{part.text}</span>
            {part.required && (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                Required
              </span>
            )}
          </label>
        );
      })}
    </div>
  );
}

function FreetextItemControl({
  item,
  value,
  onChange,
}: {
  item: FreetextItem;
  value: ItemValue;
  onChange: (next: string) => void;
}) {
  const textValue = typeof value === 'string' ? value : '';
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const resizeTextarea = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) {
      return;
    }
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, 72)}px`;
  }, []);

  useLayoutEffect(() => {
    if (!item.isSingleLine) {
      resizeTextarea(textareaRef.current);
    }
  }, [item.isSingleLine, resizeTextarea, textValue]);

  if (item.isSingleLine) {
    return (
      <input
        type="text"
        aria-label={item.title}
        value={textValue}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Enter value…"
        className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs transition focus:border-reonic-cobalt focus:outline-none focus:ring-2 focus:ring-reonic-cobalt/30"
      />
    );
  }

  return (
    <textarea
      ref={textareaRef}
      aria-label={item.title}
      rows={Math.max(2, item.rows || 3)}
      value={textValue}
      onChange={(event) => {
        resizeTextarea(event.currentTarget);
        onChange(event.target.value);
      }}
      placeholder="Add site notes…"
      className="min-h-[72px] w-full resize-none overflow-hidden rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm leading-relaxed text-slate-900 shadow-2xs transition focus:border-reonic-cobalt focus:outline-none focus:ring-2 focus:ring-reonic-cobalt/30"
    />
  );
}

function ImageItemControl({
  item,
  value,
  photos,
  getThumbnailUrl,
  onInspectPhoto,
  onUploadPhotoToSlot,
}: {
  item: ImageItem;
  value: ItemValue;
  photos: PhotoAsset[];
  getThumbnailUrl?: (photo: PhotoAsset) => string;
  onInspectPhoto?: (photo: PhotoAsset) => void;
  onUploadPhotoToSlot?: (files: File[], target: ImageSlotTarget) => void;
}) {
  const slotMap: Record<string, string[]> =
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? value
      : {};

  return (
    <div className="space-y-2.5">
      {item.parts.map((part) => (
        <ImageSlotDropzone
          key={part.id}
          itemId={item.id}
          part={part}
          assignedPhotoIds={slotMap[part.id] ?? []}
          photos={photos}
          getThumbnailUrl={getThumbnailUrl}
          onInspectPhoto={onInspectPhoto}
          onUploadFiles={onUploadPhotoToSlot}
        />
      ))}
    </div>
  );
}

function SignatureItemBanner({ item }: { item: SignatureItem }) {
  return (
    <div
      data-testid={`signature-safeguard-${item.id}`}
      className="flex flex-col gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 p-3 text-xs text-indigo-950"
    >
      <div className="flex items-center gap-2 font-semibold">
        <Lock className="h-4 w-4 shrink-0 text-indigo-700" aria-hidden="true" />
        <span>Human signature required — never AI-filled</span>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-indigo-800">
        <span className="rounded bg-white/80 px-2 py-0.5 font-medium ring-1 ring-indigo-200">
          Signer: {formatCamelOrSnakeLabel(item.signingPersonType)}
        </span>
        {item.locksSegment && (
          <span className="rounded bg-white/80 px-2 py-0.5 font-medium ring-1 ring-indigo-200">
            Locks segment on sign-off
          </span>
        )}
      </div>
    </div>
  );
}

export function ItemCard({
  item,
  result,
  photos = [],
  highlighted = false,
  getThumbnailUrl,
  onUpdateItem,
  onResolveConflict,
  onInspectEvidence,
  onInspectPhoto,
  onUploadPhotoToSlot,
}: ItemCardProps) {
  const [showCustomConflictEditor, setShowCustomConflictEditor] = useState(false);

  // Display-only items: Title & Description
  if (item.type === 'Title') {
    return (
      <div
        id={`checklist-item-${item.id}`}
        data-testid={`item-card-${item.id}`}
        data-item-type="Title"
        className="border-b border-slate-200 pb-1.5 pt-2"
      >
        <h4 className="text-xs font-bold uppercase tracking-wider text-reonic-navy">
          {item.title}
        </h4>
      </div>
    );
  }

  if (item.type === 'Description') {
    const cleaned = cleanDescriptionText(item.description);
    return (
      <div
        id={`checklist-item-${item.id}`}
        data-testid={`item-card-${item.id}`}
        data-item-type="Description"
        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700"
      >
        {item.title && (
          <p className="font-semibold text-slate-900">{item.title}</p>
        )}
        {cleaned && (
          <p className={item.title ? 'mt-1 leading-relaxed' : 'leading-relaxed'}>
            {cleaned}
          </p>
        )}
      </div>
    );
  }

  // Other Reonic display-only installation widgets
  if (
    item.type === 'PlannedLayout' ||
    item.type === 'Datasheets' ||
    item.type === 'ComponentList' ||
    item.type === 'CircuitPlan'
  ) {
    return (
      <div
        id={`checklist-item-${item.id}`}
        data-testid={`item-card-${item.id}`}
        data-item-type={item.type}
        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700"
      >
        <span className="font-semibold text-slate-900">{item.title}</span>
        <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-medium text-slate-600">
          {formatCamelOrSnakeLabel(item.type)}
        </span>
      </div>
    );
  }

  const effectiveStatus = getEffectiveStatus(item, result);
  const currentValue: ItemValue = result?.value ?? null;
  const cleanedDescription = cleanDescriptionText(item.description);
  const isConflict =
    effectiveStatus === 'conflict' &&
    Boolean(result && result.conflictOptions.length > 0);
  const confidencePercent =
    result?.confidence !== null && result?.confidence !== undefined
      ? Math.round(result.confidence * 100)
      : null;

  const isRequired =
    item.type === 'Radio' ||
    item.type === 'Freetext' ||
    item.type === 'Signature'
      ? item.required
      : item.parts.some((part) => part.required);

  const handleSelectConflictOption = (option: ConflictOption) => {
    const normalized = normalizeConflictValue(option.value);
    if (onResolveConflict) {
      onResolveConflict(item.id, normalized, true);
      return;
    }
    onUpdateItem?.(item.id, normalized, {
      resolveConflict: true,
      status: 'filled',
    });
  };

  const borderClass = highlighted
    ? 'border-reonic-cobalt ring-2 ring-reonic-cobalt/40 bg-reonic-callout/30'
    : effectiveStatus === 'conflict'
      ? 'border-red-300 bg-red-50/20'
      : 'border-slate-200 bg-white';

  return (
    <article
      id={`checklist-item-${item.id}`}
      data-testid={`item-card-${item.id}`}
      data-item-type={item.type}
      data-item-status={effectiveStatus}
      data-highlighted={highlighted ? 'true' : undefined}
      className={`rounded-xl border p-3.5 shadow-2xs transition ${borderClass}`}
    >
      {/* Header Row: Title + Badges */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-semibold text-slate-900">
            {item.title}
            {isRequired && (
              <span className="ml-1 text-red-600" aria-label="required">
                *
              </span>
            )}
          </h4>
          {cleanedDescription && (
            <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
              {cleanedDescription}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {renderStatusBadge(effectiveStatus)}

          {confidencePercent !== null && item.type !== 'Signature' && (
            <span
              data-testid={`confidence-pill-${item.id}`}
              className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
            >
              <Sparkles className="h-3 w-3 text-reonic-cobalt" aria-hidden="true" />
              {confidencePercent}%
            </span>
          )}

          {result?.userOverridden && (
            <span
              data-testid={`user-overridden-${item.id}`}
              className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900"
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
              User Override
            </span>
          )}
        </div>
      </div>

      {/* 1-Tap Cross-Modal Conflict Picker */}
      {isConflict && result && (
        <div
          data-testid={`conflict-picker-${item.id}`}
          className="mt-3 rounded-lg border border-red-200 bg-reonic-callout p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-red-900">
              <ShieldAlert className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>Conflict Detected — Resolve in 1 Tap</span>
            </div>
            <button
              type="button"
              onClick={() => setShowCustomConflictEditor((prev) => !prev)}
              className="inline-flex min-h-9 items-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 hover:border-reonic-cobalt hover:text-reonic-cobalt"
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
              {showCustomConflictEditor ? 'Hide custom edit' : 'Custom edit'}
            </button>
          </div>

          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {result.conflictOptions.map((option, idx) => (
              <button
                key={`${item.id}-conflict-opt-${idx}`}
                type="button"
                data-testid={`conflict-option-${item.id}-${idx}`}
                onClick={() => handleSelectConflictOption(option)}
                className="flex min-h-11 flex-col items-start gap-1 rounded-lg border border-slate-200 bg-white p-2.5 text-left shadow-2xs transition hover:border-reonic-cobalt hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-reonic-cobalt/40"
              >
                <span className="inline-flex items-center gap-1 rounded-full bg-reonic-navy/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-reonic-navy">
                  {option.source === 'photo' ? (
                    <Camera className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <MessageSquareQuote className="h-3 w-3" aria-hidden="true" />
                  )}
                  {option.source === 'photo'
                    ? 'Photo Evidence'
                    : 'Spoken Statement'}
                </span>
                <span className="text-xs font-semibold text-slate-900">
                  {option.label}
                </span>
                {option.summary && (
                  <span className="text-[11px] leading-snug text-slate-600">
                    {option.summary}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Item Input / Control Body */}
      <div className="mt-3">
        {item.type === 'Signature' ? (
          <SignatureItemBanner item={item} />
        ) : (!isConflict || showCustomConflictEditor) && item.type === 'Radio' ? (
          <RadioItemControl
            item={item}
            value={currentValue}
            onChange={(next) =>
              onUpdateItem?.(item.id, next, {
                status: next ? 'filled' : 'missing',
                resolveConflict: isConflict ? true : undefined,
              })
            }
          />
        ) : (!isConflict || showCustomConflictEditor) &&
          item.type === 'Checkbox' ? (
          <CheckboxItemControl
            item={item}
            value={currentValue}
            onChange={(next) =>
              onUpdateItem?.(item.id, next, {
                status: next.length > 0 ? 'filled' : 'missing',
                resolveConflict: isConflict ? true : undefined,
              })
            }
          />
        ) : (!isConflict || showCustomConflictEditor) &&
          item.type === 'Freetext' ? (
          <FreetextItemControl
            item={item}
            value={currentValue}
            onChange={(next) =>
              onUpdateItem?.(item.id, next, {
                status: next.trim().length > 0 ? 'filled' : 'missing',
                resolveConflict: isConflict ? true : undefined,
              })
            }
          />
        ) : item.type === 'Image' ? (
          <ImageItemControl
            item={item}
            value={currentValue}
            photos={photos}
            getThumbnailUrl={getThumbnailUrl}
            onInspectPhoto={onInspectPhoto}
            onUploadPhotoToSlot={onUploadPhotoToSlot}
          />
        ) : null}
      </div>

      {/* AI / Consultant Note */}
      {result?.note && (
        <p className="mt-2.5 flex items-start gap-1.5 rounded-md bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700">
          <AlertTriangle
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600"
            aria-hidden="true"
          />
          <span>{result.note}</span>
        </p>
      )}

      {/* Clickable Grounded Evidence Chips */}
      {result && result.evidence.length > 0 && (
        <div
          aria-label="Evidence sources"
          className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5"
        >
          {result.evidence.map((ev, index) => (
            <button
              key={`${item.id}-evidence-${index}`}
              type="button"
              onClick={() => onInspectEvidence?.(ev)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-reonic-cobalt hover:bg-white hover:text-reonic-cobalt"
            >
              {ev.type === 'photo' ? (
                <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
              ) : ev.type === 'transcript' ? (
                <MessageSquareQuote className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{formatEvidenceChipLabel(ev)}</span>
            </button>
          ))}
        </div>
      )}
    </article>
  );
}

export default ItemCard;
