import type { WorkoutSet } from '../../../types';
import type { ExerciseAsset } from '../../data/exerciseAssets';
import { roundTo } from '../../format/formatters';
import { formatDayContraction } from '../../date/dateUtils';
import { toLocalDateKey } from '../../date/dateKeys';
import { getMuscleContributionsFromAsset } from './muscleContributions';
import { isWarmupSet, getWeeklyVolumeSetWeight } from '../../analysis/classification';
import { getAssetNameResolver } from '../../exercise/assetNameResolver';
import { stripExerciseSourceLabel } from '../../exercise/exerciseSourceLabel';
import type { MuscleTimeSeriesEntry, MuscleTimeSeriesResult } from './muscleAnalytics';

let assetLowerCache: Map<string, ExerciseAsset> | null = null;
let assetCacheRef: Map<string, ExerciseAsset> | null = null;
let lookupResultRef: Map<string, ExerciseAsset> | null = null;
let lookupResultCache = new Map<string, ExerciseAsset | null>();

export function getLowerMap(assetsMap: Map<string, ExerciseAsset>): Map<string, ExerciseAsset> {
  if (assetCacheRef === assetsMap && assetLowerCache) return assetLowerCache;

  assetLowerCache = new Map();
  assetsMap.forEach((v, k) => assetLowerCache!.set(k.toLowerCase(), v));
  assetCacheRef = assetsMap;
  return assetLowerCache;
}

export function lookupAsset(
  name: string,
  assetsMap: Map<string, ExerciseAsset>,
  lowerMap: Map<string, ExerciseAsset>
): ExerciseAsset | undefined {
  if (!name) return undefined;
  if (lookupResultRef !== assetsMap) {
    lookupResultRef = assetsMap;
    lookupResultCache = new Map();
  }
  const cached = lookupResultCache.get(name);
  if (cached !== undefined) return cached ?? undefined;

  const remember = (asset: ExerciseAsset | undefined): ExerciseAsset | undefined => {
    if (lookupResultCache.size < 8192) lookupResultCache.set(name, asset ?? null);
    return asset;
  };

  const normalizedName = stripExerciseSourceLabel(name);

  // Fast path: exact match
  const exact = assetsMap.get(normalizedName);
  if (exact) return remember(exact);

  // Fast path: case-insensitive match
  const lower = lowerMap.get(normalizedName.toLowerCase());
  if (lower) return remember(lower);

  // Fallback: fuzzy matching
  const resolution = getAssetNameResolver(assetsMap).resolve(normalizedName);

  if (resolution.method !== 'none' && resolution.name) {
    return remember(assetsMap.get(resolution.name) ?? lowerMap.get(resolution.name.toLowerCase()));
  }

  return remember(undefined);
}

/**
 * Builds a simple daily time series (no rolling, just per-day totals).
 * Used for the 'daily' period option.
 */
export function buildSimpleDailyTimeSeries(
  data: WorkoutSet[],
  assetsMap: Map<string, ExerciseAsset>,
  useGroups: boolean,
  secondarySetMultiplier: number = 0.5
): MuscleTimeSeriesResult {
  const lowerMap = getLowerMap(assetsMap);
  const grouped = new Map<string, {
    timestamp: number;
    label: string;
    volumes: Map<string, number>;
  }>();

  for (const set of data) {
    if (!set.parsedDate) continue;
    if (isWarmupSet(set)) continue;

    const name = set.exercise_title || '';
    const asset = lookupAsset(name, assetsMap, lowerMap);
    if (!asset) continue;

    const contributions = getMuscleContributionsFromAsset(asset, useGroups, { secondarySetMultiplier });
    if (contributions.length === 0) continue;

    const factor = getWeeklyVolumeSetWeight(set);
    if (factor <= 0) continue;

    const pd = set.parsedDate;
    const dateKey = toLocalDateKey(pd);

    let bucket = grouped.get(dateKey);
    if (!bucket) {
      const dayStart = new Date(pd.getFullYear(), pd.getMonth(), pd.getDate());
      const label = formatDayContraction(dayStart);
      bucket = { timestamp: dayStart.getTime(), label, volumes: new Map() };
      grouped.set(dateKey, bucket);
    }

    for (const { muscle, sets } of contributions) {
      bucket.volumes.set(muscle, (bucket.volumes.get(muscle) ?? 0) + sets * factor);
    }
  }

  // Sort by timestamp and extract keys
  const entries = Array.from(grouped.values()).sort((a, b) => a.timestamp - b.timestamp);
  const keysSet = new Set<string>();
  for (const e of entries) {
    for (const k of e.volumes.keys()) keysSet.add(k);
  }
  const keys = Array.from(keysSet);

  const series: MuscleTimeSeriesEntry[] = entries.map((e) => {
    const row: MuscleTimeSeriesEntry = {
      timestamp: e.timestamp,
      dateFormatted: e.label,
    };
    for (const k of keys) {
      row[k] = roundTo(e.volumes.get(k) ?? 0, 1);
    }
    return row;
  });

  return { data: series, keys };
}
