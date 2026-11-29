import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  Image as ImageIcon,
  Upload,
} from 'lucide-react';
import type { ImagePart } from '../../types/checklist.types';
import type { PhotoAsset } from '../../types/visit.types';
import { formatHumanTag } from '../../utils/formatters';
import { isLiveCameraSupported } from '../../utils/camera';
import CameraCaptureModal from '../upload/CameraCaptureModal';

export type ImageSlotTarget = {
  itemId: string;
  partId: string;
};

export type ImageSlotDropzoneProps = {
  itemId: string;
  part: ImagePart;
  assignedPhotoIds: string[];
  photos: PhotoAsset[];
  getThumbnailUrl?: (photo: PhotoAsset) => string;
  onInspectPhoto?: (photo: PhotoAsset) => void;
  onUploadFiles?: (files: File[], target: ImageSlotTarget) => void;
  disabled?: boolean;
};

function getQualityIssues(photo: PhotoAsset): string[] {
  const issues = new Set<string>();
  for (const issue of photo.quality.issues) {
    const trimmed = issue.trim();
    if (trimmed) {
      issues.add(trimmed);
    }
  }
  if (!photo.quality.noFingersOrObstructions && issues.size === 0) {
    issues.add('fingers_in_frame');
  }
  if (!photo.quality.noReflections && issues.size === 0) {
    issues.add('glare');
  }
  if (!photo.quality.correctBrightness && issues.size === 0) {
    issues.add('poor_lighting');
  }
  return Array.from(issues);
}

function getAcceptAttribute(allowedType: ImagePart['allowedAttachmentType']): string {
  switch (allowedType) {
    case 'Pdf':
      return 'application/pdf';
    case 'Video':
      return 'video/*';
    case 'Both':
      return 'image/*,application/pdf';
    case 'All':
      return 'image/*,application/pdf,video/*';
    case 'Image':
    default:
      return 'image/*';
  }
}

export function ImageSlotDropzone({
  itemId,
  part,
  assignedPhotoIds,
  photos,
  getThumbnailUrl,
  onInspectPhoto,
  onUploadFiles,
  disabled = false,
}: ImageSlotDropzoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const resolvedPhotos = useMemo(() => {
    const photoMap = new Map<string, PhotoAsset>();
    for (const photo of photos) {
      photoMap.set(photo.photoId, photo);
    }

    const ordered: PhotoAsset[] = [];
    const seen = new Set<string>();

    for (const photoId of assignedPhotoIds) {
      const match = photoMap.get(photoId);
      if (match && !seen.has(match.photoId)) {
        seen.add(match.photoId);
        ordered.push(match);
      }
    }

    for (const photo of photos) {
      if (seen.has(photo.photoId)) {
        continue;
      }
      const isAssignedToPart = photo.assignedSlots.some(
        (slot) => slot.itemId === itemId && slot.partId === part.id,
      );
      if (isAssignedToPart) {
        seen.add(photo.photoId);
        ordered.push(photo);
      }
    }

    return ordered;
  }, [assignedPhotoIds, itemId, part.id, photos]);

  const count = resolvedPhotos.length;
  const isAtCapacity = count >= part.maxAttachments;
  const acceptAttr = getAcceptAttribute(part.allowedAttachmentType);

  const emitFiles = (fileList: FileList | null) => {
    if (disabled || !fileList || fileList.length === 0) {
      return;
    }
    const files = Array.from(fileList);
    if (files.length > 0) {
      onUploadFiles?.(files, { itemId, partId: part.id });
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    emitFiles(event.target.files);
    event.target.value = '';
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!disabled) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    emitFiles(event.dataTransfer.files);
  };

  const inputId = `slot-upload-${itemId}-${part.id}`;
  const cameraInputId = `slot-camera-${itemId}-${part.id}`;
  const supportsCameraCapture =
    part.allowedAttachmentType !== 'Pdf' && part.allowedAttachmentType !== 'Video';

  return (
    <div
      data-testid={`image-slot-${part.id}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`rounded-lg border p-3 transition ${
        isDragging
          ? 'border-reonic-cobalt bg-reonic-callout/50 ring-2 ring-reonic-cobalt/30'
          : 'border-slate-200 bg-slate-50/70'
      }`}
    >
      {/* Slot Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <ImageIcon
              className="h-3.5 w-3.5 shrink-0 text-reonic-cobalt"
              aria-hidden="true"
            />
            <span className="text-xs font-semibold text-slate-900">
              {part.title}
            </span>
            {part.required && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                Required
              </span>
            )}
          </div>
          {part.description && (
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
              {part.description}
            </p>
          )}
        </div>

        <span
          data-testid={`image-slot-count-${part.id}`}
          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            count > 0
              ? 'bg-emerald-100 text-emerald-800'
              : 'bg-slate-200/80 text-slate-700'
          }`}
        >
          {count} / {part.maxAttachments}
        </span>
      </div>

      {/* Sorted Photo Thumbnails */}
      {resolvedPhotos.length > 0 && (
        <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {resolvedPhotos.map((photo) => {
            const qualityIssues = getQualityIssues(photo);
            const thumbnailSrc = getThumbnailUrl
              ? getThumbnailUrl(photo)
              : photo.url;

            return (
              <button
                key={photo.photoId}
                type="button"
                onClick={() => onInspectPhoto?.(photo)}
                data-testid={`slot-photo-${part.id}-${photo.photoId}`}
                aria-label={`Inspect photo ${photo.fileName}`}
                className="group flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white text-left transition hover:border-reonic-cobalt hover:shadow-xs focus:outline-none focus:ring-2 focus:ring-reonic-cobalt/40"
              >
                <div className="relative aspect-4/3 w-full overflow-hidden bg-slate-200">
                  <img
                    src={thumbnailSrc}
                    alt={photo.caption || photo.fileName}
                    className="h-full w-full object-cover transition group-hover:scale-105"
                  />
                  {qualityIssues.length > 0 && (
                    <span
                      data-testid={`slot-photo-warning-${photo.photoId}`}
                      className="absolute right-1.5 top-1.5 inline-flex items-center gap-0.5 rounded bg-amber-600/95 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-xs"
                    >
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      Quality
                    </span>
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-1 p-1.5">
                  <span className="truncate text-[11px] font-medium text-slate-800">
                    {photo.fileName}
                  </span>
                  {qualityIssues.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {qualityIssues.map((issue) => (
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

      {/* Tap / Camera / Drag-and-Drop Upload Control */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2">
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <Upload className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
          <span>
            {isAtCapacity
              ? 'Maximum attachments reached'
              : 'Tap to capture or drop photo here'}
          </span>
        </div>

        <input
          ref={inputRef}
          id={inputId}
          data-testid={`image-slot-input-${part.id}`}
          type="file"
          accept={acceptAttr}
          multiple={part.maxAttachments > 1}
          disabled={disabled || isAtCapacity}
          onChange={handleFileChange}
          className="sr-only"
        />

        {supportsCameraCapture && (
          <input
            ref={cameraInputRef}
            id={cameraInputId}
            data-testid={`image-slot-camera-input-${part.id}`}
            type="file"
            accept="image/*"
            capture="environment"
            disabled={disabled || isAtCapacity}
            onChange={handleFileChange}
            className="sr-only"
          />
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {supportsCameraCapture && (
            <button
              type="button"
              disabled={disabled || isAtCapacity}
              onClick={() => {
                if (isLiveCameraSupported()) {
                  setIsCameraModalOpen(true);
                } else {
                  cameraInputRef.current?.click();
                }
              }}
              aria-label={`Take camera photo for ${part.title}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#0D9488] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#0F766E] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              <span>Camera</span>
            </button>
          )}

          <button
            type="button"
            disabled={disabled || isAtCapacity}
            onClick={() => inputRef.current?.click()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-reonic-navy px-3 py-2 text-xs font-medium text-white transition hover:bg-reonic-cobalt disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>Add Photo</span>
          </button>
        </div>
      </div>

      {supportsCameraCapture && (
        <CameraCaptureModal
          isOpen={isCameraModalOpen}
          title={`Camera — ${part.title}`}
          onClose={() => setIsCameraModalOpen(false)}
          onCapture={(file) => {
            if (!disabled && !isAtCapacity) {
              onUploadFiles?.([file], { itemId, partId: part.id });
            }
          }}
          onFallbackFilePicker={() => cameraInputRef.current?.click()}
        />
      )}
    </div>
  );
}

export default ImageSlotDropzone;
