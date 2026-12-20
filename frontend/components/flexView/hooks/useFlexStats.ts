import { useMemo } from 'react';
import { getMonth } from 'date-fns';

import type { DailySummary, WorkoutSet } from '../../../types';
import { getDailySummaries } from '../../../utils/analysis/core';
import { getWeeklyVolumeSetWeight, isWarmupSet } from '../../../utils/analysis/classification';
import { getSessionKey } from '../../../utils/date/dateUtils';
import { getDisplayVolume } from '../../../utils/format/volumeDisplay';
import { normalizeMuscleGroup, type NormalizedMuscleGroup } from '../../../utils/muscle/analytics';
import type { WeightUnit } from '../../../utils/storage/localStorage';
import type { ExerciseAssetLookup } from '../../../utils/exercise/exerciseAssetLookup';
import type { FlexStats } from '../utils/flexViewTypes';
import { computationCache } from '../../../utils/storage/computationCache';
import { flexCacheKeys } from '../../../utils/storage/cacheKeys';

const FLEX_STATS_TTL = 10 * 60 * 1000;

interface UseFlexStatsArgs {
  data: WorkoutSet[];
  weightUnit: WeightUnit;
  dailySummaries?: DailySummary[];
  assetLookup: ExerciseAssetLookup;
  effectiveNow: Date;
  secondarySetMultiplier: number;
  filterCacheKey?: string;
  assetsVersion?: number;
}

export const computeFlexStats = ({
  data,
  weightUnit,
  dailySummaries,
  assetLookup,
  effectiveNow,
  secondarySetMultiplier,
  filterCacheKey,
  assetsVersion = 0,
}: UseFlexStatsArgs): FlexStats => {
  if (data.length === 0) {
    return {
      totalVolume: 0,
      totalVolumeKg: 0,
      totalSets: 0,
      totalReps: 0,
      totalDuration: 0,
      totalWorkouts: 0,
      topExercises: [],
      monthlyData: Array.from({ length: 12 }, (_, idx) => ({ month: idx, workouts: 0 })),
      muscleData: [],
    };
  }

  const cacheKey = `${flexCacheKeys.flexStats(filterCacheKey ?? 'all')}:${weightUnit}:${effectiveNow.getFullYear()}:sec:${secondarySetMultiplier}:assets:${assetsVersion}`;
  return computationCache.getOrCompute(
    cacheKey,
    data,
    () => {
      let totalVolumeKg = 0;
      let totalReps = 0;
      let totalDuration = 0;
      let totalSets = 0;
      const sessions = new Set<string>();
      const exerciseCounts = new Map<string, number>();
      const muscleGroups = new Map<NormalizedMuscleGroup, number>();
      const monthlyWorkoutsByYear = new Map<number, Map<number, Set<string>>>();
      const assetCache = new Map<string, ReturnType<ExerciseAssetLookup['getAsset']>>();

      const getAssetForExercise = (name: string): ReturnType<ExerciseAssetLookup['getAsset']> | undefined => {
        if (!name) return undefined;
        if (assetCache.has(name)) return assetCache.get(name);
        const asset = assetLookup.getAsset(name);
        assetCache.set(name, asset);
        return asset;
      };

      for (const set of data) {
        if (isWarmupSet(set)) continue;
        totalVolumeKg += (set.weight_kg || 0) * (set.reps || 0);
        totalReps += set.reps || 0;
        totalSets += getWeeklyVolumeSetWeight(set);

        const sessionKey = getSessionKey(set);
        if (sessionKey) sessions.add(sessionKey);

        const exerciseName = set.exercise_title || '';
        if (exerciseName) {
          exerciseCounts.set(exerciseName, (exerciseCounts.get(exerciseName) || 0) + 1);
        }

        if (set.parsedDate) {
          if (sessionKey) {
            const year = set.parsedDate.getFullYear();
            const month = getMonth(set.parsedDate);
            let yearMap = monthlyWorkoutsByYear.get(year);
            if (!yearMap) {
              yearMap = new Map();
              monthlyWorkoutsByYear.set(year, yearMap);
            }
            let monthSet = yearMap.get(month);
            if (!monthSet) {
              monthSet = new Set();
              yearMap.set(month, monthSet);
            }
            monthSet.add(sessionKey);
          }

          const asset = getAssetForExercise(exerciseName);
          if (asset) {
            const primaryMuscle = normalizeMuscleGroup(asset.primary_muscle);
            if (primaryMuscle !== 'Cardio') {
              if (primaryMuscle === 'Full Body') {
                const groups: NormalizedMuscleGroup[] = ['Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core'];
                for (const g of groups) {
                  muscleGroups.set(g, (muscleGroups.get(g) || 0) + 1);
                }
              } else {
                muscleGroups.set(primaryMuscle, (muscleGroups.get(primaryMuscle) || 0) + 1);
              }
            }
            const secondary = asset.secondary_muscle;
            if (secondary && secondary !== 'None') {
              for (const s of secondary.split(',')) {
                const secGroup = normalizeMuscleGroup(s.trim());
                if (secGroup !== 'Cardio' && secGroup !== 'Other' && secGroup !== 'Full Body') {
                  muscleGroups.set(secGroup, (muscleGroups.get(secGroup) || 0) + secondarySetMultiplier);
                }
              }
            }
          }
        }
      }

      const effectiveSummaries = dailySummaries ?? getDailySummaries(data);
      totalDuration = effectiveSummaries.reduce((sum, d) => sum + d.durationMinutes, 0);

      const topExercises = Array.from(exerciseCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, count]) => {
          const asset = getAssetForExercise(name);
          return {
            name,
            count,
            thumbnail: asset?.thumbnail,
          };
        });

      const selectedYear = effectiveNow.getFullYear();
      const currentYearMonthlyWorkouts = monthlyWorkoutsByYear.get(selectedYear) || new Map();
      const monthlyData = Array.from({ length: 12 }, (_, idx) => ({
        month: idx,
        workouts: currentYearMonthlyWorkouts.get(idx)?.size || 0,
      }));

      const muscleData = Array.from(muscleGroups.entries()).map(([group, sets]) => ({
        group,
        sets: Math.round(sets),
      }));

      return {
        totalVolume: getDisplayVolume(totalVolumeKg, weightUnit, { round: 'int' }),
        totalVolumeKg,
        totalSets,
        totalReps,
        totalDuration,
        totalWorkouts: sessions.size,
        topExercises,
        monthlyData,
        muscleData,
      };
    },
    { ttl: FLEX_STATS_TTL },
  );
};

export const useFlexStats = (args: UseFlexStatsArgs): FlexStats => {
  const {
    data,
    weightUnit,
    dailySummaries,
    assetLookup,
    effectiveNow,
    secondarySetMultiplier,
    filterCacheKey,
    assetsVersion = 0,
  } = args;
  return useMemo(
    () => computeFlexStats(args),
    [data, weightUnit, dailySummaries, assetLookup, effectiveNow, secondarySetMultiplier, filterCacheKey, assetsVersion],
  );
};
