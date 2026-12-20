import type { WeightUnit } from '../../utils/storage/localStorage';
import type { DataSourceChoice } from '../../utils/storage/dataSourceStorage';
import { parseWorkoutCSVAsyncWithUnit, type ParseWorkoutCsvResult } from '../../utils/csv/csvParser';
import { parseMotraCSV } from '../../utils/csv/motraParser';
import { enrichPersonalRecordsAsync } from '../../utils/analysis/core/prEnrichAsync';
import { clearCSVData } from '../../utils/storage/localStorage';
import { saveSetupComplete } from '../../utils/storage/dataSourceStorage';
import { getErrorMessage } from '../ui/appErrorMessages';
import type { StartupAutoLoadParams } from './startupAutoLoadTypes';

interface CsvLoadOptions {
  platform: DataSourceChoice;
  storedCSV: string;
  weightUnit: WeightUnit;
  clearLoginErrors: () => void;
}

interface StartupLoadBehavior {
  resetOnError?: boolean;
}

// Resolves true on success, false on failure. The loader always surfaces its
// error message; resetOnError additionally resets onboarding itself. Callers
// that pass resetOnError:false (startup) can now await and reset on false —
// previously the fire-and-forget promise was swallowed and a failed CSV load
// stranded the cold-start overlay forever.
export const loadCsvAuto = async (
  deps: StartupAutoLoadParams,
  options: CsvLoadOptions,
  behavior: StartupLoadBehavior = {}
): Promise<boolean> => {
  const shouldResetOnError = behavior.resetOnError !== false;
  deps.setLoadingKind('csv');
  deps.setIsAnalyzing(true);
  const startedAt = deps.startProgress();
  void import('../../components/app/preloadableViews')
    .then((m) => m.Dashboard.preload())
    .catch(() => {});
  void import('../../utils/data/exerciseAssets')
    .then((m) => m.getExerciseAssets())
    .catch(() => {});
  void import('../../utils/muscle/mapping')
    .then((m) => m.loadExerciseMuscleData())
    .catch(() => {});

  const isMotraFormat = options.platform === 'motra' || (options.platform === 'other' && options.storedCSV.includes('Workout Start'));
  const parsePromise = isMotraFormat
    ? parseMotraCSV(options.storedCSV, { unit: options.weightUnit })
    : parseWorkoutCSVAsyncWithUnit(options.storedCSV, { unit: options.weightUnit });

  try {
    const result: ParseWorkoutCsvResult = await parsePromise;
    if (result.sets.length === 0 || result.sets.every((s) => !s.parsedDate)) {
      clearCSVData();
      deps.setCsvImportError('No workouts found in your CSV.');
      if (shouldResetOnError) {
        saveSetupComplete(false);
        deps.setOnboarding({ intent: 'initial', step: 'platform' });
      }
      return false;
    }

    const prewarmPromise = import('../../utils/exercise/exercisePrewarm')
      .then((m) => m.prewarmExerciseLookups(result.sets))
      .catch(() => {});
    const [sourced] = await Promise.all([
      enrichPersonalRecordsAsync(result.sets, options.platform),
      prewarmPromise,
    ]);
    deps.setParsedData(sourced);
    options.clearLoginErrors();
    deps.setCsvImportError(null);
    return true;
  } catch (err) {
    clearCSVData();
    deps.setCsvImportError(getErrorMessage(err));
    if (shouldResetOnError) {
      saveSetupComplete(false);
      deps.setOnboarding({ intent: 'initial', step: 'platform' });
    }
    return false;
  } finally {
    deps.finishProgress(startedAt);
  }
};
