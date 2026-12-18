import { WorkoutSet } from '../../types';
import {
  hevyBackendGetAccount,
  hevyBackendGetSets,
  hevyBackendGetSetsWithProApiKey,
  hevyBackendLogin,
  hevyBackendRefresh,
  isLoginInFlight,
  errorStageOf,
} from '../../utils/api/hevyBackend';
import { identifyPersonalRecords } from '../../utils/analysis/core';
import {
  clearHevyRefreshToken,
  getHevyRefreshToken,
  saveHevyAuthToken,
  saveHevyAuthExpiresAt,
  saveHevyRefreshToken,
  saveLastLoginMethod,
  saveSetupComplete,
} from '../../utils/storage/dataSourceStorage';
import {
  getHevyPassword,
  getHevyUsernameOrEmail,
  saveHevyPassword,
  saveHevyUsernameOrEmail,
} from '../../utils/storage/hevyCredentialsStorage';
import { hydrateBackendWorkoutSetsWithSource } from '../auth/hydrateBackendWorkoutSets';
import { reportHistoryTruncation } from '../state/historyTruncation';
import { getHevyErrorMessage } from '../ui/appErrorMessages';
import { trackEvent } from '../../utils/integrations/analytics';
import type { StartupAutoLoadParams } from './startupAutoLoadTypes';


interface TokenTrackConfig {
  successMethod: string;
  errorMethod: string;
}

interface StartupLoadBehavior {
  resetOnError?: boolean;
}

// All three loaders resolve true on success and false on failure. They always
// surface the platform error message; resetOnError additionally resets
// onboarding itself. Startup passes resetOnError:false and awaits the result
// so it can reset to platform on false — previously these were fire-and-forget
// void promises whose failures were swallowed, stranding the cold-start
// overlay when onboarding stayed null with no data.
export const loadHevyFromProKey = async (
  deps: StartupAutoLoadParams,
  apiKey: string,
  behavior: StartupLoadBehavior = {}
): Promise<boolean> => {
  const shouldResetOnError = behavior.resetOnError !== false;
  deps.setLoadingKind('hevy');
  deps.setIsAnalyzing(true);
  const startedAt = deps.startProgress();

  try {
    const resp = await hevyBackendGetSetsWithProApiKey<WorkoutSet>(apiKey);
    reportHistoryTruncation(resp.meta);
    const sets = resp.sets ?? [];

    // Instant processing
    const hydrated = hydrateBackendWorkoutSetsWithSource(sets, 'hevy');
    if (hydrated.length === 0 || hydrated.every((s) => !s.parsedDate)) {
      deps.setHevyLoginError('Hevy data could not be parsed. Please try syncing again.');
      if (shouldResetOnError) {
        saveSetupComplete(false);
        deps.setOnboarding({ intent: 'initial', step: 'platform' });
      }
      return false;
    }

    const enriched = identifyPersonalRecords(hydrated);
    deps.setParsedData(enriched);
    deps.setHevyLoginError(null);
    deps.setCsvImportError(null);
    return true;
  } catch (err) {
    deps.setHevyLoginError(getHevyErrorMessage(err));
    if (shouldResetOnError) {
      saveSetupComplete(false);
      deps.setOnboarding({ intent: 'initial', step: 'platform' });
    }
    return false;
  } finally {
    deps.finishProgress(startedAt);
  }
};

export const loadHevyFromToken = async (
  deps: StartupAutoLoadParams,
  token: string,
  trackConfig?: TokenTrackConfig,
  behavior: StartupLoadBehavior = {}
): Promise<boolean> => {
  const shouldResetOnError = behavior.resetOnError !== false;
  const savedRefreshToken = getHevyRefreshToken();
  deps.setLoadingKind('hevy');
  deps.setIsAnalyzing(true);
  const startedAt = deps.startProgress();

  const fetchSetsWithToken = (accessToken: string) =>
    hevyBackendGetAccount(accessToken)
      .then(({ username }) => hevyBackendGetSets<WorkoutSet>(accessToken, username));

  const applySetsResponse = (resp: { sets?: WorkoutSet[]; meta?: { workouts?: number; truncated?: boolean } }): boolean => {
    if (trackConfig) {
      trackEvent('hevy_sync_success', { method: trackConfig.successMethod, workouts: resp.meta?.workouts });
    }
    reportHistoryTruncation(resp.meta);
    const sets = resp.sets ?? [];

    const hydrated = hydrateBackendWorkoutSetsWithSource(sets, 'hevy');
    if (hydrated.length === 0 || hydrated.every((s) => !s.parsedDate)) {
      deps.setHevyLoginError('Hevy data could not be parsed. Please try syncing again.');
      if (shouldResetOnError) {
        saveSetupComplete(false);
        deps.setOnboarding({ intent: 'initial', step: 'platform' });
      }
      return false;
    }

    const enriched = identifyPersonalRecords(hydrated);
    deps.setParsedData(enriched);
    deps.setHevyLoginError(null);
    deps.setCsvImportError(null);
    return true;
  };

  const attemptCredentialFallback = async (): Promise<boolean> => {
    const username = getHevyUsernameOrEmail();
    const password = getHevyPassword();
    if (!username || !password) return false;
    return loadHevyFromCredentials(deps, username, password, { resetOnError: shouldResetOnError });
  };

  const attemptRefreshFallback = async () => {
    const username = getHevyUsernameOrEmail();
    if (!savedRefreshToken) throw new Error('Missing saved refresh token');
    const r = await hevyBackendRefresh(token, savedRefreshToken, username);
    if (!r.auth_token) throw new Error('Missing auth token');
    saveHevyAuthToken(r.auth_token);
    saveHevyAuthExpiresAt(r.expires_at ?? null);
    if (r.refresh_token) saveHevyRefreshToken(r.refresh_token);
    return fetchSetsWithToken(r.auth_token);
  };

  const surfaceFailure = (err: unknown): void => {
    deps.setHevyLoginError(getHevyErrorMessage(err));
    if (shouldResetOnError) {
      saveSetupComplete(false);
      deps.setOnboarding({ intent: 'initial', step: 'platform' });
    }
  };

  try {
    const resp = await fetchSetsWithToken(token);
    return applySetsResponse(resp);
  } catch (err) {
    if (trackConfig) {
      const stage = errorStageOf(err);
      trackEvent('hevy_sync_error', stage ? { method: trackConfig.errorMethod, stage } : { method: trackConfig.errorMethod });
    }
    const status = (err as any)?.statusCode;
    // B3: retry ONLY on 401 — see appAuthHevy.ts. Status-less network
    // failures must not trigger refresh→credential fallback.
    if (status !== 401) {
      surfaceFailure(err);
      return false;
    }

    try {
      const resp = await attemptRefreshFallback();
      return applySetsResponse(resp);
    } catch (refreshErr) {
      // Only a 401 from refresh earns the credential fallback; other refresh
      // failures (5xx, timeout, ...) surface as-is instead of burning a
      // credential login attempt behind them.
      if ((refreshErr as any)?.statusCode !== 401) {
        surfaceFailure(refreshErr);
        return false;
      }
      const recovered = await attemptCredentialFallback();
      if (recovered) return true;
      surfaceFailure(err);
      return false;
    }
  } finally {
    deps.finishProgress(startedAt);
  }
};

export const loadHevyFromCredentials = async (
  deps: StartupAutoLoadParams,
  username: string,
  password: string,
  behavior: StartupLoadBehavior = {}
): Promise<boolean> => {
  const shouldResetOnError = behavior.resetOnError !== false;
  // Validate password before attempting login
  if (!password || password.trim().length === 0) {
    return false;
  }

  // B2: a /login for this account is already running in another tab, or this
  // is a reload during a slow login — firing a second /login only burns the
  // 5/min login bucket (backend/src/index.ts createRouteLimiter). Return
  // false so the caller follows its existing failure path, request-free.
  if (isLoginInFlight(username)) {
    return false;
  }

  deps.setLoadingKind('hevy');
  deps.setIsAnalyzing(true);
  const startedAt = deps.startProgress();

  try {
    const loginResp = await hevyBackendLogin(username, password);

    if (!loginResp.auth_token) {
      throw new Error('Missing auth token');
    }

    saveHevyAuthToken(loginResp.auth_token);
    saveHevyAuthExpiresAt(loginResp.expires_at ?? null);
    if (loginResp.refresh_token) saveHevyRefreshToken(loginResp.refresh_token);
    else clearHevyRefreshToken();
    saveHevyUsernameOrEmail(username);
    saveHevyPassword(password);
    saveLastLoginMethod('hevy', 'credentials', username);

    const { username: accountUsername } = await hevyBackendGetAccount(loginResp.auth_token);
    const resp = await hevyBackendGetSets<WorkoutSet>(loginResp.auth_token, accountUsername);

    trackEvent('hevy_sync_success', { method: 'auto_credentials_reload', workouts: resp.meta?.workouts });
    reportHistoryTruncation(resp.meta);

    const sets = resp.sets ?? [];
    const hydrated = hydrateBackendWorkoutSetsWithSource(sets, 'hevy');

    if (hydrated.length === 0 || hydrated.every((s) => !s.parsedDate)) {
      deps.setHevyLoginError('Hevy data could not be parsed. Please try syncing again.');
      if (shouldResetOnError) {
        saveSetupComplete(false);
        deps.setOnboarding({ intent: 'initial', step: 'platform' });
      }
      deps.finishProgress(startedAt);
      return false;
    }

    const enriched = identifyPersonalRecords(hydrated);
    deps.setParsedData(enriched);
    deps.setHevyLoginError(null);
    deps.setCsvImportError(null);
    deps.finishProgress(startedAt);
    return true;
  } catch (err) {
    const stage = errorStageOf(err);
    trackEvent('hevy_sync_error', stage ? { method: 'auto_credentials_reload', stage } : { method: 'auto_credentials_reload' });
    deps.setHevyLoginError(getHevyErrorMessage(err));
    if (shouldResetOnError) {
      saveSetupComplete(false);
      deps.setOnboarding({ intent: 'initial', step: 'platform' });
    }
    deps.finishProgress(startedAt);
    return false;
  }
};
