import type { HevyPagedWorkoutsResponse } from './types';
import { mergeTimeoutSignal, timeoutSignal } from './abortSignal';

const LYFTA_BASE_URL = 'https://my.lyfta.app';

const buildHeaders = (apiKey: string): Record<string, string> => {
  return {
    'Authorization': `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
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
const invalidResponse = (message = 'Invalid response from Lyfta API'): Error => {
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

const assertValidPageShape = (data: { workouts?: unknown; total_pages?: unknown }): void => {
  if (!data || typeof data !== 'object' || !Array.isArray(data.workouts)) {
    throw invalidResponse();
  }
  if (data.total_pages != null) {
    const totalPages = Number(data.total_pages);
    if (!Number.isFinite(totalPages) || totalPages < 0) {
      throw invalidResponse();
    }
  }
};

export interface LyfatGetWorkoutsResponse {
  status: boolean;
  count: number;
  total_records: number;
  total_pages: number;
  current_page: number;
  limit: number;
  workouts: Array<{
    id: number;
    title: string;
    body_weight: number;
    workout_perform_date: string;
    total_volume: number;
    totalLiftedWeight: number;
    user: {
      username: string;
    };
    exercises: Array<{
      exercise_id: number;
      excercise_name: string;
      exercise_type: string;
      exercise_image: string;
      exercise_rest_time: number;
      sets: Array<{
        id: string;
        weight: string;
        reps: string;
        rir?: string;
        duration?: string;
        distance?: string;
        set_type_id?: string;
        is_completed: boolean;
        record_type?: string;
        record_level?: string;
        record_value?: string;
      }>;
    }>;
  }>;
}

export interface LyfatGetWorkoutSummaryResponse {
  status: boolean;
  count: number;
  total_records: number;
  total_pages: number;
  current_page: number;
  limit: number;
  workouts: Array<{
    id: string;
    title: string;
    description: string | null;
    workout_duration: string; // e.g. "01:06:25"
    total_volume: string;
    workout_perform_date: string;
  }>;
}

export const lyfatGetWorkouts = async (
  apiKey: string,
  opts: { limit?: number; page?: number; signal?: AbortSignal } = {}
): Promise<LyfatGetWorkoutsResponse> => {
  throwIfAborted(opts.signal);
  const { limit = 100, page = 1 } = opts;
  const params = new URLSearchParams({
    limit: String(Math.min(limit, 100)), // Cap at 100
    page: String(page),
  });

  const { signal, cleanup } = mergeTimeoutSignal(20_000, opts.signal);
  try {
    const res = await fetch(`${LYFTA_BASE_URL}/api/v1/workouts?${params.toString()}`, {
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

    const data = (await res.json()) as LyfatGetWorkoutsResponse;
    assertValidPageShape(data);
    return data;
  } finally {
    cleanup();
  }
};

export const lyfatValidateApiKey = async (apiKey: string): Promise<boolean> => {
  const res = await fetch(`${LYFTA_BASE_URL}/api/v1/exercises?limit=1`, {
    method: 'GET',
    headers: buildHeaders(apiKey),
    signal: timeoutSignal(20_000),
  });

  if (res.status === 200) return true;
  if (res.status === 401 || res.status === 403) return false;

  // Only a confirmed auth failure proves the key is bad. Any other status
  // (429, 5xx, unexpected 4xx) — and any network/timeout throw above — is a
  // retryable upstream problem; surface it instead of invalidating a good key.
  const msg = await parseErrorBody(res);
  const err = new Error(msg);
  (err as any).statusCode = res.status;
  throw err;
};

const LYFTA_PAGE_CONCURRENCY = 4;
const LYFTA_MAX_PAGES = 500;

export const lyfatGetAllWorkouts = async (
  apiKey: string,
  opts: { signal?: AbortSignal } = {}
): Promise<{ workouts: LyfatGetWorkoutsResponse['workouts']; truncated: boolean }> => {
  const allWorkouts: LyfatGetWorkoutsResponse['workouts'] = [];
  // Safety cap: total_pages is server-controlled; never loop unbounded.
  // Truncation is surfaced (not silent) so callers can say so.
  throwIfAborted(opts.signal);
  const first = await lyfatGetWorkouts(apiKey, { limit: 100, page: 1, signal: opts.signal });
  assertValidPageShape(first);
  allWorkouts.push(...first.workouts);

  const totalPages = Math.max(1, Number(first.total_pages ?? 1) || 1);
  const lastPage = Math.min(totalPages, LYFTA_MAX_PAGES);
  let page = 2;
  while (page <= lastPage) {
    throwIfAborted(opts.signal);
    const batch: number[] = [];
    while (batch.length < LYFTA_PAGE_CONCURRENCY && page + batch.length <= lastPage) {
      batch.push(page + batch.length);
    }
    const responses = await Promise.all(
      batch.map((pageNumber) => lyfatGetWorkouts(apiKey, { limit: 100, page: pageNumber, signal: opts.signal })),
    );
    for (const response of responses) {
      assertValidPageShape(response);
      // Empty non-first page inside the advertised total_pages is a
      // suspicious partial response — fail instead of caching a truncated sync.
      if (response.workouts.length === 0) {
        throw invalidResponse();
      }
      allWorkouts.push(...response.workouts);
    }
    page += batch.length;
  }

  return { workouts: allWorkouts, truncated: totalPages > LYFTA_MAX_PAGES };
};

export const lyfatGetWorkoutSummaries = async (
  apiKey: string,
  opts: { limit?: number; page?: number; signal?: AbortSignal } = {}
): Promise<LyfatGetWorkoutSummaryResponse> => {
  throwIfAborted(opts.signal);
  const { limit = 1000, page = 1 } = opts;
  const params = new URLSearchParams({
    limit: String(Math.min(limit, 1000)), // Cap at 1000 for summary endpoint
    page: String(page),
  });

  const { signal, cleanup } = mergeTimeoutSignal(45_000, opts.signal);
  try {
    const res = await fetch(`${LYFTA_BASE_URL}/api/v1/workouts/summary?${params.toString()}`, {
      method: 'GET',
      headers: buildHeaders(apiKey),
      // Summary pages carry up to 1000 records — allow longer than the 20s default.
      signal,
    });

    if (!res.ok) {
      const msg = await parseErrorBody(res);
      const err = new Error(msg);
      (err as any).statusCode = res.status;
      throw err;
    }

    const data = (await res.json()) as LyfatGetWorkoutSummaryResponse;
    assertValidPageShape(data);
    return data;
  } finally {
    cleanup();
  }
};

interface LyfatGetExerciseProgressResponse {
  status: boolean;
  weight_unit: string;
  data: unknown[];
}

export const lyfatGetExerciseWeightUnit = async (
  apiKey: string,
  exerciseId: string | number,
): Promise<string | null> => {
  try {
    const params = new URLSearchParams({
      exercise_id: String(exerciseId),
      duration: '1',
    });
    const res = await fetch(`${LYFTA_BASE_URL}/api/v1/exercises/progress?${params.toString()}`, {
      method: 'GET',
      headers: buildHeaders(apiKey),
      signal: timeoutSignal(20_000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as LyfatGetExerciseProgressResponse;
    const unit = String(json.weight_unit ?? '').toLowerCase();
    if (unit === 'kg' || unit === 'lb' || unit === 'lbs') return unit;
    return null;
  } catch {
    return null;
  }
};

export const lyfatGetExerciseWeightUnits = async (
  apiKey: string,
  exerciseIds: (string | number)[],
): Promise<Map<string, string>> => {
  const unitMap = new Map<string, string>();
  const uniqueIds = [...new Set(exerciseIds.map(String))];

  const results = await Promise.allSettled(
    uniqueIds.map((id) => lyfatGetExerciseWeightUnit(apiKey, id)),
  );

  uniqueIds.forEach((id, i) => {
    const result = results[i];
    if (result.status === 'fulfilled' && result.value) {
      unitMap.set(id, result.value);
    }
  });

  return unitMap;
};

export const lyfatGetAllWorkoutSummaries = async (
  apiKey: string,
  opts: { signal?: AbortSignal } = {}
): Promise<{ summaries: LyfatGetWorkoutSummaryResponse['workouts']; truncated: boolean }> => {
  const allSummaries: LyfatGetWorkoutSummaryResponse['workouts'] = [];
  throwIfAborted(opts.signal);
  const first = await lyfatGetWorkoutSummaries(apiKey, { limit: 1000, page: 1, signal: opts.signal });
  assertValidPageShape(first);
  allSummaries.push(...first.workouts);

  const totalPages = Math.max(1, Number(first.total_pages ?? 1) || 1);
  const lastPage = Math.min(totalPages, LYFTA_MAX_PAGES);
  let page = 2;
  while (page <= lastPage) {
    throwIfAborted(opts.signal);
    const batch: number[] = [];
    while (batch.length < LYFTA_PAGE_CONCURRENCY && page + batch.length <= lastPage) {
      batch.push(page + batch.length);
    }
    const responses = await Promise.all(
      batch.map((pageNumber) => lyfatGetWorkoutSummaries(apiKey, { limit: 1000, page: pageNumber, signal: opts.signal })),
    );
    for (const response of responses) {
      assertValidPageShape(response);
      if (response.workouts.length === 0) {
        throw invalidResponse();
      }
      allSummaries.push(...response.workouts);
    }
    page += batch.length;
  }

  return { summaries: allSummaries, truncated: totalPages > LYFTA_MAX_PAGES };
};
