import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearApiCache,
  deleteVisit,
  fetchBenchmarks,
  fetchHealth,
  fetchPresets,
  fetchTelemetry,
  getVisit,
  patchVisitItem,
  runBenchmarks,
} from '../api/client';

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('frontend API TTL & in-flight deduplication cache', () => {
  const fetchSpy = vi.fn<typeof fetch>();

  beforeEach(() => {
    clearApiCache();
    fetchSpy.mockReset();
    vi.stubGlobal('fetch', fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('caches GET presets and benchmarks within TTL and avoids duplicate calls', async () => {
    fetchSpy.mockImplementation(async () => jsonResponse([{ presetId: 'p1', name: 'Preset 1' }]));

    const first = await fetchPresets();
    const second = await fetchPresets();

    expect(first).toEqual(second);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    fetchSpy.mockImplementationOnce(async () => jsonResponse([{ caseId: 'c1', name: 'Case 1' }]));
    await fetchBenchmarks();
    await fetchBenchmarks();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('deduplicates concurrent in-flight GET requests', async () => {
    let resolveFetch!: (value: Response) => void;
    fetchSpy.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const p1 = fetchTelemetry();
    const p2 = fetchTelemetry();
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    resolveFetch(jsonResponse({ totalRuns: 4 }));
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual(r2);
  });

  it('writes through visit mutations and invalidates caches on delete and benchmark runs', async () => {
    fetchSpy
      .mockResolvedValueOnce(jsonResponse({ visitId: 'v1', name: 'Initial' }))
      .mockResolvedValueOnce(jsonResponse({ visitId: 'v1', name: 'Patched' }))
      .mockResolvedValueOnce(jsonResponse({ deleted: true, visitId: 'v1' }))
      .mockResolvedValueOnce(jsonResponse({ visitId: 'v1', name: 'Reloaded' }));

    const vInitial = await getVisit('v1');
    expect(vInitial.name).toBe('Initial');
    // Cached read does not hit network
    await getVisit('v1');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Patch writes through to visit cache
    await patchVisitItem('v1', 'item-1', { value: 'Yes' });
    const vAfterPatch = await getVisit('v1');
    expect(vAfterPatch.name).toBe('Patched');
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // Delete invalidates cached visit
    await deleteVisit('v1');
    const vReloaded = await getVisit('v1');
    expect(vReloaded.name).toBe('Reloaded');
    expect(fetchSpy).toHaveBeenCalledTimes(4);

    // runBenchmarks invalidates telemetry cache
    fetchSpy
      .mockResolvedValueOnce(jsonResponse({ totalRuns: 1 }))
      .mockResolvedValueOnce(jsonResponse({ runId: 'r1' }))
      .mockResolvedValueOnce(jsonResponse({ totalRuns: 2 }));

    const t1 = await fetchTelemetry();
    expect(t1.totalRuns).toBe(1);
    await runBenchmarks();
    const t2 = await fetchTelemetry();
    expect(t2.totalRuns).toBe(2);
  });

  it('never caches GET /health wake-up pings', async () => {
    fetchSpy
      .mockResolvedValueOnce(jsonResponse({ status: 'ok', service: 'repilot-api' }))
      .mockResolvedValueOnce(jsonResponse({ status: 'ok', service: 'repilot-api' }));

    await fetchHealth();
    await fetchHealth();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});
