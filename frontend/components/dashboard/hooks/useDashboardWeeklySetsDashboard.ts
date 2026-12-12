import { useMemo } from 'react';
import type { WorkoutSet } from '../../../types';
import type { ExerciseAsset } from '../../../utils/data/exerciseAssets';
import {
  computeWeeklySetsDashboardData,
  type WeeklySetsGrouping,
  type WeeklySetsDashboardResult,
  type WeeklySetsWindow,
} from '../../../utils/muscle/analytics';
import { computationCache } from '../../../utils/storage/computationCache';
import { dashboardCacheKeys } from '../../../utils/storage/cacheKeys';

export const useDashboardWeeklySetsDashboard = (args: {
  assetsMap: Map<string, ExerciseAsset> | null;
  fullData: WorkoutSet[];
  effectiveNow: Date;
  muscleCompQuick: WeeklySetsWindow;
  compositionGrouping: WeeklySetsGrouping;
  filterCacheKey: string;
  secondarySetMultiplier: number;
}): {
  weeklySetsDashboard: {
    heatmap: { volumes: Map<string, number>; maxVolume: number };
    windowStart: Date | null;
  };
} => {
  const { assetsMap, fullData, effectiveNow, muscleCompQuick, compositionGrouping, filterCacheKey, secondarySetMultiplier } = args;

  const weeklySetsDashboard = useMemo(() => {
    if (!assetsMap) {
      return {
        heatmap: { volumes: new Map<string, number>(), maxVolume: 1 },
        windowStart: null as Date | null,
      };
    }

    const cacheKey = dashboardCacheKeys.weeklySets(filterCacheKey, muscleCompQuick, compositionGrouping, secondarySetMultiplier, effectiveNow.getTime());
    const computed = computationCache.getOrCompute<WeeklySetsDashboardResult>(
      cacheKey,
      fullData,
      () => computeWeeklySetsDashboardData(
        fullData,
        assetsMap,
        effectiveNow,
        muscleCompQuick,
        compositionGrouping,
        secondarySetMultiplier
      ),
      { ttl: 10 * 60 * 1000 }
    );
    return {
      heatmap: computed.heatmap,
      windowStart: computed.windowStart,
    };
  }, [assetsMap, fullData, effectiveNow, muscleCompQuick, compositionGrouping, filterCacheKey, secondarySetMultiplier]);

  return { weeklySetsDashboard };
};
