import type { HevyProWorkout } from './types';
import { mergeTimeoutSignal } from './abortSignal';

const HEVY_PRO_BASE_URL = 'https://api.hevyapp.com';

const buildHeaders = (apiKey: string): Record<string, string> => {
  return {
    'content-type': 'application/json',
    'api-key': apiKey,
  };
};

const parseErrorBody = async (res: Response): Promise<string> => {
  try {
    const text = await res.text();
    return text || `${res.status} ${res.statusText}`;
  } catch {
    return `${res.status} ${res.statusText}`;
  }
};

// A 200 with an unexpected shape must surface as a retryable failure, never
// as an empty/partial (and then cached) sync.
const invalidResponse = (message: string): Error => {
  const err = new Error(message);
  (err as any).statusCode = 502;
  return err;
};

const throwIfAborted = (signal?: AbortSignal): void => {
  if (signal?.aborted) {
    const err = new Error('Request aborted');
    err.name = 'AbortError';
    (err as any).statusCode = 499;
    throw err;
  }
};

export interface HevyProUserInfoResponse {
  data: {
    id: string;
    name: string;
    url: string;
  };
}

export interface HevyProWorkoutsPageResponse {
  page: number;
  page_count: number;
  workouts: HevyProWorkout[];
}

export const hevyProGetWorkoutsPage = async (
  apiKey: string,
  opts: { page: number; pageSize?: number; signal?: AbortSignal }
): Promise<HevyProWorkoutsPageResponse> => {
  throwIfAborted(opts.signal);
  const pageSize = Math.min(Math.max(opts.pageSize ?? 10, 1), 10);
  const params = new URLSearchParams({
    page: String(Math.max(opts.page, 1)),
    pageSize: String(pageSize),
  });

  const { signal, cleanup } = mergeTimeoutSignal(20_000, opts.signal);
  try {
    const res = await fetch(`${HEVY_PRO_BASE_URL}/v1/workouts?${params.toString()}`, {
      method: 'GET',
      headers: buildHeaders(apiKey),
      signal,
    });

    if (!res.ok) {
      const msg = await parseErrorBody(res);
      const err = new Error(msg);
      (err as any).statusCode = res.status;
      throw err;
    }

    const data = (await res.json()) as HevyProWorkoutsPageResponse;
    if (!data || typeof data !== 'object' || !Array.isArray(data.workouts)) {
      throw invalidResponse('Invalid response from Hevy Pro API');
    }
    const pageCount = Number(data.page_count);
    if (!Number.isFinite(pageCount) || pageCount < 0) {
      throw invalidResponse('Invalid response from Hevy Pro API');
    }
    return data;
  } finally {
    cleanup();
  }
};

export const hevyProGetUserInfo = async (
  apiKey: string,
  opts: { signal?: AbortSignal } = {}
): Promise<HevyProUserInfoResponse> => {
  throwIfAborted(opts.signal);
  const { signal, cleanup } = mergeTimeoutSignal(20_000, opts.signal);
  try {
    const res = await fetch(`${HEVY_PRO_BASE_URL}/v1/user/info`, {
      method: 'GET',
      headers: buildHeaders(apiKey),
      signal,
    });

    if (!res.ok) {
      const msg = await parseErrorBody(res);
      const err = new Error(msg);
      (err as any).statusCode = res.status;
      throw err;
    }

    const data = (await res.json()) as HevyProUserInfoResponse;
    if (!data || typeof data !== 'object' || !data.data || typeof data.data !== 'object' || typeof data.data.url !== 'string') {
      throw invalidResponse('Invalid response from Hevy Pro API');
    }
    return data;
  } finally {
    cleanup();
  }
};

export const hevyProValidateApiKey = async (apiKey: string): Promise<boolean> => {
  try {
    await hevyProGetWorkoutsPage(apiKey, { page: 1, pageSize: 1 });
    return true;
  } catch (err) {
    const status = (err as any)?.statusCode;
    if (status === 401 || status === 403) return false;
    // Only a confirmed auth failure above proves the key is bad. Timeouts,
    // aborts, 429s, 5xx and malformed bodies are retryable upstream/network
    // problems — surfacing `{valid:false}` for them made users delete good
    // keys. Let them throw so the route returns a retryable error.
    throw err;
  }
};

export const hevyProGetAllWorkouts = async (
  apiKey: string,
  opts: { signal?: AbortSignal } = {}
): Promise<{ workouts: HevyProWorkout[]; truncated: boolean }> => {
  // Safety cap: page_count is server-controlled; never loop unbounded.
  // Truncation is surfaced (not silent) so callers can say so.
  const MAX_PAGES = 500;
  const PAGE_SIZE = 10;
  const PAGE_CONCURRENCY = 4;

  // Page 1 tells us page_count; remaining pages are independent and can be
  // fetched in bounded parallel batches while preserving page order.
  throwIfAborted(opts.signal);
  const first = await hevyProGetWorkoutsPage(apiKey, { page: 1, pageSize: PAGE_SIZE, signal: opts.signal });
  const pageCount = Math.max(1, Number(first.page_count) || 1);
  const lastPage = Math.min(pageCount, MAX_PAGES);
  const out: HevyProWorkout[] = [...first.workouts];

  let page = 2;
  while (page <= lastPage) {
    throwIfAborted(opts.signal);
    const pages: number[] = [];
    while (pages.length < PAGE_CONCURRENCY && page + pages.length <= lastPage) {
      pages.push(page + pages.length);
    }
    const responses = await Promise.all(
      pages.map((pageNumber) => hevyProGetWorkoutsPage(apiKey, { page: pageNumber, pageSize: PAGE_SIZE, signal: opts.signal })),
    );
    for (const resp of responses) {
      // An empty non-first page inside the advertised page_count is a
      // suspicious partial response, not a trustworthy tail — fail (and do
      // not cache) rather than silently truncating the sync.
      if (resp.workouts.length === 0) {
        throw invalidResponse('Invalid response from Hevy Pro API');
      }
      out.push(...resp.workouts);
    }
    page += pages.length;
  }

  return { workouts: out, truncated: pageCount > MAX_PAGES };
};
