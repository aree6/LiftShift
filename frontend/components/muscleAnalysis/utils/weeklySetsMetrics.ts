import { differenceInCalendarDays, subDays } from 'date-fns';
import type { WorkoutSet } from '../../../types';
import type { ExerciseAsset } from '../../../utils/data/exerciseAssets';
import type { WeeklySetsWindow } from '../../../utils/muscle/analytics';
import { computeDailySvgMuscleVolumes } from '../../../utils/muscle/volume';
import { formatDeltaPercentage, getDeltaFormatPreset } from '../../../utils/format/deltaFormat';
import { getMuscleIdForDetailedSvgId, MUSCLE_IDS } from '../../../utils/muscle/mapping';
import { computationCache } from '../../../utils/storage/computationCache';

/**
 * Cached base daily SVG muscle volumes.
 *
 * The result depends only on (data, assetsMap, secondarySetMultiplier), so
 * caching it by data hash + assets size + multiplier lets selection/window
 * switches reuse it instead of recomputing from scratch. Callers must not
 * mutate the returned array (current consumers only read/filter/map it).
 */
export const getCachedDailySvgMuscleVolumes = (
  data: WorkoutSet[],
  assetsMap: Map<string, ExerciseAsset>,
  secondarySetMultiplier = 0.5,
) =>
  computationCache.getOrCompute(
    `muscleDailySvgVolumes:v1:assets:${assetsMap.size}:sec:${secondarySetMultiplier}`,
    data,
    () => computeDailySvgMuscleVolumes(data, assetsMap, secondarySetMultiplier),
    { ttl: 10 * 60 * 1000 },
  );


export const aggregateDailyToMuscle = (daily: ReturnType<typeof computeDailySvgMuscleVolumes>) => {
  return daily.map((d) => {
    const muscles = new Map<string, number>();
    for (const [k, v] of d.muscles.entries()) {
      const muscleId = getMuscleIdForDetailedSvgId(k);
      if (!muscleId) continue;
      // computeDailySvgMuscleVolumes can assign the same set contribution to multiple detailed
      // SVG parts for a single anatomical muscle (e.g. Chest -> both pec parts). In muscle
      // mode we want the per-muscle intensity, so we take MAX across detailed parts.
      const prev = muscles.get(muscleId) ?? 0;
      const next = v ?? 0;
      if (next > prev) muscles.set(muscleId, next);
    }
    return { ...d, muscles };
  });
};

export const computeWeeklySetsSummary = (args: {
  assetsMap: Map<string, ExerciseAsset> | null;
  windowStart: Date | null;
  selectedSubjectKeys: string[];
  data: WorkoutSet[];
  effectiveNow: Date;
  secondarySetMultiplier?: number;
}): number | null => {
  const {
    assetsMap,
    windowStart,
    selectedSubjectKeys,
    data,
    effectiveNow,
    secondarySetMultiplier = 0.5,
  } = args;

  if (!assetsMap) return null;
  if (!windowStart) return null;

  const daily = aggregateDailyToMuscle(getCachedDailySvgMuscleVolumes(data, assetsMap, secondarySetMultiplier));

  const getDaySum = (day: { muscles: ReadonlyMap<string, number> }) => {
    if (selectedSubjectKeys.length > 0) {
      let sum = 0;
      for (const k of selectedSubjectKeys) sum += (day.muscles.get(k) ?? 0) as number;
      return sum;
    }

    // When no muscle is selected, return average per muscle
    let sum = 0;
    for (const v of day.muscles.values()) sum += v;
    return sum / MUSCLE_IDS.length;
  };

  const total = daily.reduce((acc, day) => {
    if (day.date < windowStart || day.date > effectiveNow) return acc;
    return acc + getDaySum(day);
  }, 0);

  const days = Math.max(1, differenceInCalendarDays(effectiveNow, windowStart) + 1);
  const weeks = Math.max(1, days / 7);
  return Math.round((total / weeks) * 10) / 10;
};

export interface WeeklySetsDeltaResult {
  current: number;
  previous: number;
  delta: number;
  deltaPercent: number;
  formattedPercent: string;
  direction: 'up' | 'down' | 'same';
}

export const computeWeeklySetsDelta = (args: {
  assetsMap: Map<string, ExerciseAsset> | null;
  windowStart: Date | null;
  weeklySetsWindow: WeeklySetsWindow;
  selectedSubjectKeys: string[];
  data: WorkoutSet[];
  effectiveNow: Date;
  allTimeWindowStart: Date | null;
  secondarySetMultiplier?: number;
}): WeeklySetsDeltaResult | null => {
  const {
    assetsMap,
    windowStart,
    weeklySetsWindow,
    selectedSubjectKeys,
    data,
    effectiveNow,
    allTimeWindowStart,
    secondarySetMultiplier = 0.5,
  } = args;

  if (!assetsMap) return null;
  if (!windowStart) return null;
  if (weeklySetsWindow === 'all') return null;

  const previousNow = windowStart;
  const previousStart =
    weeklySetsWindow === '7d'
      ? subDays(previousNow, 7)
      : weeklySetsWindow === '30d'
        ? subDays(previousNow, 30)
        : subDays(previousNow, 365);

  const clampedPreviousStart = allTimeWindowStart && allTimeWindowStart > previousStart ? allTimeWindowStart : previousStart;

  const daily = aggregateDailyToMuscle(getCachedDailySvgMuscleVolumes(data, assetsMap, secondarySetMultiplier));

  const sumInRange = (start: Date, end: Date) => {
    const total = daily.reduce((acc, day) => {
      if (day.date < start || day.date > end) return acc;
      if (selectedSubjectKeys.length > 0) {
        let sum = 0;
        for (const k of selectedSubjectKeys) sum += (day.muscles.get(k) ?? 0) as number;
        return acc + sum;
      }

      // When no muscle is selected, return average per muscle
      let sum = 0;
      for (const v of day.muscles.values()) sum += v;
      return acc + sum / MUSCLE_IDS.length;
    }, 0);

    const days = Math.max(1, differenceInCalendarDays(end, start) + 1);
    const weeks = Math.max(1, days / 7);
    return total / weeks;
  };

  const current = sumInRange(windowStart, effectiveNow);
  const previous = sumInRange(clampedPreviousStart, previousNow);

  if (previous <= 0) return null;

  const delta = current - previous;
  const deltaPercent = Math.round((delta / previous) * 100);
  const formattedPercent = formatDeltaPercentage(deltaPercent, getDeltaFormatPreset('badge'));

  return {
    current: Math.round(current * 10) / 10,
    previous: Math.round(previous * 10) / 10,
    delta: Math.round(delta * 10) / 10,
    deltaPercent,
    formattedPercent,
    direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'same',
  };
};
