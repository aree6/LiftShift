import { useEffect, useRef } from 'react';

import { getCSVData, hasCSVData, getPreferencesConfirmed, getWeightUnit, savePreferencesConfirmed } from '../../utils/storage/localStorage';
import {
  getDataSourceChoice,
  getHevyAuthToken,
  getLastCsvPlatform,
  getLastLoginMethod,
  getSetupComplete,
  saveSetupComplete,
  type DataSourceChoice,
  type LoginMethod,
} from '../../utils/storage/dataSourceStorage';
import {
  getHevyProApiKey,
  getLyftaApiKey,
} from '../../utils/storage/hevyCredentialsStorage';
import { getHevyUsernameOrEmail, getHevyPassword } from '../../utils/storage/hevyCredentialsStorage';

import { loadCsvAuto } from './startupAutoLoadCsv';
import { loadLyftaFromApiKey } from './startupAutoLoadLyfta';
import { loadHevyFromProKey, loadHevyFromToken, loadHevyFromCredentials } from './startupAutoLoadHevy';
import type { StartupAutoLoadParams } from './startupAutoLoadTypes';

export type { StartupAutoLoadParams } from './startupAutoLoadTypes';

export const useStartupAutoLoad = (params: StartupAutoLoadParams): void => {
  const hasAttemptedRef = useRef(false);

  useEffect(() => {
    // Prevent multiple attempts
    if (hasAttemptedRef.current) return;
    hasAttemptedRef.current = true;

    // If dashboard already has data, don't auto-reload
    if (params.parsedData.length > 0) return;

    if (!getSetupComplete()) return;

    if (!getPreferencesConfirmed()) {
      savePreferencesConfirmed(true);
    }

    const storedChoice = getDataSourceChoice();
    if (!storedChoice) {
      saveSetupComplete(false);
      params.setIsAnalyzing(false);
      params.setLoadingKind(null);
      params.setOnboarding({ intent: 'initial', step: 'platform' });
      return;
    }

    if (params.isAnalyzing) return;

    // IMMEDIATELY show loading overlay before any async operations
    // This prevents showing an empty dashboard
    params.setLoadingKind(storedChoice === 'hevy' ? 'hevy' : storedChoice === 'lyfta' ? 'lyfta' : 'csv');
    params.setIsAnalyzing(true);

    params.setDataSource(storedChoice);
    console.log('[StartupAutoLoad] Starting', {
      storedChoice,
      hasHevyToken: Boolean(getHevyAuthToken()),
      hasHevyProApiKey: Boolean(getHevyProApiKey()),
      hasLyftaApiKey: Boolean(getLyftaApiKey()),
      // Existence check only — getCSVData() here would decompress the whole
      // stored CSV just for a log line, then again below.
      hasCsvData: hasCSVData(),
    });

    const hevyAccountKey = storedChoice === 'hevy' ? (getHevyUsernameOrEmail() ?? undefined) : undefined;
    const lastMethod = getLastLoginMethod(storedChoice, hevyAccountKey);

    // Decompress the stored CSV lazily, only when a branch actually needs it
    // (a token/API-key reload never touches it), and at most once.
    let storedCSVCache: string | null = null;
    let storedCSVLoaded = false;
    const getStoredCSV = (): string | null => {
      if (!storedCSVLoaded) {
        storedCSVCache = getCSVData();
        storedCSVLoaded = true;
      }
      return storedCSVCache;
    };
    const lastCsvPlatform = getLastCsvPlatform();
    const weightUnit = getWeightUnit();

    const resetToPlatform = () => {
      saveSetupComplete(false);
      params.setIsAnalyzing(false);
      params.setLoadingKind(null);
      params.setOnboarding({ intent: 'initial', step: 'platform' });
    };

    // Unified retry wrapper
    const attemptReload = async (
      platform: DataSourceChoice,
      method: LoginMethod | null,
      options: { resetOnError?: boolean } = {}
    ): Promise<boolean> => {
      const resetOnError = options.resetOnError !== false;
      // Platform: Strong / Other - only CSV
      if (platform === 'strong' || platform === 'other' || platform === 'motra') {
        const storedCSV = getStoredCSV();
        if (!storedCSV || lastCsvPlatform !== platform) {
          if (resetOnError) resetToPlatform();
          return false;
        }

        // Awaited: a failed parse resolves false so runPrimaryReload resets
        // to platform instead of stranding the loading overlay.
        return loadCsvAuto(params, {
          platform,
          storedCSV,
          weightUnit,
          clearLoginErrors: () => params.setHevyLoginError(null),
        }, { resetOnError });
      }

      // Platform: Lyfta
      if (platform === 'lyfta') {
        const lyftaApiKey = getLyftaApiKey();

        // Try API key first (preferred for power users)
        if ((method === 'apiKey' || !method) && lyftaApiKey) {
          return loadLyftaFromApiKey(params, lyftaApiKey, { resetOnError });
        }

        // Fallback to CSV
        if (method === 'csv' || !method) {
          const storedCSV = getStoredCSV();
          if (storedCSV && lastCsvPlatform === 'lyfta') {
            return loadCsvAuto(params, {
              platform: 'lyfta',
              storedCSV,
              weightUnit,
              clearLoginErrors: () => params.setLyfatLoginError(null),
            }, { resetOnError });
          }
        }

        // No valid method found
        if (resetOnError) resetToPlatform();
        return false;
      }

      // Platform: Hevy
      if (platform === 'hevy') {
        const hevyProApiKey = getHevyProApiKey();
        const token = getHevyAuthToken();
        const username = getHevyUsernameOrEmail();
        const password = getHevyPassword();
        const hasCredentials = Boolean(username && password);

        // If the user last signed in with a Hevy CSV export, reload that CSV
        // first — a stale saved token / credentials / Pro key from an earlier
        // API session must not silently override the CSV choice (mirrors the
        // Lyfta branch above, where method==='csv' skips the API key).
        if (method === 'csv') {
          const storedCSV = getStoredCSV();
          if (storedCSV && lastCsvPlatform === 'hevy') {
            return loadCsvAuto(params, {
              platform: 'hevy',
              storedCSV,
              weightUnit,
              clearLoginErrors: () => params.setHevyLoginError(null),
            }, { resetOnError });
          }
        }

        // If user last used API key, keep that as the primary path.
        if (method === 'apiKey' && hevyProApiKey) {
          return loadHevyFromProKey(params, hevyProApiKey, { resetOnError });
        }

        // Priority 1: Token (loader internally falls back refresh→credentials
        // on 401; its boolean is the result — no fall-through past it).
        if (token) {
          return loadHevyFromToken(params, token, {
            successMethod: 'saved_auth_token',
            errorMethod: 'saved_auth_token',
          }, { resetOnError });
        }

        // Priority 2: Credentials (auto-relogin)
        if (hasCredentials && username && password) {
          const success = await loadHevyFromCredentials(params, username, password, { resetOnError });
          if (success) return true;
        }

        // Priority 3: API key fallback
        if (hevyProApiKey) {
          return loadHevyFromProKey(params, hevyProApiKey, { resetOnError });
        }

        // Priority 5: CSV fallback
        const storedCSV = getStoredCSV();
        if (storedCSV && lastCsvPlatform === 'hevy') {
          return loadCsvAuto(params, {
            platform: 'hevy',
            storedCSV,
            weightUnit,
            clearLoginErrors: () => params.setHevyLoginError(null),
          }, { resetOnError });
        }

        // Nothing worked
        if (resetOnError) resetToPlatform();
        return false;
      }

      if (resetOnError) resetToPlatform();
      return false;
    };

    // Execute auto-reload — only reload the primary source, not combined sources.
    // Reloading combined sources can cause stale data (e.g., demo CSV from
    // localStorage) to merge with live API data on page refresh.
    const runPrimaryReload = async () => {
      try {
        const accountKey = storedChoice === 'hevy' ? (getHevyUsernameOrEmail() ?? undefined) : undefined;
        const method = getLastLoginMethod(storedChoice, accountKey);
        const success = await attemptReload(storedChoice, method, { resetOnError: false });
        if (!success) {
          resetToPlatform();
        }
      } catch (err) {
        console.error('[StartupAutoLoad] Unexpected failure', err);
        resetToPlatform();
      }
    };

    runPrimaryReload().catch((err) => {
      console.error('[StartupAutoLoad] Unexpected failure', err);
      resetToPlatform();
    });
  }, []);
};
