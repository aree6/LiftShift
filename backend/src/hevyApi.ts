import { createHash } from 'node:crypto';
import type {
  HevyAccountResponse,
  HevyLoginResponse,
  HevyPagedWorkoutsResponse,
} from './types';
import { clearTokenCache, getRecaptchaToken, withStage, type RecaptchaTokenOptions } from './hevyRecaptcha';
import { timeoutSignal } from './abortSignal';

const formatDuration = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;

const requireEnv = (key: string): string => {
  const v = process.env[key];
  if (!v) throw new Error(`Missing required env var: ${key}`);
  return v;
};

const HEVY_BASE_URL = process.env.HEVY_BASE_URL ?? 'https://api.hevyapp.com';

const HEVY_LOGIN_TIMEOUT_MS = 130_000;
const HEVY_REFRESH_TIMEOUT_MS = 60_000;
const HEVY_REFRESH_PATH = '/auth/refresh_token';

type HevyRequestContext = {
  traceId?: string;
  // A5: route-timeout signal (120s race in hevyRoutes.ts). Aborts queue waits
  // and the upstream fetch so stranded work stops instead of holding the
  // single Puppeteer slot. Never changes the response the user already got.
  signal?: AbortSignal;
};

// Merge the per-request timeout with an optional external abort signal.
// (Manual combine: AbortSignal.any is ES2024, lib here is ES2022.)
const mergeSignals = (
  timeoutMs: number,
  external?: AbortSignal,
): { signal: AbortSignal | undefined; cleanup: () => void } => {
  const timeout = timeoutSignal(timeoutMs);
  if (!external) return { signal: timeout, cleanup: () => undefined };
  if (external.aborted) return { signal: external, cleanup: () => undefined };
  if (!timeout) return { signal: external, cleanup: () => undefined };
  const ctrl = new AbortController();
  const cancel = (): void => {
    try {
      ctrl.abort();
    } catch {
      // Silent fail
    }
  };
  if (timeout.aborted) {
    cancel();
  } else {
    timeout.addEventListener('abort', cancel, { once: true });
  }
  external.addEventListener('abort', cancel, { once: true });
  return {
    signal: ctrl.signal,
    cleanup: () => {
      timeout.removeEventListener('abort', cancel);
      external.removeEventListener('abort', cancel);
    },
  };
};

// Build headers for OAuth2 Bearer token authentication
const buildHeaders = (accessToken?: string): Record<string, string> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-api-key': requireEnv('HEVY_X_API_KEY'),
    'Origin': 'https://www.hevy.com',
    'Referer': 'https://www.hevy.com/',
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'en-US,en;q=0.9',
    'Hevy-Platform': 'web',
  };
  if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;
  return headers;
};

const mapOAuthResponse = (data: HevyLoginResponse): HevyLoginResponse => {
  if (data.access_token && !data.auth_token) {
    data.auth_token = data.access_token;
  }
  return data;
};

const parseErrorBody = async (res: Response): Promise<string> => {
  try {
    const text = await res.text();
    return text || `${res.status} ${res.statusText}`;
  } catch {
    return `${res.status} ${res.statusText}`;
  }
};

const buildEndpointUrl = (path: string): string => (
  path.startsWith('/') ? `${HEVY_BASE_URL}${path}` : `${HEVY_BASE_URL}/${path}`
);

export const hevyLogin = async (
  emailOrUsername: string,
  password: string,
  context: HevyRequestContext = {}
): Promise<HevyLoginResponse> => {
  const startedAt = Date.now();
  const tokenOpts: RecaptchaTokenOptions = context.signal ? { signal: context.signal } : {};
  const tokenResult = await getRecaptchaToken(tokenOpts);
  const { token: recaptchaToken, usedCache } = tokenResult;
  const tokenMs = Date.now() - startedAt;

  if (usedCache) {
    clearTokenCache();
  }

  const attemptLogin = async (token: string): Promise<{ res: Response; token: string }> => {
    const headers = buildHeaders();
    const body = { emailOrUsername, password, recaptchaToken: token, useAuth2_0: true };

    // A5: stranded-work abort — the route's 120s race aborts context.signal,
    // which aborts this fetch (previously it ran to the 130s fetch timeout
    // holding nothing but still burning a slot retry afterwards).
    const { signal: fetchSignal, cleanup } = mergeSignals(HEVY_LOGIN_TIMEOUT_MS, context.signal);
    try {
      const res = await fetch(buildEndpointUrl('/login'), {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: fetchSignal,
      });
      return { res, token };
    } catch (err) {
      // A1: upstream-login stage attribution (network/timeout leg).
      throw withStage('upstream-login', err);
    } finally {
      cleanup();
    }
  };

  const upstreamStart = Date.now();
  let { res } = await attemptLogin(recaptchaToken);

  // A5: no retry for stranded work — the route already answered.
  if (res.status === 400 && !context.signal?.aborted) {
    const freshResult = await getRecaptchaToken(tokenOpts);
    const retryResult = await attemptLogin(freshResult.token);
    res = retryResult.res;
    
    if (freshResult.usedCache) {
      clearTokenCache();
    }
  }
  const upstreamMs = Date.now() - upstreamStart;

  // Stage-split timing: `acquire` covers queue waiting AND browser launch +
  // page load on the cold path (see RecaptchaTokenResult), so a login that
  // queued behind a concurrent warmup shows up here instead of hiding inside
  // the route total. flavor/age/uses added for one-query attribution (A1,
  // server-log only).
  console.log(
    `🔐 ${emailOrUsername} stages: via=${tokenResult.source} ` +
    `flavor=${tokenResult.flavor} age=${formatDuration(tokenResult.browserAgeMs)} uses=${tokenResult.useCount} ` +
    `acquire=${formatDuration(tokenResult.acquireMs)} ` +
    `qpos=${tokenResult.queuePosition} exec=${formatDuration(tokenResult.executeMs)} ` +
    `upstream=${formatDuration(upstreamMs)} total=${formatDuration(Date.now() - startedAt)}`
  );

  if (!res.ok) {
    const msg = await parseErrorBody(res);
    const err = new Error(msg);
    (err as any).statusCode = res.status;
    // A1: stage travels on the error object; the route exposes it as an
    // additive JSON field (401 branch excluded — fast-401 path untouched).
    withStage('upstream-login', err);
    throw err;
  }

  const payload = mapOAuthResponse(await res.json() as HevyLoginResponse);
  return payload;
};

export const hevyRefreshToken = async (
  refreshToken: string,
  accessToken?: string,
  context: HevyRequestContext = {}
): Promise<HevyLoginResponse> => {
  const startedAt = Date.now();
  const trimmedRefreshToken = String(refreshToken ?? '').trim();
  if (!trimmedRefreshToken) {
    const err = new Error('Missing refresh_token');
    (err as any).statusCode = 400;
    throw err;
  }

  const headers = buildHeaders(accessToken);
  const body = { refresh_token: trimmedRefreshToken };
  const refreshUrl = buildEndpointUrl(HEVY_REFRESH_PATH);

  const { signal, cleanup } = mergeSignals(HEVY_REFRESH_TIMEOUT_MS, context.signal);
  try {
    const res = await fetch(refreshUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    });

    if (!res.ok) {
      const msg = await parseErrorBody(res);
      const err = new Error(msg);
      (err as any).statusCode = res.status;
      throw err;
    }

    const payload = mapOAuthResponse(await res.json() as HevyLoginResponse);
    return payload;
  } finally {
    cleanup();
  }
};

// Validate token by checking expiry or making a test request
export const hevyValidateAuthToken = async (
  accessToken: string,
  opts: { signal?: AbortSignal } = {}
): Promise<boolean> => {
  try {
    await hevyGetAccount(accessToken, opts);
    return true;
  } catch (err) {
    const status = (err as any)?.statusCode;
    if (status === 401) return false;
    throw err;
  }
};

// Account lookups are identity/logging enrichment, not sync data. Multiple
// legs of one sync (client /account, route log, apply-response log) repeat the
// same call within seconds, so keep a tiny token-scoped TTL cache. Keyed by a
// hash so raw tokens are never retained as map keys.
const ACCOUNT_CACHE_TTL_MS = 5 * 60 * 1000;
const ACCOUNT_CACHE_MAX = 100;
const accountCache = new Map<string, { at: number; account: HevyAccountResponse }>();

const cacheKeyForToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex').slice(0, 24);

export const hevyGetAccount = async (
  accessToken: string,
  opts: { signal?: AbortSignal } = {}
): Promise<HevyAccountResponse> => {
  const now = Date.now();
  const cacheKey = cacheKeyForToken(accessToken);
  const cached = accountCache.get(cacheKey);
  if (cached && now - cached.at < ACCOUNT_CACHE_TTL_MS) {
    // Refresh LRU position.
    accountCache.delete(cacheKey);
    accountCache.set(cacheKey, cached);
    return { ...cached.account };
  }
  if (cached) accountCache.delete(cacheKey);

  const { signal, cleanup } = mergeSignals(20_000, opts.signal);
  let account: HevyAccountResponse;
  try {
    const res = await fetch(`${HEVY_BASE_URL}/user/account`, {
      method: 'GET',
      headers: buildHeaders(accessToken),
      // Fail fast: a hung upstream must not park the Express request (and its
      // buffered history) until the client's own timeout fires.
      signal,
    });

    if (!res.ok) {
      const msg = await parseErrorBody(res);
      const err = new Error(msg);
      (err as any).statusCode = res.status;
      throw err;
    }

    account = (await res.json()) as HevyAccountResponse;
  } finally {
    cleanup();
  }

  if (!account || typeof account !== 'object') {
    const err = new Error('Invalid response from Hevy API');
    (err as any).statusCode = 502;
    throw err;
  }

  accountCache.set(cacheKey, { at: Date.now(), account });
  if (accountCache.size > ACCOUNT_CACHE_MAX) {
    const oldest = accountCache.keys().next();
    if (!oldest.done) accountCache.delete(oldest.value);
  }
  return { ...account };
};

const throwIfAborted = (signal?: AbortSignal): void => {
  if (signal?.aborted) {
    const err = new Error('Request aborted');
    err.name = 'AbortError';
    (err as any).statusCode = 499;
    throw err;
  }
};

export const hevyGetWorkoutsPaged = async (
  accessToken: string,
  opts: { username: string; offset: number; limit?: number; signal?: AbortSignal }
): Promise<HevyPagedWorkoutsResponse> => {
  throwIfAborted(opts.signal);
  const limit = Math.min(Math.max(opts.limit ?? 5, 1), 10);
  const chunkSize = 5;
  const maxChunks = Math.ceil(limit / chunkSize);
  const workouts: HevyPagedWorkoutsResponse['workouts'] = [];

  if (maxChunks === 0) return { workouts };

  // The legacy paged endpoint only returns 5 workouts per call, so a 10-item
  // page needs two calls. Fetch chunks in parallel (upstream already tolerates
  // out-of-range offsets — the /sets page fan-out probes beyond the tail too)
  // and fold them in order with the same short-page/lost-limit stop rules.
  const chunkResponses = await Promise.all(
    Array.from({ length: maxChunks }, async (_, i) => {
      const chunkOffset = opts.offset + (i * chunkSize);
      const params = new URLSearchParams({
        username: opts.username,
        offset: String(chunkOffset),
      });

      const { signal, cleanup } = mergeSignals(20_000, opts.signal);
      try {
        const res = await fetch(`${HEVY_BASE_URL}/user_workouts_paged?${params.toString()}`, {
          method: 'GET',
          headers: buildHeaders(accessToken),
          signal,
        });

        if (!res.ok) {
          const msg = await parseErrorBody(res);
          const err = new Error(msg);
          (err as any).statusCode = res.status;
          throw err;
        }

        const data = (await res.json()) as HevyPagedWorkoutsResponse;
        // A malformed 200 must fail loudly (and not be cached by callers)
        // instead of masquerading as an empty tail page.
        if (!data || typeof data !== 'object' || !Array.isArray(data.workouts)) {
          const err = new Error('Invalid response from Hevy API');
          (err as any).statusCode = 502;
          throw err;
        }
        return data;
      } finally {
        cleanup();
      }
    }),
  );

  for (const data of chunkResponses) {
    const chunkWorkouts = data.workouts;
    workouts.push(...chunkWorkouts);
    if (chunkWorkouts.length < chunkSize) break;
    if (workouts.length >= limit) break;
  }

  return { workouts: workouts.slice(0, limit) };
};
