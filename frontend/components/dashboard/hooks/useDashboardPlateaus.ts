import { useMemo } from 'react';
import { subDays } from 'date-fns';
import type { ExerciseStats, WorkoutSet } from '../../../types';
import type { ExerciseTrendMode, WeightUnit } from '../../../utils/storage/localStorage';
import { computationCache } from '../../../utils/storage/computationCache';
import { detectPlateaus } from '../../../utils/analysis/insights';
import { MIN_SESSIONS_FOR_TREND, summarizeExerciseHistory } from '../../../utils/analysis/exerciseTrend';
import { dashboardCacheKeys } from '../../../utils/storage/cacheKeys';

export const useDashboardPlateaus = (args: {
  fullData: WorkoutSet[];
  exerciseStats: ExerciseStats[];
  weightUnit: WeightUnit;
  effectiveNow: Date;
  filterCacheKey: string;
  trendMode?: ExerciseTrendMode;
}) => {
  const { fullData, exerciseStats, weightUnit, effectiveNow, filterCacheKey, trendMode = 'reactive' } = args;

  const plateauAnalysis = useMemo(() => {
    const cacheKey = dashboardCacheKeys.plateauAnalysis(filterCacheKey, weightUnit, trendMode);
    return computationCache.getOrCompute(
      cacheKey,
      fullData,
      () => detectPlateaus(fullData, exerciseStats, weightUnit, trendMode),
      { ttl: 10 * 60 * 1000 }
    );
  }, [fullData, exerciseStats, weightUnit, filterCacheKey, trendMode]);

  const exerciseStatsMap = useMemo(() => {
    const m = new Map<string, ExerciseStats>();
    for (const s of exerciseStats) m.set(s.name, s);
    return m;
  }, [exerciseStats]);

  const summarizedHistoryByExercise = useMemo(() => {
    const m = new Map<string, ReturnType<typeof summarizeExerciseHistory>>();
    for (const stat of exerciseStats) {
      m.set(stat.name, summarizeExerciseHistory(stat.history, { exerciseName: stat.name }));
    }
    return m;
  }, [exerciseStats]);

  const activePlateauExercises = useMemo(() => {
    const activeSince = subDays(effectiveNow, 45);
    return plateauAnalysis.plateauedExercises.filter((p) => {
      const stat = exerciseStatsMap.get(p.exerciseName);
      if (!stat) return false;
      const sessions = summarizedHistoryByExercise.get(p.exerciseName) ?? [];
      const lastDate = sessions[0]?.date ?? null;
      if (!lastDate) return false;
      if (sessions.length < MIN_SESSIONS_FOR_TREND) return false;
      return lastDate >= activeSince;
    });
  }, [plateauAnalysis.plateauedExercises, exerciseStatsMap, summarizedHistoryByExercise, effectiveNow]);

  return { activePlateauExercises };
};
