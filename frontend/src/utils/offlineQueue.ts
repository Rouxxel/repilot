import type { ImageSlotTarget } from '../components/checklist/ImageSlotDropzone';

export type QueuedPhotoCapture = {
  id: string;
  kind: 'photo';
  visitId: string;
  createdAt: string;
  label: string;
  files: File[];
  slotTarget?: ImageSlotTarget;
};

export type QueuedVoiceNoteCapture = {
  id: string;
  kind: 'voice_note';
  visitId: string;
  createdAt: string;
  label: string;
  audio: Blob | File | null;
  fallbackText?: string;
};

export type QueuedCaptureItem = QueuedPhotoCapture | QueuedVoiceNoteCapture;

export type OfflineFlushHandlers = {
  onFlushPhoto: (item: QueuedPhotoCapture) => Promise<void>;
  onFlushVoiceNote: (item: QueuedVoiceNoteCapture) => Promise<void>;
};

export type OfflineFlushResult = {
  syncedCount: number;
  remaining: QueuedCaptureItem[];
  failedError: string | null;
};

let queueSequence = 0;

function nextQueueId(prefix: string): string {
  queueSequence += 1;
  return `${prefix}-${Date.now()}-${queueSequence}`;
}

export function enqueuePhotoCapture(
  queue: readonly QueuedCaptureItem[],
  params: {
    visitId: string;
    files: File[];
    slotTarget?: ImageSlotTarget;
    label?: string;
  },
): QueuedCaptureItem[] {
  if (params.files.length === 0) {
    return [...queue];
  }
  const defaultLabel =
    params.files.length === 1
      ? `Photo: ${params.files[0].name}`
      : `${params.files.length} site photos`;

  const entry: QueuedPhotoCapture = {
    id: nextQueueId('offline-photo'),
    kind: 'photo',
    visitId: params.visitId,
    createdAt: new Date().toISOString(),
    label: params.label ?? defaultLabel,
    files: [...params.files],
    slotTarget: params.slotTarget,
  };
  return [...queue, entry];
}

export function enqueueVoiceNoteCapture(
  queue: readonly QueuedCaptureItem[],
  params: {
    visitId: string;
    audio?: Blob | File | null;
    fallbackText?: string;
    label?: string;
  },
): QueuedCaptureItem[] {
  const trimmedFallback = params.fallbackText?.trim();
  const audio = params.audio ?? null;
  if (!audio && !trimmedFallback) {
    return [...queue];
  }
  const defaultLabel = trimmedFallback
    ? `Voice note: "${trimmedFallback.slice(0, 48)}"`
    : 'Recorded voice note';

  const entry: QueuedVoiceNoteCapture = {
    id: nextQueueId('offline-voice'),
    kind: 'voice_note',
    visitId: params.visitId,
    createdAt: new Date().toISOString(),
    label: params.label ?? defaultLabel,
    audio,
    fallbackText: trimmedFallback || undefined,
  };
  return [...queue, entry];
}

export function listQueuedCaptures(
  queue: readonly QueuedCaptureItem[],
  visitId?: string,
): QueuedCaptureItem[] {
  if (!visitId) {
    return [...queue];
  }
  return queue.filter((item) => item.visitId === visitId);
}

export function clearQueuedCaptures(
  queue: readonly QueuedCaptureItem[],
  visitId?: string,
): QueuedCaptureItem[] {
  if (!visitId) {
    return [];
  }
  return queue.filter((item) => item.visitId !== visitId);
}

export async function flushOfflineQueue(
  queue: readonly QueuedCaptureItem[],
  handlers: OfflineFlushHandlers,
): Promise<OfflineFlushResult> {
  let syncedCount = 0;
  const remaining: QueuedCaptureItem[] = [];
  let failedError: string | null = null;

  for (let index = 0; index < queue.length; index += 1) {
    const item = queue[index];
    try {
      if (item.kind === 'photo') {
        await handlers.onFlushPhoto(item);
      } else {
        await handlers.onFlushVoiceNote(item);
      }
      syncedCount += 1;
    } catch (err) {
      failedError =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : 'Failed to sync queued cellar capture.';
      remaining.push(...queue.slice(index));
      break;
    }
  }

  return { syncedCount, remaining, failedError };
}
