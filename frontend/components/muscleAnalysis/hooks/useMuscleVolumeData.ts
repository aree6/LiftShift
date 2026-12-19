import { useState, useEffect, useMemo, useCallback } from 'react';
import { WorkoutSet } from '../../../types';
import {
  loadExerciseMuscleData,
  calculateMuscleVolume,
  SVG_MUSCLE_NAMES,
  ExerciseMuscleData,
  getVolumeColor,
  lookupExerciseMuscleData,
  toMuscleVolumeMap,
} from '../../../utils/muscle/mapping';
import { toMuscleVolumeMapSum } from '../../../utils/muscle/volume/muscleVolumeUtils';
import { getExerciseAssets, ExerciseAsset } from '../../../utils/data/exerciseAssets';
import { getEffectiveNowFromWorkoutData } from '../../../utils/date/dateUtils';
import { subDays } from 'date-fns';
import { WeeklySetsWindow } from '../../../utils/muscle/analytics';

export interface UseMuscleVolumeDataProps {
  data: WorkoutSet[];
  lifetimeData: WorkoutSet[];
  weeklySetsWindow: WeeklySetsWindow;
  now?: Date;
  secondarySetMultiplier?: number;
}

export interface UseMuscleVolumeDataReturn {
  exerciseMuscleData: Map<string, ExerciseMuscleData>;
  isLoading: boolean;
  assetsMap: Map<string, ExerciseAsset> | null;
  windowStart: Date | null;
  breakdownStart: Date | null;
  effectiveNow: Date;
  allTimeWindowStart: Date | null;
  /** Lifetime total sets per muscle ID (all-time, sum-aggregated) */
  lifetimeMuscleVolumes: Map<string, number>;
  getChipTextColor: (sets: number, maxSets: number) => string;
}

export function useMuscleVolumeData({
  data,
  lifetimeData,
  weeklySetsWindow,
  now,
  secondarySetMultiplier = 0.5,
}: UseMuscleVolumeDataProps): UseMuscleVolumeDataReturn {
  const [exerciseMuscleData, setExerciseMuscleData] = useState<Map<string, ExerciseMuscleData>>(new Map());
  const [lifetimeMuscleVolumes, setLifetimeMuscleVolumes] = useState<Map<string, number>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const [assetsMap, setAssetsMap] = useState<Map<string, ExerciseAsset> | null>(null);

  const effectiveNow = useMemo(() => now ?? getEffectiveNowFromWorkoutData(data), [now, data]);

  const allTimeWindowStart = useMemo(() => {
    let start: Date | null = null;
    for (const s of data) {
      const d = s.parsedDate;
      if (!d) continue;
      if (!start || d < start) start = d;
    }
    return start;
  }, [data]);

  const windowStart = useMemo(() => {
    if (!allTimeWindowStart) return null;
    if (weeklySetsWindow === 'all') return allTimeWindowStart;

    // Show current period + previous period (2x window) for better visual comparison
    const candidate =
      weeklySetsWindow === '7d'
        ? subDays(effectiveNow, 14)   // current week + previous week
        : weeklySetsWindow === '30d'
          ? subDays(effectiveNow, 60) // current month + previous month
          : subDays(effectiveNow, 730); // current year + previous year

    // Clamp to the user's first workout date so we don't include pre-history empty time.
    return allTimeWindowStart > candidate ? allTimeWindowStart : candidate;
  }, [weeklySetsWindow, effectiveNow, allTimeWindowStart]);

  // Exercise list breakdown uses exact window (not 2x) to match weekly rate.
  const breakdownStart = useMemo(() => {
    if (!allTimeWindowStart) return null;
    if (weeklySetsWindow === 'all') return allTimeWindowStart;
    const candidate =
      weeklySetsWindow === '7d'
        ? subDays(effectiveNow, 7)
        : weeklySetsWindow === '30d'
          ? subDays(effectiveNow, 30)
          : subDays(effectiveNow, 365);
    return allTimeWindowStart > candidate ? allTimeWindowStart : candidate;
  }, [weeklySetsWindow, effectiveNow, allTimeWindowStart]);

  const getChipTextColor = useCallback((sets: number, maxSets: number): string => {
    const ratio = sets / Math.max(maxSets, 1);
    return ratio >= 0.55 ? '#ffffff' : '#0f172a';
  }, []);

  // Load exercise muscle data and assets on mount
  useEffect(() => {
    loadExerciseMuscleData().then(loadedData => {
      setExerciseMuscleData(loadedData);
      setIsLoading(false);
    });
    getExerciseAssets()
      .then(m => setAssetsMap(m))
      .catch(() => setAssetsMap(new Map()));
  }, []);

  useEffect(() => {
    if (exerciseMuscleData.size === 0 || lifetimeData.length === 0) {
      setLifetimeMuscleVolumes(new Map());
      return;
    }

    calculateMuscleVolume(lifetimeData, exerciseMuscleData, secondarySetMultiplier).then((allTimeVolume) => {
      const detailedSets = new Map<string, number>();
      allTimeVolume.forEach((entry, svgId) => {
        detailedSets.set(svgId, entry.sets);
      });
      setLifetimeMuscleVolumes(toMuscleVolumeMapSum(detailedSets));
    });
  }, [lifetimeData, exerciseMuscleData, secondarySetMultiplier]);

  return {
    exerciseMuscleData,
    isLoading,
    assetsMap,
    windowStart,
    breakdownStart,
    effectiveNow,
    allTimeWindowStart,
    lifetimeMuscleVolumes,
    getChipTextColor,
  };
}
