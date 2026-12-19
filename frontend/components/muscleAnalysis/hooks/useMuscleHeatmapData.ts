import { useMemo } from 'react';
import type { WorkoutSet } from '../../../types';
import { computationCache } from '../../../utils/storage/computationCache';
import {
  computeWeeklySetsDashboardData,
  type WeeklySetsDashboardResult,
  type WeeklySetsWindow,
} from '../../../utils/muscle/analytics';
import { toMuscleVolumeMap } from '../../../utils/muscle/mapping';
import { getMuscleRadarSeries } from '../../../utils/muscle/mapping';
import { resolveSelectedSubjectKeys } from '../utils/selectedSubjectKeys';
import type { ExerciseAsset } from '../../../utils/data/exerciseAssets';
import { muscleCacheKeys } from '../../../utils/storage/cacheKeys';

interface UseMuscleHeatmapDataParams {
  data: WorkoutSet[];
  assetsMap: Map<string, ExerciseAsset> | null;
  windowStart: Date | null;
  effectiveNow: Date;
  weeklySetsWindow: WeeklySetsWindow;
  selectedMuscle: string | null;
  filterCacheKey: string;
  secondarySetMultiplier: number;
}

export const useMuscleHeatmapData = ({
  data,
  assetsMap,
  windowStart,
  effectiveNow,
  weeklySetsWindow,
  selectedMuscle,
  filterCacheKey,
  secondarySetMultiplier,
}: UseMuscleHeatmapDataParams) => {
  const getWeeklySetsDashboard = (
    cacheKey: string,
    window: WeeklySetsWindow,
    grouping: 'muscles' | 'groups'
  ): WeeklySetsDashboardResult => {
    const compute = () =>
      computeWeeklySetsDashboardData(data, assetsMap!, effectiveNow, window, grouping, secondarySetMultiplier);

    const cached = computationCache.getOrCompute<WeeklySetsDashboardResult>(
      cacheKey,
      data,
      compute,
      { ttl: 10 * 60 * 1000 }
    );

    // Older dashboard cache entries stored a heatmap-only shape under this key.
    // If we encounter one, force a recompute so tooltip rates are available.
    if (!(cached.weeklyRatesBySubject instanceof Map)) {
      return computationCache.getOrCompute<WeeklySetsDashboardResult>(
        cacheKey,
        data,
        compute,
        { ttl: 10 * 60 * 1000, forceRecompute: true }
      );
    }

    return cached;
  };

  const weeklySetsDashboardMuscles = useMemo(() => {
    if (!assetsMap) return null;

    const window: WeeklySetsWindow = weeklySetsWindow === 'all' ? 'all' : weeklySetsWindow;
    const cacheKey = muscleCacheKeys.weeklySets(filterCacheKey, window, 'muscles', secondarySetMultiplier, effectiveNow.getTime());
    return getWeeklySetsDashboard(cacheKey, window, 'muscles');
  }, [assetsMap, data, effectiveNow, weeklySetsWindow, filterCacheKey, secondarySetMultiplier]);

  const windowedHeatmapData = useMemo(() => {
    if (!assetsMap || !windowStart) return { volumes: new Map<string, number>(), maxVolume: 1 };

    const heatmap = weeklySetsDashboardMuscles?.heatmap ?? { volumes: new Map<string, number>(), maxVolume: 1 };
    const muscleVolumeMap = toMuscleVolumeMap(heatmap.volumes);
    const muscleMaxVolume = Math.max(1, ...(Array.from(muscleVolumeMap.values()) as number[]));
    return { volumes: muscleVolumeMap, maxVolume: muscleMaxVolume };
  }, [assetsMap, windowStart, weeklySetsDashboardMuscles]);

  const muscleVolumes = useMemo(() => windowedHeatmapData.volumes, [windowedHeatmapData]);
  const maxVolume = useMemo(() => Math.max(windowedHeatmapData.maxVolume, 1), [windowedHeatmapData]);

  const selectedSubjectKeys = useMemo(() => {
    return resolveSelectedSubjectKeys({ selectedMuscle });
  }, [selectedMuscle]);

  const muscleRatesMap = useMemo(() => {
    if (!assetsMap || !windowStart) return new Map<string, number>();
    return weeklySetsDashboardMuscles?.weeklyRatesBySubject ?? new Map<string, number>();
  }, [assetsMap, windowStart, weeklySetsDashboardMuscles]);

  const radarData = useMemo(() => getMuscleRadarSeries(muscleRatesMap), [muscleRatesMap]);

  return {
    weeklySetsDashboardMuscles,
    windowedHeatmapData,
    muscleVolumes,
    maxVolume,
    selectedSubjectKeys,
    muscleRatesMap,
    radarData,
  };
};
