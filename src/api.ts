import type { CqcChangesResponse, CqcLocation, EnrichedChange, FetchProgress } from './types';

// The proxy server URL — calls our Express proxy, which forwards to CQC.
// In production (deployed), the proxy and the React app share the same origin,
// so we use a relative path. In development, the proxy runs on port 3001 separately.
const PROXY_BASE: string =
  // Vite injects import.meta.env at build time. Empty string = same origin.
  (import.meta as any).env?.VITE_API_BASE ?? '';

/** Format a Date to an ISO 8601 UTC string WITHOUT milliseconds — CQC rejects them. */
export function formatDateForCqc(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Append the API key as a query param (the proxy expects it there). */
function withKey(url: string, key: string): string {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}key=${encodeURIComponent(key)}`;
}

/**
 * Fetch a single page of change IDs (location/provider IDs only).
 */
async function fetchChangeIdsPage(
  from: Date,
  to: Date,
  page: number,
  pageSize: number,
  primaryKey: string,
  signal?: AbortSignal,
): Promise<CqcChangesResponse> {
  const params = new URLSearchParams({
    startTimestamp: formatDateForCqc(from),
    endTimestamp: formatDateForCqc(to),
    page: String(page),
    perPage: String(pageSize),
  });
  const url = `${PROXY_BASE}/api/changes-within-timeframe?${params.toString()}&organisationType=location`;

  const res = await fetch(withKey(url, primaryKey), { signal });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    let message = `API ${res.status}: ${res.statusText}`;
    try {
      const json = JSON.parse(detail);
      if (json?.message) message = json.message;
      else if (json?.error) message = json.error;
    } catch { /* not JSON */ }
    throw new Error(message);
  }
  return res.json();
}

/**
 * Fetch full details for a batch of location IDs concurrently.
 */
async function fetchLocationDetailsBatch(
  ids: string[],
  primaryKey: string,
  options?: { signal?: AbortSignal },
): Promise<EnrichedChange[]> {
  const results = await Promise.allSettled(
    ids.map(async (locationId): Promise<EnrichedChange> => {
      const url = `${PROXY_BASE}/api/location/${encodeURIComponent(locationId)}`;
      const res = await fetch(withKey(url, primaryKey), { signal: options?.signal });
      if (res.status === 404) {
        return { locationId, details: null, changeType: 'deleted' };
      }
      if (!res.ok) {
        // Log but don't fail the whole batch
        console.warn(`Failed to fetch location ${locationId}: ${res.status}`);
        return { locationId, details: null, changeType: 'unchanged' };
      }
      const data: CqcLocation = await res.json();

      // Infer change type from relationships / registration date heuristics
      let changeType: EnrichedChange['changeType'] = 'unchanged';
      if (data.relationships && data.relationships.length > 0) {
        const hasPredecessor = data.relationships.some(
          (r) => r.type?.toLowerCase().includes('predecessor'),
        );
        const hasNewProvider = data.relationships.some(
          (r) => r.type?.toLowerCase().includes('new provider'),
        );
        if (hasNewProvider) changeType = 'updated';
        else if (hasPredecessor) changeType = 'updated';
      }
      if (data.registrationDate) {
        const regDate = new Date(data.registrationDate);
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        if (regDate >= thirtyDaysAgo) changeType = 'new';
      }

      return { locationId, details: data, changeType };
    }),
  );

  return results.map((r) => {
    if (r.status === 'fulfilled') return r.value;
    return { locationId: 'unknown', details: null, changeType: 'unchanged' as const };
  });
}

/**
 * Fetch all changes within a timeframe.
 *
 * Step 1: Paginate through /changes/location to get all location IDs.
 * Step 2: Batch-fetch full location details for each ID (up to maxDetailIds).
 *
 * Calls onProgress for each step:
 *   Phase 'ids': { phase, page, fetched, total, status }
 *   Phase 'details': { phase, fetched, total, status }
 */
export async function fetchAllChanges(
  primaryKey: string,
  from: Date,
  to: Date,
  onProgress?: (progress: FetchProgress) => void,
  options?: {
    maxPages?: number;
    pageSize?: number;
    maxDetailIds?: number; // limit detail fetches (they're 1 per ID)
    signal?: AbortSignal;
  },
): Promise<EnrichedChange[]> {
  const pageSize = options?.pageSize ?? 100;
  const maxPages = options?.maxPages ?? 1000; // -1 = unlimited pages
  const maxDetailIds = options?.maxDetailIds ?? 100; // -1 = fetch details for every ID
  const signal = options?.signal;

  // ─── Phase 1: Collect all location IDs ─────────────────────────────────────
  const allIds: string[] = [];
  let page = 0;

  while (maxPages === -1 || page < maxPages) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    page++;
    const data = await fetchChangeIdsPage(from, to, page, pageSize, primaryKey, signal);

    const ids = data.changes ?? [];
    allIds.push(...ids);

    onProgress?.({
      phase: 'ids',
      page,
      fetched: allIds.length,
      total: data.total,
      status: 'fetching',
    });

    // Follow nextPageUri or stop
    const nextUri = data.nextPageUri;
    if (!nextUri) break;
  }

  onProgress?.({
    phase: 'ids',
    page,
    fetched: allIds.length,
    total: allIds.length,
    status: 'complete',
  });

  if (allIds.length === 0) return [];

  // ─── Phase 2: Fetch details for the first N IDs ────────────────────────────
  const idsToDetail = maxDetailIds === -1
    ? allIds
    : allIds.slice(0, Math.min(maxDetailIds, allIds.length));

  onProgress?.({
    phase: 'details',
    page: 0,
    fetched: 0,
    total: idsToDetail.length,
    status: 'fetching',
  });

  // Fetch in sub-batches of 10 concurrently to avoid overwhelming the API
  const BATCH = 10;
  const enriched: EnrichedChange[] = [];

  for (let i = 0; i < idsToDetail.length; i += BATCH) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    const batch = idsToDetail.slice(i, i + BATCH);
    const results = await fetchLocationDetailsBatch(batch, primaryKey, { signal });
    enriched.push(...results);

    onProgress?.({
      phase: 'details',
      page: 0,
      fetched: enriched.length,
      total: idsToDetail.length,
      status: 'fetching',
    });
  }

  onProgress?.({
    phase: 'details',
    page: 0,
    fetched: enriched.length,
    total: enriched.length,
    status: 'complete',
  });

  return enriched;
}

/** Health-check the proxy server. */
export async function checkProxyHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${PROXY_BASE}/api/health`);
    return res.ok;
  } catch {
    return false;
  }
}