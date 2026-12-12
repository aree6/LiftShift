import { useMemo } from 'react';
import { endOfDay, startOfDay, subDays } from 'date-fns';
import type { WorkoutSet } from '../../../types';
import type { ExerciseAsset } from '../../../utils/data/exerciseAssets';
import { isWarmupSet } from '../../../utils/analysis/classification';
import { calculateDelta } from '../../../utils/analysis/insights';
import { getRollingWindowStartForMode, getSessionKey, formatLastRollingWindow } from '../../../utils/date/dateUtils';
import { getMuscleVolumeTimeSeries, getMuscleVolumeTimeSeriesDetailed } from '../../../utils/muscle/analytics';
import { getMuscleContributionsFromAsset } from '../../../utils/muscle/analytics';
import { downsampleRollingWeeklySeries } from '../../../utils/muscle/analytics';
import { computationCache } from '../../../utils/storage/computationCache';
import { dashboardCacheKeys } from '../../../utils/storage/cacheKeys';

export type DashboardMuscleGrouping = 'groups' | 'muscles';
export type DashboardMusclePeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'all';

export interface MuscleTrendInsight {
  label: string;
  totalDelta: ReturnType<typeof calculateDelta>;
  biggestMover: { k: string; deltaPercent: number; direction: ReturnType<typeof calculateDelta>['direction'] };
}

export const useDashboardMuscleTrend = (args: {
  fullData: WorkoutSet[];
  assetsMap: Map<string, ExerciseAsset> | null;
  assetsLowerMap: Map<string, ExerciseAsset> | null;
  muscleGrouping: DashboardMuscleGrouping;
  musclePeriod: DashboardMusclePeriod;
  effectiveNow: Date;
  filterCacheKey: string;
  secondarySetMultiplier: number;
}): {
  trendData: any[];
  trendKeys: string[];
  muscleTrendInsight: MuscleTrendInsight | null;
  muscleVsLabel: string;
} => {
  const { fullData, assetsMap, assetsLowerMap, muscleGrouping, musclePeriod, effectiveNow, filterCacheKey, secondarySetMultiplier } = args;

  const activeMuscleSeries = useMemo(() => {
    if (!assetsMap) return { data: [], keys: [] as string[] } as { data: any[]; keys: string[] };
    const useGroups = muscleGrouping === 'groups';
    const cacheKey = dashboardCacheKeys.muscleSeries(filterCacheKey, muscleGrouping, secondarySetMultiplier);
    const base = computationCache.getOrCompute(
      cacheKey,
      fullData,
      () => (useGroups
        ? getMuscleVolumeTimeSeries(fullData, assetsMap, 'weekly', secondarySetMultiplier)
        : getMuscleVolumeTimeSeriesDetailed(fullData, assetsMap, 'weekly', secondarySetMultiplier)),
      { ttl: 10 * 60 * 1000 }
    );

    if (musclePeriod === 'all') {
      return downsampleRollingWeeklySeries(base as any);
    }

    const windowStart = getRollingWindowStartForMode(
      musclePeriod === 'yearly' ? 'yearly' : musclePeriod === 'weekly' ? 'weekly' : 'monthly',
      effectiveNow
    );
    const windowStartTs = windowStart ? windowStart.getTime() : null;
    const windowed = {
      data: windowStartTs ? (base.data || []).filter((row: any) => (typeof row?.timestamp === 'number' ? row.timestamp : 0) >= windowStartTs) : (base.data || []),
      keys: base.keys || [],
    };

    return downsampleRollingWeeklySeries(windowed as any);
  }, [fullData, assetsMap, muscleGrouping, musclePeriod, effectiveNow, filterCacheKey, secondarySetMultiplier]);

  const trendData = activeMuscleSeries.data;

  const trendKeys = useMemo(() => {
    const totals: Record<string, number> = {};
    const keys = activeMuscleSeries.keys;
    trendData.forEach((row: any) => {
      keys.forEach((k: string) => {
        totals[k] = (totals[k] || 0) + (row[k] || 0);
      });
    });
    return [...keys].sort((a, b) => (totals[b] || 0) - (totals[a] || 0)).slice(0, 6);
  }, [trendData, activeMuscleSeries.keys]);

  const muscleTrendInsight = useMemo(() => {
    if (!assetsMap || !assetsLowerMap) return null;
    if (!trendKeys || trendKeys.length === 0) return null;

    const cacheKey = dashboardCacheKeys.muscleTrendInsight(filterCacheKey, muscleGrouping, musclePeriod, secondarySetMultiplier, effectiveNow.getTime());
    return computationCache.getOrCompute(
      cacheKey,
      fullData,
      () => {
        const now = effectiveNow;
        const days = musclePeriod === 'weekly' ? 7 : musclePeriod === 'yearly' ? 365 : 30;
        const currStart = startOfDay(subDays(now, days - 1));
        const prevStart = startOfDay(subDays(currStart, days));
        const prevEnd = endOfDay(subDays(currStart, 1));

        const getWorkoutCountBetween = (start: Date, end: Date) => {
          const sessions = new Set<string>();
          for (const s of fullData) {
            if (isWarmupSet(s)) continue;
            const d = s.parsedDate;
            if (!d) continue;
            if (d < start || d > end) continue;
            const key = getSessionKey(s);
            if (!key) continue;
            sessions.add(key);
          }
          return sessions.size;
        };

        const minWorkoutsRequired = 2;
        const currWorkouts = getWorkoutCountBetween(currStart, now);
        const prevWorkouts = getWorkoutCountBetween(prevStart, prevEnd);
        if (currWorkouts < minWorkoutsRequired || prevWorkouts < minWorkoutsRequired) return null;

        const useGroups = muscleGrouping === 'groups';

        const computeTotals = (start: Date, end: Date) => {
          const totals = new Map<string, number>();
          const add = (k: string, v: number) => totals.set(k, (totals.get(k) || 0) + v);

          for (const s of fullData) {
            if (isWarmupSet(s)) continue;
            const d = s.parsedDate;
            if (!d) continue;
            if (d < start || d > end) continue;
            const name = s.exercise_title || '';
            const asset = assetsMap.get(name) || assetsLowerMap.get(name.toLowerCase());
            if (!asset) continue;

            const contributions = getMuscleContributionsFromAsset(asset, useGroups, { secondarySetMultiplier });
            for (const c of contributions) {
              add(c.muscle, c.sets);
            }
          }

          return totals;
        };

        const currTotals = computeTotals(currStart, now);
        const prevTotals = computeTotals(prevStart, prevEnd);

        const totalLast = trendKeys.reduce((acc, k) => acc + (currTotals.get(k) || 0), 0);
        const totalPrev = trendKeys.reduce((acc, k) => acc + (prevTotals.get(k) || 0), 0);
        const totalDelta = calculateDelta(totalLast, totalPrev);
        const biggestMover = trendKeys
          .map((k) => {
            const curr = currTotals.get(k) || 0;
            const prev = prevTotals.get(k) || 0;
            const delta = calculateDelta(curr, prev);
            return { k, deltaPercent: delta.deltaPercent, direction: delta.direction };
          })
          .sort((a, b) => Math.abs(b.deltaPercent) - Math.abs(a.deltaPercent))[0];

        return { label: formatLastRollingWindow(days), totalDelta, biggestMover };
      },
      { ttl: 10 * 60 * 1000 }
    );
  }, [assetsMap, assetsLowerMap, fullData, effectiveNow, trendKeys, muscleGrouping, musclePeriod, filterCacheKey, secondarySetMultiplier]);

  const muscleVsLabel =
    musclePeriod === 'weekly' ? 'vs prev wk' : musclePeriod === 'yearly' ? 'vs prev yr' : 'vs prev mo';

  return {
    trendData,
    trendKeys,
    muscleTrendInsight,
    muscleVsLabel,
  };
};
