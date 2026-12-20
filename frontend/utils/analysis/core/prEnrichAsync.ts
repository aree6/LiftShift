import type { WorkoutSet } from '../../../types';
import { identifyPersonalRecords } from './analyticsPersonalRecords';

const enrichSync = (sets: WorkoutSet[], source?: WorkoutSet['source']): WorkoutSet[] => {
  const prepared = source ? sets.map((set) => ({ ...set, source })) : sets;
  return identifyPersonalRecords(prepared);
};

/**
 * Detect personal records off the main thread. Falls back to the synchronous
 * implementation whenever workers are unavailable or fail.
 */
export const enrichPersonalRecordsAsync = (
  sets: WorkoutSet[],
  source?: WorkoutSet['source'],
): Promise<WorkoutSet[]> => {
  if (typeof Worker === 'undefined') {
    return Promise.resolve(enrichSync(sets, source));
  }

  return new Promise((resolve) => {
    let settled = false;
    let worker: Worker | null = null;
    const finish = (value: WorkoutSet[]) => {
      if (settled) return;
      settled = true;
      try {
        worker?.terminate();
      } catch {}
      worker = null;
      resolve(value);
    };
    const finishSync = () => finish(enrichSync(sets, source));

    try {
      worker = new Worker(new URL('./prEnrichWorker.ts', import.meta.url), {
        type: 'module',
        name: 'pr-enrich',
      });
      worker.onmessage = (event: MessageEvent<{ enriched?: WorkoutSet[]; error?: string }>) => {
        const enriched = event.data?.enriched;
        if (Array.isArray(enriched)) finish(enriched);
        else finishSync();
      };
      worker.onerror = () => finishSync();
      worker.postMessage({ sets, source });
    } catch {
      finishSync();
    }
  });
};
