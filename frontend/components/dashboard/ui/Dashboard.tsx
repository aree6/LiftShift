import React, { useEffect, useMemo, useRef, useCallback, useState } from 'react';
import { DailySummary, ExerciseStats, WorkoutSet } from '../../../types';
import type { BodyMapGender } from '../../bodyMap/BodyMap';
import { getExerciseTrendMode, WeightUnit, type ExerciseTrendMode } from '../../../utils/storage/localStorage';
import { ANIMATION_KEYFRAMES } from '../../../utils/ui/uiConstants';
import { getEffectiveNowFromWorkoutData, getSessionKey } from '../../../utils/date/dateUtils';
import { getExerciseAssets, getCachedExerciseAssets, ExerciseAsset } from '../../../utils/data/exerciseAssets';
import { calculateDashboardInsights } from '../../../utils/analysis/insights';
import { buildDashboardSummary } from '../../../utils/analysis/dashboardSummary/dashboardSummary';
import { computationCache } from '../../../utils/storage/computationCache';
import { dashboardCacheKeys } from '../../../utils/storage/cacheKeys';
import { isWarmupSet, getWeeklyVolumeSetWeight } from '../../../utils/analysis/classification';
import { useDashboardWeeklySetsDashboard } from '../hooks/useDashboardWeeklySetsDashboard';
import { DashboardLayout } from './DashboardLayout';
import { useDashboardPlateaus } from '../hooks/useDashboardPlateaus';
import { useDashboardStrengthBalance } from '../hooks/useDashboardStrengthBalance';
import { analyzeExerciseTrendCore } from '../../../utils/analysis/exerciseTrend';
import type { ExerciseTrendCoreResult } from '../../../utils/analysis/exerciseTrend/exerciseTrendCore';
import { loadExerciseMuscleData } from '../../../utils/muscle/mapping';
import { DashboardBelowFold } from './DashboardBelowFold';

interface DashboardProps {
  dailyData: DailySummary[];
  exerciseStats: ExerciseStats[];
  parsedData: WorkoutSet[];
  filteredData: WorkoutSet[];
  filterCacheKey: string;
  onDayClick?: (date: Date) => void;
  onMuscleClick?: (
    muscleId: string,
    weeklySetsWindow: 'all' | '7d' | '30d' | '365d'
  ) => void;
  onExerciseClick?: (exerciseName: string) => void;
  filtersSlot?: React.ReactNode;
  stickyHeader?: boolean;
  bodyMapGender?: BodyMapGender;
  weightUnit?: WeightUnit;
  now?: Date;
  secondarySetMultiplier?: number;
  exerciseTrendMode?: ExerciseTrendMode;
}

const DashboardImpl: React.FC<DashboardProps> = ({
  dailyData,
  exerciseStats,
  parsedData,
  filteredData,
  filterCacheKey,
  onDayClick,
  onMuscleClick,
  onExerciseClick,
  filtersSlot,
  stickyHeader = false,
  bodyMapGender = 'male' as BodyMapGender,
  weightUnit = 'kg' as WeightUnit,
  now,
  secondarySetMultiplier = 0.5,
  exerciseTrendMode,
}) => {
  const effectiveNow = useMemo(() => now ?? getEffectiveNowFromWorkoutData(parsedData), [now, parsedData]);
  const effectiveTrendMode = useMemo<ExerciseTrendMode>(
    () => exerciseTrendMode ?? getExerciseTrendMode(),
    [exerciseTrendMode]
  );

  const totalWorkouts = useMemo(() => {
    const sessions = new Set<string>();
    for (const s of filteredData) {
      if (isWarmupSet(s)) continue;
      const key = getSessionKey(s);
      if (!key) continue;
      sessions.add(key);
    }
    return sessions.size;
  }, [filteredData]);

  const [assetsMap, setAssetsMap] = useState<Map<string, ExerciseAsset> | null>(() => getCachedExerciseAssets());

  const assetsLowerMap = useMemo(() => {
    if (!assetsMap) return null;
    const m = new Map<string, ExerciseAsset>();
    assetsMap.forEach((v, k) => m.set(k.toLowerCase(), v));
    return m;
  }, [assetsMap]);

  useEffect(() => {
    let mounted = true;
    getExerciseAssets()
      .then((m) => {
        if (mounted) setAssetsMap((prev) => (prev === m ? prev : m));
        void loadExerciseMuscleData();
      })
      .catch(() => { if (mounted) setAssetsMap(new Map()); });
    return () => { mounted = false; };
  }, []);

  const totalPrs = useMemo(() => exerciseStats.reduce((acc, curr) => acc + curr.prCount, 0), [exerciseStats]);

  const exerciseTrendResults = useMemo(() => {
    const map = new Map<string, ExerciseTrendCoreResult>();
    for (const stat of exerciseStats) {
      map.set(stat.name, analyzeExerciseTrendCore(stat, { trendMode: effectiveTrendMode }));
    }
    return map;
  }, [exerciseStats, effectiveTrendMode]);

  const totalSets = useMemo(() => {
    let count = 0;
    for (const s of filteredData) {
      count += getWeeklyVolumeSetWeight(s);
    }
    return count;
  }, [filteredData]);

  const dashboardInsights = useMemo(() => {
    const cacheKey = dashboardCacheKeys.dashboardInsights(filterCacheKey, effectiveNow.getTime());
    return computationCache.getOrCompute(
      cacheKey,
      filteredData,
      () => calculateDashboardInsights(filteredData, dailyData, effectiveNow),
      { ttl: 10 * 60 * 1000 }
    );
  }, [filteredData, dailyData, effectiveNow, filterCacheKey]);

  const { activePlateauExercises } = useDashboardPlateaus({
    fullData: filteredData,
    exerciseStats,
    weightUnit,
    effectiveNow,
    filterCacheKey,
    trendMode: effectiveTrendMode,
  });

  const { strengthBalanceItems, strengthBalanceTldr, strengthBalanceResults } = useDashboardStrengthBalance({
    filteredData,
    assetsMap,
    effectiveNow,
    filterCacheKey,
  });

  const sbCardRef = useRef<HTMLDivElement | null>(null);
  const sbScrollTimers = useRef<number[]>([]);

  const handleStrengthBalanceDetails = useCallback(() => {
    const scroll = () => sbCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    for (const delay of [50, 300, 700]) {
      sbScrollTimers.current.push(window.setTimeout(scroll, delay));
    }
  }, []);

  useEffect(() => {
    const timers = sbScrollTimers.current;
    return () => {
      for (const t of timers) window.clearTimeout(t);
      sbScrollTimers.current = [];
    };
  }, []);

  // Fixed 30d window for the KPI row so Volume and Weekly Sets always share one period
  const { weeklySetsDashboard: weeklySetsDashboard30d } = useDashboardWeeklySetsDashboard({
    assetsMap,
    fullData: filteredData,
    effectiveNow,
    muscleCompQuick: '30d',
    compositionGrouping: 'muscles',
    filterCacheKey,
    secondarySetMultiplier,
  });

  const dashboardSummary = useMemo(() => buildDashboardSummary({
    dashboardInsights,
    filteredData,
    dailyData,
    exerciseStats,
    activePlateauExercises,
    totalWorkouts,
    totalSets,
    totalPRs: totalPrs,
    effectiveNow,
    weightUnit,
    filterCacheKey,
    exerciseTrendResults,
    strengthBalanceItems,
    strengthBalanceTldr,
  }), [
    dashboardInsights,
    filteredData,
    dailyData,
    exerciseStats,
    activePlateauExercises,
    totalWorkouts,
    totalSets,
    totalPrs,
    effectiveNow,
    weightUnit,
    filterCacheKey,
    exerciseTrendResults,
    strengthBalanceItems,
    strengthBalanceTldr,
  ]);

  return (
    <DashboardLayout
      filtersSlot={filtersSlot}
      stickyHeader={stickyHeader}
      totalWorkouts={totalWorkouts}
      totalSets={totalSets}
      totalPrs={totalPrs}
      dashboardInsights={dashboardInsights}
      dashboardSummary={dashboardSummary}
      onDayClick={onDayClick}
      onExerciseClick={onExerciseClick}
      activePlateauExercises={activePlateauExercises}
      assetsMap={assetsMap}
      assetsLowerMap={assetsLowerMap}
      weightUnit={weightUnit}
      effectiveNow={effectiveNow}
      weeklySetsDashboard30d={weeklySetsDashboard30d}
      animationKeyframes={ANIMATION_KEYFRAMES}
      onStrengthBalanceDetails={handleStrengthBalanceDetails}
      belowFold={(
        <DashboardBelowFold
          parsedData={parsedData}
          filteredData={filteredData}
          dailyData={dailyData}
          exerciseStats={exerciseStats}
          filterCacheKey={filterCacheKey}
          assetsMap={assetsMap}
          assetsLowerMap={assetsLowerMap}
          effectiveNow={effectiveNow}
          effectiveTrendMode={effectiveTrendMode}
          now={now}
          weightUnit={weightUnit}
          secondarySetMultiplier={secondarySetMultiplier}
          bodyMapGender={bodyMapGender}
          dashboardInsights={dashboardInsights}
          strengthBalanceResults={strengthBalanceResults}
          strengthBalanceTldr={strengthBalanceTldr}
          onDayClick={onDayClick}
          onMuscleClick={onMuscleClick}
          onExerciseClick={onExerciseClick}
          sbCardRef={sbCardRef}
        />
      )}
    />
  );
};

export const Dashboard = React.memo(DashboardImpl);
Dashboard.displayName = 'Dashboard';
