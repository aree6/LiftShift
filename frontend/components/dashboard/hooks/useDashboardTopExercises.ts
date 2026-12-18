import { useMemo } from 'react';
import { subDays } from 'date-fns';
import type { ExerciseStats, WorkoutSet } from '../../../types';
import { getTopExercisesRadial, getTopExercisesOverTime } from '../../../utils/analysis/core';
import { calculateDelta } from '../../../utils/analysis/insights';
import { isWarmupSet } from '../../../utils/analysis/classification';
import { DEFAULT_CHART_MAX_POINTS, getSessionKey, pickChartAggregation, uniformDownsample } from '../../../utils/date/dateUtils';
import { computationCache } from '../../../utils/storage/computationCache';
import { dashboardCacheKeys } from '../../../utils/storage/cacheKeys';
import { getWindowedWorkoutSets } from '../../../utils/analysis/classification';

const safePct = (n: number, d: number) => (d > 0 ? (n / d) * 100 : 0);

export type DashboardTopExerciseMode = 'all' | 'weekly' | 'monthly' | 'yearly';

export interface TopExerciseCount {
  name: string;
  count: number;
}

export interface TopExercisesInsight {
  windowLabel: string;
  delta: ReturnType<typeof calculateDelta> | null;
  top?: TopExerciseCount;
  topShare: number;
  eligible?: boolean;
}

export const useDashboardTopExercises = (args: {
  fullData: WorkoutSet[];
  exerciseStats: ExerciseStats[];
  topExerciseMode: DashboardTopExerciseMode;
  allAggregationMode: 'daily' | 'weekly' | 'monthly';
  effectiveNow: Date;
  filterCacheKey: string;
}): {
  topExercisesBarData: TopExerciseCount[];
  topExercisesOverTimeData: any;
  topExerciseNames: string[];
  topExercisesInsight: TopExercisesInsight;
} => {
  const { fullData, exerciseStats, topExerciseMode, allAggregationMode, effectiveNow, filterCacheKey } = args;

  const topExercisesData = useMemo(() => getTopExercisesRadial(exerciseStats).slice(0, 4), [exerciseStats]);

  const topExercisesBarData = useMemo(() => {
    const cacheKey = dashboardCacheKeys.topExercisesBar(filterCacheKey, topExerciseMode, effectiveNow.getTime());
    return computationCache.getOrCompute(
      cacheKey,
      fullData,
      () => {
        const now = effectiveNow;
        let start: Date | null = null;
        if (topExerciseMode === 'monthly') start = subDays(now, 30);
        else if (topExerciseMode === 'weekly') start = subDays(now, 7);
        else if (topExerciseMode === 'yearly') start = subDays(now, 365);
        // 'all' => start stays null (use all)
        const counts = new Map<string, number>();
        for (const s of fullData) {
          if (isWarmupSet(s)) continue;
          const d = s.parsedDate;
          if (!d) continue;
          if (start && d < start) continue;
          if (d > now) continue;
          const name = s.exercise_title || 'Unknown';
          counts.set(name, (counts.get(name) || 0) + 1);
        }
        const arr = Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
        arr.sort((a, b) => b.count - a.count);
        return arr.slice(0, 4);
      },
      { ttl: 10 * 60 * 1000 }
    );
  }, [fullData, topExerciseMode, effectiveNow, filterCacheKey]);

  const topExercisesInsight = useMemo(() => {
    const barKey = topExercisesBarData.map((x) => `${x.name}:${x.count}`).join('|');
    const cacheKey = dashboardCacheKeys.topExercisesInsight(filterCacheKey, topExerciseMode, barKey, effectiveNow.getTime());
    return computationCache.getOrCompute(
      cacheKey,
      fullData,
      () => {
        const now = effectiveNow;
        const sumShown = topExercisesBarData.reduce((acc, x) => acc + (x.count || 0), 0);
        const top = topExercisesBarData[0];
        const topShare = sumShown > 0 && top ? safePct(top.count || 0, sumShown) : 0;

        if (topExerciseMode === 'all') {
          return { windowLabel: 'All time', delta: null, top, topShare } as TopExercisesInsight;
        }

        const windowDays = topExerciseMode === 'weekly' ? 7 : topExerciseMode === 'yearly' ? 365 : 30;
        const start = subDays(now, windowDays);
        const prevStart = subDays(now, windowDays * 2);
        const prevEnd = subDays(now, windowDays);

        // One scan computes sets + distinct sessions for both the current and
        // previous windows (previously four separate full-history passes).
        let currentSets = 0;
        let prevSets = 0;
        const currentSessions = new Set<string>();
        const prevSessions = new Set<string>();
        for (const s of fullData) {
          if (isWarmupSet(s)) continue;
          const d = s.parsedDate;
          if (!d) continue;
          const inCurrent = d >= start && d <= now;
          const inPrev = d >= prevStart && d <= prevEnd;
          if (!inCurrent && !inPrev) continue;
          const key = getSessionKey(s);
          if (inCurrent) {
            currentSets += 1;
            if (key) currentSessions.add(key);
          }
          if (inPrev) {
            prevSets += 1;
            if (key) prevSessions.add(key);
          }
        }
        const currentWorkouts = currentSessions.size;
        const prevWorkouts = prevSessions.size;

        const windowLabel = topExerciseMode === 'weekly' ? '7d' : topExerciseMode === 'yearly' ? '365d' : '30d';
        const eligible = currentWorkouts >= 2 && prevWorkouts >= 2;
        const delta = eligible ? calculateDelta(currentSets, prevSets) : null;
        return { windowLabel, delta, top, topShare, eligible } as TopExercisesInsight;
      },
      { ttl: 10 * 60 * 1000 }
    );
  }, [fullData, topExerciseMode, topExercisesBarData, effectiveNow, filterCacheKey]);

  const topExercisesOverTimeData = useMemo(() => {
    const names = (topExercisesBarData.length > 0 ? topExercisesBarData : topExercisesData).map((e) => e.name);
    const rangeMode = topExerciseMode;

    const { filtered, minTs, maxTs } = getWindowedWorkoutSets(fullData, rangeMode as any, effectiveNow, filterCacheKey);

    const preferred: 'daily' | 'weekly' | 'monthly' =
      rangeMode === 'all' ? allAggregationMode : rangeMode === 'yearly' ? allAggregationMode : 'daily';

    const mode: 'daily' | 'weekly' | 'monthly' =
      Number.isFinite(minTs) && Number.isFinite(maxTs) && maxTs > minTs
        ? pickChartAggregation({ minTs, maxTs, preferred, maxPoints: DEFAULT_CHART_MAX_POINTS })
        : preferred;

    const namesKey = names.join('|');
    const cacheKey = dashboardCacheKeys.topExercisesOverTime(filterCacheKey, rangeMode, mode, namesKey, effectiveNow.getTime());
    return uniformDownsample(
      computationCache.getOrCompute(
        cacheKey,
        fullData,
        () => getTopExercisesOverTime(filtered, names, mode as any),
        { ttl: 10 * 60 * 1000 }
      ),
      DEFAULT_CHART_MAX_POINTS
    );
  }, [fullData, topExercisesBarData, topExercisesData, topExerciseMode, allAggregationMode, effectiveNow, filterCacheKey]);

  const topExerciseNames = useMemo(
    () => (topExercisesBarData.length > 0 ? topExercisesBarData : topExercisesData).map((e) => e.name),
    [topExercisesBarData, topExercisesData]
  );

  return {
    topExercisesBarData,
    topExercisesOverTimeData,
    topExerciseNames,
    topExercisesInsight,
  };
};
