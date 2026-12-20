import { useState, useEffect, useMemo, useCallback } from 'react';
import { WorkoutSet } from '../../../types';
import {
  loadExerciseMuscleData,
  getCachedExerciseMuscleData,
  calculateMuscleVolume,
  SVG_MUSCLE_NAMES,
  ExerciseMuscleData,
  getVolumeColor,
  lookupExerciseMuscleData,
  toMuscleVolumeMap,
} from '../../../utils/muscle/mapping';
import { toMuscleVolumeMapSum } from '../../../utils/muscle/volume/muscleVolumeUtils';
import { getExerciseAssets, getCachedExerciseAssets, ExerciseAsset } from '../../../utils/data/exerciseAssets';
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

// Cache lifetime muscle volume totals across tab unmount/remounts. The
// lifetimeData array identity is stable between data loads.
const lifetimeVolumeCache = new WeakMap<WorkoutSet[], Map<number, Map<string, number>>>();

export function useMuscleVolumeData({
  data,
  lifetimeData,
  weeklySetsWindow,
  now,
  secondarySetMultiplier = 0.5,
}: UseMuscleVolumeDataProps): UseMuscleVolumeDataReturn {
  const [exerciseMuscleData, setExerciseMuscleData] = useState<Map<string, ExerciseMuscleData>>(
    () => getCachedExerciseMuscleData() ?? new Map(),
  );
  const [lifetimeMuscleVolumes, setLifetimeMuscleVolumes] = useState<Map<string, number>>(() => {
    const cached = lifetimeVolumeCache.get(lifetimeData)?.get(secondarySetMultiplier);
    return cached ?? new Map();
  });
  const [isLoading, setIsLoading] = useState(() => !getCachedExerciseMuscleData() || !getCachedExerciseAssets());
  const [assetsMap, setAssetsMap] = useState<Map<string, ExerciseAsset> | null>(() => getCachedExerciseAssets());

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
    let cancelled = false;
    loadExerciseMuscleData().then(loadedData => {
      if (cancelled) return;
      setExerciseMuscleData(loadedData);
      setIsLoading(false);
    });
    getExerciseAssets()
      .then(m => { if (!cancelled) setAssetsMap(m); })
      .catch(() => { if (!cancelled) setAssetsMap(new Map()); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (exerciseMuscleData.size === 0 || lifetimeData.length === 0) {
      setLifetimeMuscleVolumes(new Map());
      return;
    }

    const cached = lifetimeVolumeCache.get(lifetimeData)?.get(secondarySetMultiplier);
    if (cached) {
      setLifetimeMuscleVolumes(cached);
      return;
    }

    let cancelled = false;
    calculateMuscleVolume(lifetimeData, exerciseMuscleData, secondarySetMultiplier).then((allTimeVolume) => {
      if (cancelled) return;
      const detailedSets = new Map<string, number>();
      allTimeVolume.forEach((entry, svgId) => {
        detailedSets.set(svgId, entry.sets);
      });
      const result = toMuscleVolumeMapSum(detailedSets);
      let byMultiplier = lifetimeVolumeCache.get(lifetimeData);
      if (!byMultiplier) {
        byMultiplier = new Map();
        lifetimeVolumeCache.set(lifetimeData, byMultiplier);
      }
      byMultiplier.set(secondarySetMultiplier, result);
      setLifetimeMuscleVolumes(result);
    });
    return () => { cancelled = true; };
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
