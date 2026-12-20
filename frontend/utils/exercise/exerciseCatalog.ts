import {
  buildExerciseCatalog,
  normalizeExerciseKey,
  type ExerciseCatalog,
  type ExerciseCatalogRow,
  type RawCatalogRow,
} from './exerciseCatalogBuilder';

export type { ExerciseCatalog, ExerciseCatalogRow, RawCatalogRow };
export { buildExerciseCatalog, normalizeExerciseKey };

/**
 * Canonical exercise catalog.
 *
 * `exercises_muscles_and_thumbnail_data.csv` is append-only: the original
 * curated catalog comes first and later datasets (Lyfta/Gymvisual) are
 * appended. A name can therefore appear more than once with different muscle
 * taxonomies and media.
 *
 * This module is the only place that resolves those duplicates. Both
 * `getExerciseAssets()` and `loadExerciseMuscleData()` project this catalog,
 * so they always agree on muscle data and media. The asset map is keyed by
 * observed spellings only: its lookup helper handles case and punctuation via
 * the fingerprint matcher, so it does not need the normalized `key`.
 */

const CSV_URL = `${import.meta.env.BASE_URL}exercises_muscles_and_thumbnail_data.csv`;

let catalogPromise: Promise<ExerciseCatalog> | null = null;

const parseCatalogInWorker = (text: string): Promise<ExerciseCatalogRow[]> =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./exerciseCatalogWorker.ts', import.meta.url), {
      type: 'module',
      name: 'exercise-catalog',
    });
    const cleanup = () => {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };
    worker.onmessage = (event: MessageEvent<{ rows?: ExerciseCatalogRow[]; error?: string }>) => {
      const data = event.data ?? {};
      cleanup();
      if (Array.isArray(data.rows)) resolve(data.rows);
      else reject(new Error(data.error || 'Exercise catalog worker failed'));
    };
    worker.onerror = (event) => {
      cleanup();
      reject(new Error(event.message || 'Exercise catalog worker error'));
    };
    worker.postMessage({ text });
  });

const buildCatalog = (rows: ExerciseCatalogRow[]): ExerciseCatalog => {
  if (rows.length === 0) {
    throw new Error('Exercise catalog is empty or unparseable');
  }
  const byKey = new Map<string, ExerciseCatalogRow>();
  for (const row of rows) byKey.set(row.key, row);
  return { rows, byKey };
};

const parseCatalogText = async (text: string): Promise<ExerciseCatalog> => {
  if (typeof Worker !== 'undefined') {
    try {
      return buildCatalog(await parseCatalogInWorker(text));
    } catch {
      // Fall through to parsing on the main thread if workers are unavailable.
    }
  }
  // Dynamically imported so papaparse ships in its own chunk, loaded only
  // when the catalog is actually needed.
  const { default: Papa } = await import('papaparse');
  const parsed = Papa.parse<RawCatalogRow>(text, {
    header: true,
    skipEmptyLines: true,
  });
  return buildCatalog(buildExerciseCatalog(parsed.data).rows);
};

export const loadExerciseCatalog = async (): Promise<ExerciseCatalog> => {
  if (!catalogPromise) {
    catalogPromise = (async () => {
      const response = await fetch(CSV_URL);
      if (!response.ok) {
        throw new Error(`Failed to load exercise catalog (HTTP ${response.status})`);
      }
      const text = await response.text();
      return parseCatalogText(text);
    })().catch((error) => {
      // Allow a later call to retry instead of caching the failure.
      catalogPromise = null;
      throw error;
    });
  }

  return catalogPromise;
};
