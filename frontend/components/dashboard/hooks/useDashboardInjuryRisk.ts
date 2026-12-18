import { useMemo } from 'react';
import type { WorkoutSet } from '../../../types';
import type { ExerciseAsset } from '../../../utils/data/exerciseAssets';
import { computationCache } from '../../../utils/storage/computationCache';
import { createCacheKey, dashboardCacheKeys } from '../../../utils/storage/cacheKeys';
import { computeWeeklySetsDashboardData } from '../../../utils/muscle/analytics/dashboardWeeklySets';
import {
  computeInjuryRisk,
  buildJointDays7d,
  type InjuryRiskResult,
} from '../../../utils/analysis/injury/injuryRisk';

export const useDashboardInjuryRisk = ({
  fullData,
  assetsMap,
  assetsLowerMap,
  effectiveNow,
  filterCacheKey,
  secondarySetMultiplier = 0.5,
}: {
  fullData: WorkoutSet[];
  assetsMap: Map<string, ExerciseAsset> | null;
  assetsLowerMap: Map<string, ExerciseAsset> | null;
  effectiveNow: Date;
  filterCacheKey: string;
  secondarySetMultiplier?: number;
}): { injuryRiskData: InjuryRiskResult[] } => {
  const injuryRiskData = useMemo(() => {
    if (!assetsMap || !assetsLowerMap || fullData.length === 0) return [];

    const cacheKey = createCacheKey('injuryRisk', filterCacheKey, String(secondarySetMultiplier), String(effectiveNow.getTime()));

    return computationCache.getOrCompute<InjuryRiskResult[]>(
      cacheKey,
      fullData,
      () => {
        // Reuse the shared weekly-sets cache instead of recomputing 7d/30d
        // scans separately for injury risk; honor the user's multiplier.
        const computeWindow = (window: '7d' | '30d') =>
          computationCache.getOrCompute(
            dashboardCacheKeys.weeklySets(filterCacheKey, window, 'muscles', secondarySetMultiplier, effectiveNow.getTime()),
            fullData,
            () => computeWeeklySetsDashboardData(
              fullData, assetsMap, effectiveNow, window, 'muscles', secondarySetMultiplier,
            ),
            { ttl: 10 * 60 * 1000 },
          );
        const acute = computeWindow('7d');
        const chronic = computeWindow('30d');
        const jointDays7d = buildJointDays7d(
          fullData, assetsMap, assetsLowerMap, effectiveNow,
        );

        return computeInjuryRisk(
          acute.weeklyRatesBySubject,
          chronic.weeklyRatesBySubject,
          jointDays7d,
        );
      },
      { ttl: 10 * 60 * 1000 },
    );
  }, [fullData, assetsMap, assetsLowerMap, effectiveNow, filterCacheKey, secondarySetMultiplier]);

  return { injuryRiskData };
};
