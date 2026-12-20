import type { WorkoutSet } from '../../types';
import { getCachedExerciseAssets, type ExerciseAsset } from '../data/exerciseAssets';
import { getCachedExerciseMuscleData, seedExerciseMuscleLookupResults } from '../muscle/mapping/exerciseMuscleData';
import { normalizeExerciseKey } from './exerciseCatalog';
import { stripExerciseSourceLabel } from './exerciseSourceLabel';
import type { ExerciseNameResolution } from './exerciseNameResolver';
import { getExerciseAssetPrewarmQueries, seedExerciseAssetLookupResults } from './exerciseAssetLookup';
import { seedAssetNameResolutions } from './assetNameResolver';

const runWorker = (url: URL, name: string, payload: unknown): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const worker = new Worker(url, { type: 'module', name });
    const cleanup = () => {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };
    worker.onmessage = (event: MessageEvent<{ results?: unknown; error?: string }>) => {
      const data = event.data ?? {};
      cleanup();
      if (Array.isArray(data.results)) resolve(data.results);
      else reject(new Error(data.error || `${name} worker failed`));
    };
    worker.onerror = (event) => {
      cleanup();
      reject(new Error(event.message || `${name} worker error`));
    };
    worker.postMessage(payload);
  });

const resolveNamesInWorker = (
  names: string[],
  queries: string[],
  primaryMuscles?: string[],
  secondaryMuscles?: string[],
): Promise<ExerciseNameResolution[]> =>
  runWorker(new URL('./assetNameWorker.ts', import.meta.url), 'asset-name-resolve', {
    names,
    queries,
    primaryMuscles,
    secondaryMuscles,
  }) as Promise<ExerciseNameResolution[]>;

const prewarmAssetMap = async (assetsMap: Map<string, ExerciseAsset>, sets: WorkoutSet[]) => {
  const rawNames = new Set<string>();
  for (const set of sets) {
    if (set.exercise_title) rawNames.add(set.exercise_title);
  }
  const rawList = Array.from(rawNames);

  const fingerprintQueries = getExerciseAssetPrewarmQueries(assetsMap, rawList);
  const fingerprintPromise = fingerprintQueries.length > 0
    ? (runWorker(new URL('./assetResolveWorker.ts', import.meta.url), 'asset-resolve', {
        names: Array.from(assetsMap.keys()),
        queries: fingerprintQueries,
      }) as Promise<Array<string | null>>).then((resolved) => {
        const resolvedMap = new Map<string, string | null>();
        fingerprintQueries.forEach((query, index) => resolvedMap.set(query, resolved[index] ?? null));
        seedExerciseAssetLookupResults(assetsMap, rawList, resolvedMap);
      })
    : Promise.resolve();

  const nameQueries = Array.from(new Set(
    rawList
      .map((raw) => stripExerciseSourceLabel(raw))
      .filter(Boolean),
  ));
  const namePromise = nameQueries.length > 0
    ? resolveNamesInWorker(Array.from(assetsMap.keys()), nameQueries).then((resolutions) => {
        const map = new Map<string, ExerciseNameResolution>();
        nameQueries.forEach((query, index) => {
          if (resolutions[index]) map.set(query, resolutions[index]);
        });
        seedAssetNameResolutions(assetsMap, map);
      })
    : Promise.resolve();

  await Promise.all([fingerprintPromise, namePromise]);
};

const prewarmMuscleLookups = async (sets: WorkoutSet[]) => {
  const muscleData = getCachedExerciseMuscleData();
  if (!muscleData || muscleData.size === 0) return;

  const missingByNormalized = new Map<string, string[]>();
  for (const set of sets) {
    const raw = set.exercise_title || '';
    if (!raw) continue;
    const normalized = stripExerciseSourceLabel(raw);
    if (!normalized) continue;
    if (muscleData.get(normalized.toLowerCase()) ?? muscleData.get(normalizeExerciseKey(normalized))) continue;
    const raws = missingByNormalized.get(normalized);
    if (raws) raws.push(raw);
    else missingByNormalized.set(normalized, [raw]);
  }
  const queries = Array.from(missingByNormalized.keys());
  if (queries.length === 0) return;

  const canonicalNames: string[] = [];
  const primaryMuscles: string[] = [];
  const secondaryMuscles: string[] = [];
  for (const data of new Set(muscleData.values())) {
    canonicalNames.push(data.name);
    primaryMuscles.push(data.primary_muscle);
    secondaryMuscles.push(data.secondary_muscle);
  }
  const resolutions = await resolveNamesInWorker(canonicalNames, queries, primaryMuscles, secondaryMuscles);
  type MuscleEntry = NonNullable<ReturnType<typeof muscleData.get>>;
  const results = new Map<string, MuscleEntry | null>();
  queries.forEach((query, index) => {
    const resolution = resolutions[index];
    let resolved: MuscleEntry | null = null;
    if (resolution && resolution.method !== 'none' && resolution.name) {
      const found =
        muscleData.get(resolution.name.toLowerCase()) ??
        muscleData.get(normalizeExerciseKey(resolution.name));
      resolved = found ?? null;
    }
    for (const raw of missingByNormalized.get(query) ?? []) results.set(raw, resolved);
  });
  seedExerciseMuscleLookupResults(muscleData, results);
};

/**
 * Resolve fuzzy exercise titles off the main thread while an import is still
 * completing so the dashboard/history resolvers start from warm caches.
 * Only runs when the catalog and muscle data have already finished loading.
 */
export const prewarmExerciseLookups = async (sets: WorkoutSet[]): Promise<void> => {
  if (!sets.length || typeof Worker === 'undefined') return;
  try {
    const assetsMap = getCachedExerciseAssets();
    if (assetsMap) await prewarmAssetMap(assetsMap, sets);
  } catch {
    // Best-effort: lazy resolvers compute on demand if prewarming fails.
  }
  // The muscle heatmap resolver is only needed after the dashboard paints;
  // warm it off the critical boot path.
  window.setTimeout(() => {
    void prewarmMuscleLookups(sets).catch(() => {});
  }, 300);
};
