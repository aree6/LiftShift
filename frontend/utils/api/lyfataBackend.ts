import { mergeAnalyticsHeaders } from '../integrations/analyticsClientId';
import { buildBackendUrl, fetchWithTimeout, parseError, type BackendSetsResponse } from './common';
import { browserCache } from '../storage/browserCache';
import { getWeightUnit } from '../storage/localStorage';

export interface BackendLyfatLoginResponse {
  api_key: string;
}

export const lyfatBackendValidateApiKey = async (apiKey: string): Promise<boolean> => {
  const res = await fetchWithTimeout(buildBackendUrl('/api/lyfta/validate'), {
    method: 'POST',
    headers: mergeAnalyticsHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify({ apiKey }),
  });

  if (!res.ok) {
    const msg = await parseError(res);
    console.error('Lyfta API key validation failed:', msg);
    return false;
  }

  const data = (await res.json()) as { valid: boolean };
  return data.valid === true;
};

export const lyfatBackendGetSets = async <TSet>(apiKey: string): Promise<BackendSetsResponse<TSet>> => {
  const weightUnit = getWeightUnit();
  const cacheKey = browserCache.getCacheKey('lyfta', apiKey, weightUnit);
  const cached = browserCache.getCached<BackendSetsResponse<TSet>>(cacheKey);
  if (cached) {
    return cached;
  }

  const res = await fetchWithTimeout(buildBackendUrl('/api/lyfta/sets'), {
    method: 'POST',
    headers: mergeAnalyticsHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify({ apiKey, weightUnit }),
  });

  if (!res.ok) {
    const message = await parseError(res);
    const err = new Error(message);
    (err as any).statusCode = res.status;
    throw err;
  }
  const data = (await res.json()) as BackendSetsResponse<TSet>;
  browserCache.setCache(cacheKey, data);
  return data;
};
