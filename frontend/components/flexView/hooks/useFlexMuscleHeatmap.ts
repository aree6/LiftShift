import { useMemo } from 'react';
import { differenceInCalendarDays } from 'date-fns';

import type { WorkoutSet } from '../../../types';
import { isWarmupSet } from '../../../utils/analysis/classification';
import {
  getExerciseMuscleVolumes,
  lookupExerciseMuscleData,
  toMuscleVolumeMap,
  type ExerciseMuscleData,
} from '../../../utils/muscle/mapping';
import type { FlexMuscleHeatmap } from '../utils/flexViewTypes';
import { computationCache } from '../../../utils/storage/computationCache';
import { flexCacheKeys } from '../../../utils/storage/cacheKeys';

export const computeFlexMuscleHeatmap = (
  data: WorkoutSet[],
  effectiveNow: Date,
  exerciseMuscleData: Map<string, ExerciseMuscleData>,
  secondarySetMultiplier: number = 0.5,
  filterCacheKey: string = 'all',
  assetsVersion: number = 0
): FlexMuscleHeatmap => {
  const cacheKey = `${flexCacheKeys.muscleHeatmap(filterCacheKey)}:${effectiveNow.getTime()}:sec:${secondarySetMultiplier}:assets:${assetsVersion}`;
  return computationCache.getOrCompute(
    cacheKey,
    data,
    () => {
      const ytdStart = new Date(effectiveNow.getFullYear(), 0, 1);
      const daysSinceYtd = Math.max(1, differenceInCalendarDays(effectiveNow, ytdStart) + 1);
      const weeks = Math.max(1, daysSinceYtd / 7);

      const detailed = new Map<string, number>();
      const exerciseCache = new Map<string, ExerciseMuscleData | undefined>();
      const volumeCache = new Map<string, Map<string, number>>();

      const getExerciseData = (title: string): ExerciseMuscleData | undefined => {
        if (!title) return undefined;
        if (exerciseCache.has(title)) return exerciseCache.get(title);
        const exData = lookupExerciseMuscleData(title, exerciseMuscleData);
        exerciseCache.set(title, exData);
        return exData;
      };

      const getVolumes = (title: string): Map<string, number> => {
        const cached = volumeCache.get(title);
        if (cached) return cached;
        const exData = getExerciseData(title);
        const { volumes } = getExerciseMuscleVolumes(exData, secondarySetMultiplier);
        volumeCache.set(title, volumes);
        return volumes;
      };

      for (const s of data) {
        if (isWarmupSet(s)) continue;
        const d = s.parsedDate;
        if (!d) continue;
        if (d < ytdStart || d > effectiveNow) continue;

        const volumes = getVolumes(s.exercise_title || '');
        volumes.forEach((w, svgId) => {
          detailed.set(svgId, (detailed.get(svgId) || 0) + w);
        });
      }

      const totalVolumes = toMuscleVolumeMap(detailed);
      const weeklyVolumes = new Map<string, number>();
      totalVolumes.forEach((total, muscleId) => {
        weeklyVolumes.set(muscleId, Math.round((total / weeks) * 10) / 10);
      });

      const maxVolume = Math.max(1, ...Array.from(weeklyVolumes.values()));
      return { volumes: weeklyVolumes, maxVolume };
    },
    { ttl: 10 * 60 * 1000 },
  );
};

export const useFlexMuscleHeatmap = (
  data: WorkoutSet[],
  effectiveNow: Date,
  exerciseMuscleData: Map<string, ExerciseMuscleData>,
  secondarySetMultiplier: number = 0.5,
  filterCacheKey: string = 'all',
  assetsVersion: number = 0
): FlexMuscleHeatmap =>
  useMemo(
    () =>
      computeFlexMuscleHeatmap(
        data,
        effectiveNow,
        exerciseMuscleData,
        secondarySetMultiplier,
        filterCacheKey,
        assetsVersion,
      ),
    [data, effectiveNow, exerciseMuscleData, secondarySetMultiplier, filterCacheKey, assetsVersion],
  );
