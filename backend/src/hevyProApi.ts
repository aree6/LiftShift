import type { HevyProWorkout } from './types';
import { timeoutSignal } from './abortSignal';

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
  opts: { page: number; pageSize?: number }
): Promise<HevyProWorkoutsPageResponse> => {
  const pageSize = Math.min(Math.max(opts.pageSize ?? 10, 1), 10);
  const params = new URLSearchParams({
    page: String(Math.max(opts.page, 1)),
    pageSize: String(pageSize),
  });

  const res = await fetch(`${HEVY_PRO_BASE_URL}/v1/workouts?${params.toString()}`, {
    method: 'GET',
    headers: buildHeaders(apiKey),
    signal: timeoutSignal(20_000),
  });

  if (!res.ok) {
    const msg = await parseErrorBody(res);
    const err = new Error(msg);
    (err as any).statusCode = res.status;
    throw err;
  }

  return (await res.json()) as HevyProWorkoutsPageResponse;
};

export const hevyProGetUserInfo = async (apiKey: string): Promise<HevyProUserInfoResponse> => {
  const res = await fetch(`${HEVY_PRO_BASE_URL}/v1/user/info`, {
    method: 'GET',
    headers: buildHeaders(apiKey),
    signal: timeoutSignal(20_000),
  });

  if (!res.ok) {
    const msg = await parseErrorBody(res);
    const err = new Error(msg);
    (err as any).statusCode = res.status;
    throw err;
  }

  return (await res.json()) as HevyProUserInfoResponse;
};

export const hevyProValidateApiKey = async (apiKey: string): Promise<boolean> => {
  try {
    await hevyProGetWorkoutsPage(apiKey, { page: 1, pageSize: 1 });
    return true;
  } catch (err) {
    const status = (err as any)?.statusCode;
    if (status === 401 || status === 403) return false;
    // A timeout/abort is a network blip, not proof the key is bad — surfacing
    // `{valid:false}` here made users delete good keys. Let it throw (500).
    if ((err as any)?.name === 'TimeoutError' || (err as any)?.name === 'AbortError') throw err;
    return false;
  }
};

export const hevyProGetAllWorkouts = async (apiKey: string): Promise<{ workouts: HevyProWorkout[]; truncated: boolean }> => {
  // Safety cap: page_count is server-controlled; never loop unbounded.
  // Truncation is surfaced (not silent) so callers can say so.
  const MAX_PAGES = 500;
  const PAGE_SIZE = 10;
  const PAGE_CONCURRENCY = 4;

  // Page 1 tells us page_count; remaining pages are independent and can be
  // fetched in bounded parallel batches while preserving page order.
  const first = await hevyProGetWorkoutsPage(apiKey, { page: 1, pageSize: PAGE_SIZE });
  const pageCount = Math.max(1, Number(first.page_count ?? 1) || 1);
  const lastPage = Math.min(pageCount, MAX_PAGES);
  const out: HevyProWorkout[] = [...(first.workouts ?? [])];

  let page = 2;
  while (page <= lastPage) {
    const pages: number[] = [];
    while (pages.length < PAGE_CONCURRENCY && page + pages.length <= lastPage) {
      pages.push(page + pages.length);
    }
    const responses = await Promise.all(
      pages.map((pageNumber) => hevyProGetWorkoutsPage(apiKey, { page: pageNumber, pageSize: PAGE_SIZE })),
    );
    for (const resp of responses) {
      out.push(...(resp.workouts ?? []));
    }
    page += pages.length;
  }

  return { workouts: out, truncated: pageCount > MAX_PAGES };
};
