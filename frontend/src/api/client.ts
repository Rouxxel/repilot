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
export const IS_TEST_MODE = (import.meta as ViteImportMeta).env?.MODE === 'test';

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

  const targetUrl = buildUrl(path);
  let response: Response;
  try {
    response = await fetch(targetUrl, {
      ...init,
      headers,
    });
  } catch (err) {
    if (!IS_TEST_MODE) {
      console.error(`[Repilot API] Network/CORS error calling ${targetUrl}:`, err);
    }
    throw err;
  }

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
    const message = extractErrorMessage(parsedBody, fallbackMessage);
    if (!IS_TEST_MODE) {
      console.error(`[Repilot API] ${init.method ?? 'GET'} ${targetUrl} failed (${response.status}): ${message}`);
    }
    throw new ApiError(
      message,
      response.status,
      response.statusText,
      parsedBody,
    );
  }

  if (typeof parsedBody === 'string' || parsedBody === undefined) {
    const isHtml = typeof parsedBody === 'string' && parsedBody.trimStart().startsWith('<');
    const detailMsg = isHtml
      ? `Expected JSON from ${targetUrl}, but received HTML (likely SPA fallback — check VITE_API_BASE_URL)`
      : `Expected JSON response from ${targetUrl}`;
    if (!IS_TEST_MODE) {
      console.error(`[Repilot API] ${detailMsg}`);
    }
    throw new ApiError(
      detailMsg,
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

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const CACHE_TTL_MS = {
  presets: 5 * 60 * 1000,
  benchmarks: 5 * 60 * 1000,
  telemetry: 30 * 1000,
  visitsList: 30 * 1000,
  visitDetail: 60 * 1000,
} as const;

const responseCache = new Map<string, CacheEntry<unknown>>();
const inflightGets = new Map<string, Promise<unknown>>();

function visitCacheKey(visitId: string): string {
  return `visit:${visitId}`;
}

function setCacheEntry<T>(key: string, value: T, ttlMs: number): void {
  responseCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function invalidateCacheKeys(...keys: string[]): void {
  for (const key of keys) {
    responseCache.delete(key);
  }
}

/** Clear all in-memory API cache entries and in-flight GET deduplication state. */
export function clearApiCache(): void {
  responseCache.clear();
  inflightGets.clear();
}

async function cachedGet<T>(
  key: string,
  path: string,
  ttlMs: number,
  forceRefresh = false,
): Promise<T> {
  if (!forceRefresh) {
    const cached = responseCache.get(key) as CacheEntry<T> | undefined;
    if (cached && Date.now() < cached.expiresAt) {
      return cached.value;
    }
  }

  const inflight = inflightGets.get(key) as Promise<T> | undefined;
  if (inflight) {
    return inflight;
  }

  const requestPromise = requestJson<T>(path)
    .then((result) => {
      setCacheEntry(key, result, ttlMs);
      return result;
    })
    .finally(() => {
      inflightGets.delete(key);
    });

  inflightGets.set(key, requestPromise);
  return requestPromise;
}

function cacheUpdatedVisit(visit: VisitSession): VisitSession {
  setCacheEntry(visitCacheKey(visit.visitId), visit, CACHE_TTL_MS.visitDetail);
  invalidateCacheKeys('visits:list');
  return visit;
}

/** GET /health — Service health check, Render cold-start wake-up ping, and partner readiness flags (never cached). */
export async function fetchHealth(): Promise<HealthStatusResponse> {
  return requestJson<HealthStatusResponse>('/health', { cache: 'no-store' });
}

/** GET /api/v1/presets — List built-in 1-click demo and benchmark visit presets (TTL cached). */
export async function fetchPresets(forceRefresh = false): Promise<VisitPresetSummary[]> {
  return cachedGet<VisitPresetSummary[]>(
    'presets',
    '/api/v1/presets',
    CACHE_TTL_MS.presets,
    forceRefresh,
  );
}

/** POST /api/v1/visits — Create a blank, custom-checklist, or preset site visit. */
export async function createVisit(payload: CreateVisitRequest = {}): Promise<VisitSession> {
  const visit = await requestJson<VisitSession>('/api/v1/visits', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return cacheUpdatedVisit(visit);
}

/** GET /api/v1/visits/{visitId} — Retrieve the current state of a site visit (TTL cached). */
export async function getVisit(visitId: string, forceRefresh = false): Promise<VisitSession> {
  return cachedGet<VisitSession>(
    visitCacheKey(visitId),
    `/api/v1/visits/${encodeURIComponent(visitId)}`,
    CACHE_TTL_MS.visitDetail,
    forceRefresh,
  );
}

/** GET /api/v1/visits — List all persisted site visits ordered from newest to oldest (TTL cached). */
export async function listVisits(forceRefresh = false): Promise<VisitSession[]> {
  return cachedGet<VisitSession[]>(
    'visits:list',
    '/api/v1/visits',
    CACHE_TTL_MS.visitsList,
    forceRefresh,
  );
}

/** DELETE /api/v1/visits/{visitId} — Permanently delete a persisted site visit and its uploaded photos. */
export async function deleteVisit(
  visitId: string,
): Promise<{ deleted: boolean; visitId: string }> {
  const result = await requestJson<{ deleted: boolean; visitId: string }>(
    `/api/v1/visits/${encodeURIComponent(visitId)}`,
    {
      method: 'DELETE',
    },
  );
  invalidateCacheKeys(visitCacheKey(visitId), 'visits:list');
  return result;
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
  const visit = await requestJson<VisitSession>(
    `/api/v1/visits/${encodeURIComponent(visitId)}/photos`,
    {
      method: 'POST',
      body: formData,
    },
  );
  return cacheUpdatedVisit(visit);
}

/**
 * POST /api/v1/visits/{visitId}/transcript — Upload a MeetingTranscript JSON object or raw transcript string.
 */
export async function uploadTranscript(
  visitId: string,
  transcript: MeetingTranscript | string,
): Promise<VisitSession> {
  const normalized = normalizeTranscriptPayload(transcript);
  const visit = await requestJson<VisitSession>(
    `/api/v1/visits/${encodeURIComponent(visitId)}/transcript`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(normalized),
    },
  );
  return cacheUpdatedVisit(visit);
}

export type AnalyzeVisitOptions = {
  asyncMode?: boolean;
  onProgress?: (session: VisitSession) => void;
  pollIntervalMs?: number;
};

/** POST /api/v1/visits/{visitId}/analyze — Execute the multi-stage vision, transcript, and synthesis pipeline. */
export async function analyzeVisit(
  visitId: string,
  options?: AnalyzeVisitOptions,
): Promise<VisitSession> {
  const asyncMode = options?.asyncMode ?? false;
  const pollIntervalMs = options?.pollIntervalMs ?? 1500;
  const query = asyncMode ? '?async_mode=true' : '';

  let visit = await requestJson<VisitSession>(
    `/api/v1/visits/${encodeURIComponent(visitId)}/analyze${query}`,
    {
      method: 'POST',
    },
  );

  if (asyncMode && visit.analysisStatus === 'running') {
    options?.onProgress?.(visit);
    while (visit.analysisStatus === 'running') {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, pollIntervalMs);
      });
      visit = await getVisit(visitId, true);
      options?.onProgress?.(visit);
    }
    if (visit.analysisStatus === 'failed') {
      throw new ApiError(
        'Site visit analysis failed during background processing.',
        500,
        'Internal Server Error',
        visit,
      );
    }
  }

  invalidateCacheKeys('evals:telemetry');
  return cacheUpdatedVisit(visit);
}

/** PATCH /api/v1/visits/{visitId}/items/{itemId} — Override an item value or resolve a conflict. */
export async function patchVisitItem(
  visitId: string,
  itemId: string,
  payload: PatchItemRequest,
): Promise<VisitSession> {
  const visit = await requestJson<VisitSession>(
    `/api/v1/visits/${encodeURIComponent(visitId)}/items/${encodeURIComponent(itemId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
  return cacheUpdatedVisit(visit);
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
  const response = await requestJson<VoiceNoteResponse>(
    `/api/v1/visits/${encodeURIComponent(visitId)}/voice-note`,
    {
      method: 'POST',
      body: formData,
    },
  );
  cacheUpdatedVisit(response.visit);
  return response;
}

/**
 * POST /api/v1/voice/transcribe — Transcribe an audio Blob/File via Gradium STT without mutating a visit.
 */
export async function transcribeAudio(
  audio: Blob | File,
): Promise<{ transcriptText: string; provider: string }> {
  const formData = new FormData();
  const fileName =
    audio instanceof File && audio.name
      ? audio.name
      : audio.type.includes('wav')
        ? 'dictation.wav'
        : 'dictation.webm';
  formData.append('audio', audio, fileName);
  return requestJson<{ transcriptText: string; provider: string }>(
    '/api/v1/voice/transcribe',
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
  const visit = await requestJson<VisitSession>(
    `/api/v1/visits/${encodeURIComponent(visitId)}/ingest-message`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
  return cacheUpdatedVisit(visit);
}

/** GET /api/v1/visits/{visitId}/report.pdf — Download a styled A4 PDF inspection report. */
export async function downloadVisitReportPdf(
  visitId: string,
  visitName?: string,
): Promise<void> {
  const url = buildUrl(`/api/v1/visits/${encodeURIComponent(visitId)}/report.pdf`);
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) {
    let message = `PDF export failed with status ${response.status}.`;
    try {
      const payload = (await response.json()) as { detail?: string };
      if (payload.detail) {
        message = payload.detail;
      }
    } catch {
      // Ignore non-JSON error bodies
    }
    throw new ApiError(message, response.status, response.statusText);
  }

  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const safeSlug = (visitName ?? visitId)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const fileName = match?.[1] || `repilot-inspection-${safeSlug || 'visit'}.pdf`;

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

/** GET /api/v1/evals/benchmarks — List synthetic ground-truth benchmark site visits (TTL cached). */
export async function fetchBenchmarks(forceRefresh = false): Promise<BenchmarkCase[]> {
  return cachedGet<BenchmarkCase[]>(
    'evals:benchmarks',
    '/api/v1/evals/benchmarks',
    CACHE_TTL_MS.benchmarks,
    forceRefresh,
  );
}

/** POST /api/v1/evals/run — Run the automated evaluation suite and compute accuracy/recall scorecards. */
export async function runBenchmarks(): Promise<BenchmarkScorecard> {
  const scorecard = await requestJson<BenchmarkScorecard>('/api/v1/evals/run', {
    method: 'POST',
  });
  invalidateCacheKeys('evals:telemetry');
  return scorecard;
}

/** GET /api/v1/evals/telemetry — Fetch ClickHouse/local pipeline telemetry aggregates and latest scorecard (TTL cached). */
export async function fetchTelemetry(forceRefresh = false): Promise<TelemetrySummaryResponse> {
  return cachedGet<TelemetrySummaryResponse>(
    'evals:telemetry',
    '/api/v1/evals/telemetry',
    CACHE_TTL_MS.telemetry,
    forceRefresh,
  );
}
