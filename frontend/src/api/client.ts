import type {
  BenchmarkCase,
  BenchmarkScorecard,
  CreateVisitRequest,
  FollowupDraftResponse,
  HealthStatusResponse,
  IngestMessageRequest,
  MeetingTranscript,
  PatchItemRequest,
  TelemetrySummaryResponse,
  VisitPresetSummary,
  VisitSession,
  VoiceNoteResponse,
} from '../types/visit.types';

type ViteImportMeta = ImportMeta & {
  readonly env?: Record<string, string | undefined>;
};

const rawBaseUrl = (import.meta as ViteImportMeta).env?.VITE_API_BASE_URL ?? '';

export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, '');

export class ApiError extends Error {
  public readonly status: number;
  public readonly statusText: string;
  public readonly detail: unknown;

  constructor(message: string, status: number, statusText: string, detail?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.statusText = statusText;
    this.detail = detail;
  }
}

function buildUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

function extractErrorMessage(payload: unknown, fallback: string): string {
  if (typeof payload === 'string' && payload.trim().length > 0) {
    return payload.trim();
  }
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    if (typeof record.detail === 'string' && record.detail.trim().length > 0) {
      return record.detail.trim();
    }
    if (typeof record.message === 'string' && record.message.trim().length > 0) {
      return record.message.trim();
    }
    if (Array.isArray(record.detail) && record.detail.length > 0) {
      return JSON.stringify(record.detail);
    }
  }
  return fallback;
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  const response = await fetch(buildUrl(path), {
    ...init,
    headers,
  });

  const rawBody = await response.text();
  let parsedBody: unknown = undefined;
  if (rawBody.length > 0) {
    try {
      parsedBody = JSON.parse(rawBody) as unknown;
    } catch {
      parsedBody = rawBody;
    }
  }

  if (!response.ok) {
    const fallbackMessage = `HTTP ${response.status} ${response.statusText}`.trim();
    throw new ApiError(
      extractErrorMessage(parsedBody, fallbackMessage),
      response.status,
      response.statusText,
      parsedBody,
    );
  }

  if (typeof parsedBody === 'string' || parsedBody === undefined) {
    throw new ApiError(
      `Expected JSON response from ${path}`,
      response.status,
      response.statusText,
      parsedBody,
    );
  }

  return parsedBody as T;
}

function normalizeTranscriptPayload(transcript: MeetingTranscript | string): MeetingTranscript {
  if (typeof transcript !== 'string') {
    return transcript;
  }

  const trimmed = transcript.trim();
  if (trimmed.startsWith('{')) {
    try {
      const candidate = JSON.parse(trimmed) as Partial<MeetingTranscript>;
      if (candidate && Array.isArray(candidate.segments)) {
        return {
          meetingName: typeof candidate.meetingName === 'string' ? candidate.meetingName : 'Site Visit',
          segments: candidate.segments,
        };
      }
    } catch {
      // Treat non-JSON text as raw conversation input below.
    }
  }

  return {
    meetingName: 'Site Visit',
    segments: trimmed.length > 0 ? [{ timeSeconds: 0, speaker: 'Speaker 1', text: trimmed }] : [],
  };
}

/** GET /health — Service health check, Render cold-start wake-up ping, and partner readiness flags. */
export async function fetchHealth(): Promise<HealthStatusResponse> {
  return requestJson<HealthStatusResponse>('/health', { cache: 'no-store' });
}

/** GET /api/v1/presets — List built-in 1-click demo and benchmark visit presets. */
export async function fetchPresets(): Promise<VisitPresetSummary[]> {
  return requestJson<VisitPresetSummary[]>('/api/v1/presets');
}

/** POST /api/v1/visits — Create a blank, custom-checklist, or preset site visit. */
export async function createVisit(payload: CreateVisitRequest = {}): Promise<VisitSession> {
  return requestJson<VisitSession>('/api/v1/visits', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

/** GET /api/v1/visits/{visitId} — Retrieve the current state of a site visit. */
export async function getVisit(visitId: string): Promise<VisitSession> {
  return requestJson<VisitSession>(`/api/v1/visits/${encodeURIComponent(visitId)}`);
}

/** GET /api/v1/visits — List all persisted site visits ordered from newest to oldest. */
export async function listVisits(): Promise<VisitSession[]> {
  return requestJson<VisitSession[]>('/api/v1/visits');
}

/** DELETE /api/v1/visits/{visitId} — Permanently delete a persisted site visit and its uploaded photos. */
export async function deleteVisit(
  visitId: string,
): Promise<{ deleted: boolean; visitId: string }> {
  return requestJson<{ deleted: boolean; visitId: string }>(
    `/api/v1/visits/${encodeURIComponent(visitId)}`,
    {
      method: 'DELETE',
    },
  );
}

/**
 * POST /api/v1/visits/{visitId}/photos — Upload 1..N site-visit photos via multipart FormData (`files`).
 */
export async function uploadPhotos(
  visitId: string,
  files: File[] | FileList,
): Promise<VisitSession> {
  const formData = new FormData();
  for (const file of Array.from(files)) {
    formData.append('files', file, file.name);
  }
  return requestJson<VisitSession>(`/api/v1/visits/${encodeURIComponent(visitId)}/photos`, {
    method: 'POST',
    body: formData,
  });
}

/**
 * POST /api/v1/visits/{visitId}/transcript — Upload a MeetingTranscript JSON object or raw transcript string.
 */
export async function uploadTranscript(
  visitId: string,
  transcript: MeetingTranscript | string,
): Promise<VisitSession> {
  const normalized = normalizeTranscriptPayload(transcript);
  return requestJson<VisitSession>(`/api/v1/visits/${encodeURIComponent(visitId)}/transcript`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(normalized),
  });
}

/** POST /api/v1/visits/{visitId}/analyze — Execute the multi-stage vision, transcript, and synthesis pipeline. */
export async function analyzeVisit(visitId: string): Promise<VisitSession> {
  return requestJson<VisitSession>(`/api/v1/visits/${encodeURIComponent(visitId)}/analyze`, {
    method: 'POST',
  });
}

/** PATCH /api/v1/visits/{visitId}/items/{itemId} — Override an item value or resolve a conflict. */
export async function patchVisitItem(
  visitId: string,
  itemId: string,
  payload: PatchItemRequest,
): Promise<VisitSession> {
  return requestJson<VisitSession>(
    `/api/v1/visits/${encodeURIComponent(visitId)}/items/${encodeURIComponent(itemId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

/**
 * POST /api/v1/visits/{visitId}/voice-note — Submit an audio Blob/File (`audio`) and/or `fallback_text` command.
 */
export async function submitVoiceNote(
  visitId: string,
  audioBlobOrFile?: Blob | File | null,
  fallbackText?: string,
): Promise<VoiceNoteResponse> {
  const formData = new FormData();
  if (audioBlobOrFile) {
    const fileName =
      audioBlobOrFile instanceof File && audioBlobOrFile.name
        ? audioBlobOrFile.name
        : 'voice-note.webm';
    formData.append('audio', audioBlobOrFile, fileName);
  }
  if (fallbackText !== undefined && fallbackText.trim().length > 0) {
    formData.append('fallback_text', fallbackText.trim());
  }
  return requestJson<VoiceNoteResponse>(
    `/api/v1/visits/${encodeURIComponent(visitId)}/voice-note`,
    {
      method: 'POST',
      body: formData,
    },
  );
}

/** POST /api/v1/visits/{visitId}/followup-draft — Generate a plain-language homeowner outreach message. */
export async function generateFollowupDraft(visitId: string): Promise<FollowupDraftResponse> {
  return requestJson<FollowupDraftResponse>(
    `/api/v1/visits/${encodeURIComponent(visitId)}/followup-draft`,
    {
      method: 'POST',
    },
  );
}

/** POST /api/v1/visits/{visitId}/ingest-message — Ingest a homeowner email or text reply into the visit. */
export async function ingestFollowupMessage(
  visitId: string,
  payload: IngestMessageRequest,
): Promise<VisitSession> {
  return requestJson<VisitSession>(
    `/api/v1/visits/${encodeURIComponent(visitId)}/ingest-message`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

/** GET /api/v1/evals/benchmarks — List synthetic ground-truth benchmark site visits. */
export async function fetchBenchmarks(): Promise<BenchmarkCase[]> {
  return requestJson<BenchmarkCase[]>('/api/v1/evals/benchmarks');
}

/** POST /api/v1/evals/run — Run the automated evaluation suite and compute accuracy/recall scorecards. */
export async function runBenchmarks(): Promise<BenchmarkScorecard> {
  return requestJson<BenchmarkScorecard>('/api/v1/evals/run', {
    method: 'POST',
  });
}

/** GET /api/v1/evals/telemetry — Fetch ClickHouse/local pipeline telemetry aggregates and latest scorecard. */
export async function fetchTelemetry(): Promise<TelemetrySummaryResponse> {
  return requestJson<TelemetrySummaryResponse>('/api/v1/evals/telemetry');
}
