import { WorkoutSet } from '../../types';
import { lyfatBackendGetSets } from '../../utils/api/lyfataBackend';
import { identifyPersonalRecords } from '../../utils/analysis/core';
import { saveSetupComplete } from '../../utils/storage/dataSourceStorage';
import { hydrateBackendWorkoutSetsWithSource } from '../auth/hydrateBackendWorkoutSets';
import { reportHistoryTruncation } from '../state/historyTruncation';
import { getLyfatErrorMessage } from '../ui/appErrorMessages';
import type { StartupAutoLoadParams } from './startupAutoLoadTypes';

interface StartupLoadBehavior {
  resetOnError?: boolean;
}

// Resolves true on success, false on failure (error always surfaced; see
// loadCsvAuto for why propagation matters to the startup caller).
export const loadLyftaFromApiKey = async (
  deps: StartupAutoLoadParams,
  apiKey: string,
  behavior: StartupLoadBehavior = {}
): Promise<boolean> => {
  const shouldResetOnError = behavior.resetOnError !== false;
  deps.setLoadingKind('lyfta');
  deps.setIsAnalyzing(true);
  const startedAt = deps.startProgress();

  try {
    const resp = await lyfatBackendGetSets<WorkoutSet>(apiKey);
    reportHistoryTruncation(resp.meta);
    const sets = resp.sets ?? [];

    // Instant processing
    const hydrated = hydrateBackendWorkoutSetsWithSource(sets, 'lyfta');

    if (hydrated.length === 0 || hydrated.every((s) => !s.parsedDate)) {
      deps.setLyfatLoginError('Lyfta data could not be parsed. Please try syncing again.');
      if (shouldResetOnError) {
        saveSetupComplete(false);
        deps.setOnboarding({ intent: 'initial', step: 'platform' });
      }
      return false;
    }

    const enriched = identifyPersonalRecords(hydrated);
    deps.setParsedData(enriched);
    deps.setLyfatLoginError(null);
    deps.setCsvImportError(null);
    return true;
  } catch (err) {
    deps.setLyfatLoginError(getLyfatErrorMessage(err));
    if (shouldResetOnError) {
      saveSetupComplete(false);
      deps.setOnboarding({ intent: 'initial', step: 'platform' });
    }
    return false;
  } finally {
    deps.finishProgress(startedAt);
  }
};
