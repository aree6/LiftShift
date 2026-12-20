import type { WorkoutSet } from '../../../types';
import { identifyPersonalRecords } from './analyticsPersonalRecords';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{ sets?: WorkoutSet[]; source?: WorkoutSet['source'] }>) => void) | null;
  postMessage: (message: { enriched?: WorkoutSet[]; error?: string }) => void;
};

scope.onmessage = (event) => {
  try {
    const sets = Array.isArray(event.data?.sets) ? event.data.sets : [];
    const source = event.data?.source;
    const prepared = source ? sets.map((set) => ({ ...set, source })) : sets;
    scope.postMessage({ enriched: identifyPersonalRecords(prepared) });
  } catch (error) {
    scope.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
