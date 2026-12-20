import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import type { DailySummary, ExerciseStats, WorkoutSet } from '../../../types';
import type { BodyMapGender } from '../../bodyMap/BodyMap';
import type { TimeFilterMode, WeightUnit, ExerciseTrendMode } from '../../../utils/storage/localStorage';
import { getSmartFilterMode } from '../../../utils/storage/localStorage';
import { CHART_TOOLTIP_STYLE, CHART_COLORS } from '../../../utils/ui/uiConstants';
import type { ExerciseAsset } from '../../../utils/data/exerciseAssets';
import { computationCache } from '../../../utils/storage/computationCache';
import { dashboardCacheKeys } from '../../../utils/storage/cacheKeys';
import { useDashboardIntensityEvolution } from '../hooks/useDashboardIntensityEvolution';
import { useDashboardMuscleTrend } from '../hooks/useDashboardMuscleTrend';
import { useDashboardPrTrend } from '../hooks/useDashboardPrTrend';
import { useDashboardTopExercises } from '../hooks/useDashboardTopExercises';
import { useDashboardVolumeDensity } from '../hooks/useDashboardVolumeDensity';
import { useDashboardWeeklySetsDashboard } from '../hooks/useDashboardWeeklySetsDashboard';
import { useDashboardInjuryRisk } from '../hooks/useDashboardInjuryRisk';
import { useTrainingLevel } from '../../../hooks/app/useTrainingLevel';
import { useTrainingTimeline } from '../../../hooks/app/useTrainingTimeline';
import { calculateHypertrophyScoresWithExerciseTrends } from '../../../utils/muscle/hypertrophy/hypertrophyScore';
import { analyzeExerciseTrendCore } from '../../../utils/analysis/exerciseTrend';
import type { ExerciseTrendCoreResult } from '../../../utils/analysis/exerciseTrend/exerciseTrendCore';
import { toMuscleVolumeMap } from '../../../utils/muscle/volume/muscleVolumeUtils';
import { computeWeeklySetsDashboardData } from '../../../utils/muscle/analytics/dashboardWeeklySets';
import { TrainingTimelineCard } from '../trainingTimeline/TrainingTimelineCard';
import { ActivityHeatmap } from './ActivityHeatmap';
import { DashboardAIAnalysisCard } from './DashboardAIAnalysisCard';
import { DashboardSecondaryCharts } from './DashboardSecondaryCharts';
import { DashboardPaperSection } from './DashboardPaperSection';
import type { StrengthBalancePairResult } from '../../../utils/analysis/strengthBalance/strengthBalance';
import { ChartSkeleton } from '../../ui/ChartSkeleton';
import { LazyRender } from '../../ui/LazyRender';

const PrTrendCard = React.lazy(() => import('../prTrend/PrTrendCard').then((m) => ({ default: m.PrTrendCard })));
const WeeklySetsCard = React.lazy(() => import('../weeklySets/WeeklySetsCard').then((m) => ({ default: m.WeeklySetsCard })));
const HypertrophyScatterCard = React.lazy(() => import('../hypertrophy/HypertrophyScatterCard').then((m) => ({ default: m.HypertrophyScatterCard })));
const HypertrophyBarCard = React.lazy(() => import('../hypertrophy/HypertrophyBarCard').then((m) => ({ default: m.HypertrophyBarCard })));
const VolumeDensityCard = React.lazy(() => import('../volumeDensity/VolumeDensityCard').then((m) => ({ default: m.VolumeDensityCard })));
const IntensityEvolutionCard = React.lazy(() => import('../intensityEvolution/IntensityEvolutionCard').then((m) => ({ default: m.IntensityEvolutionCard })));
const MuscleTrendCard = React.lazy(() => import('../muscleTrend/MuscleTrendCard').then((m) => ({ default: m.MuscleTrendCard })));
const InjuryRiskCard = React.lazy(() => import('../injuryRisk/InjuryRiskCard').then((m) => ({ default: m.InjuryRiskCard })));
const StrengthBalanceCard = React.lazy(() => import('../strengthBalance/StrengthBalanceCard').then((m) => ({ default: m.StrengthBalanceCard })));

const spanDaysCache = new WeakMap<WorkoutSet[], number>();
const getSpanDays = (filteredData: WorkoutSet[]): number => {
  const cached = spanDaysCache.get(filteredData);
  if (cached !== undefined) return cached;
  let min = Number.POSITIVE_INFINITY;
  let max = 0;
  for (const s of filteredData) {
    const t = s.parsedDate?.getTime() || 0;
    if (t <= 0) continue;
    if (t < min) min = t;
    if (t > max) max = t;
  }
  const value = max === 0 ? 0 : Math.max(1, Math.round((max - min) / (1000 * 60 * 60 * 24)) + 1);
  spanDaysCache.set(filteredData, value);
  return value;
};

const COMPOSITION_GROUPING = 'muscles' as const;

const DeferredSteps: React.FC<{ steps: Array<() => React.ReactNode> }> = ({ steps }) => {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (count >= steps.length) return;
    let cancelled = false;
    let timer = 0;
    const raf = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        if (!cancelled) setCount((c) => Math.min(steps.length, c + 1));
      }, 0);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [count, steps.length]);

  return (
    <>
      {steps.slice(0, count).map((renderStep, index) => (
        <React.Fragment key={index}>{renderStep()}</React.Fragment>
      ))}
    </>
  );
};

interface DashboardBelowFoldProps {
  parsedData: WorkoutSet[];
  filteredData: WorkoutSet[];
  dailyData: DailySummary[];
  exerciseStats: ExerciseStats[];
  filterCacheKey: string;
  assetsMap: Map<string, ExerciseAsset> | null;
  assetsLowerMap: Map<string, ExerciseAsset> | null;
  effectiveNow: Date;
  effectiveTrendMode: ExerciseTrendMode;
  now?: Date;
  weightUnit: WeightUnit;
  secondarySetMultiplier: number;
  bodyMapGender: BodyMapGender;
  dashboardInsights: any;
  strengthBalanceResults: StrengthBalancePairResult[];
  strengthBalanceTldr: string | null;
  onDayClick?: (date: Date) => void;
  onMuscleClick?: (muscleId: string, weeklySetsWindow: 'all' | '7d' | '30d' | '365d') => void;
  onExerciseClick?: (exerciseName: string) => void;
  sbCardRef: React.RefObject<HTMLDivElement | null>;
}

type TooltipStyle = Record<string, unknown>;

const TimelineStep = React.memo(({ parsedData, effectiveNow }: { parsedData: WorkoutSet[]; effectiveNow: Date }) => {
  const timelineProgress = useTrainingTimeline(parsedData, effectiveNow);
  return (
    <div style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 150px' }}>
      <TrainingTimelineCard progress={timelineProgress} />
    </div>
  );
});

const HeatmapStep = React.memo(({
  dailyData,
  dashboardInsights,
  effectiveNow,
  onDayClick,
}: {
  dailyData: DailySummary[];
  dashboardInsights: any;
  effectiveNow: Date;
  onDayClick?: (date: Date) => void;
}) => (
  <div style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 320px' }}>
    <ActivityHeatmap
      dailyData={dailyData}
      streakInfo={dashboardInsights.streakInfo}
      consistencySparkline={dashboardInsights.consistencySparkline}
      onDayClick={onDayClick}
      now={effectiveNow}
    />
  </div>
));

const PrWeeklyStep = React.memo(({
  parsedData,
  filteredData,
  effectiveNow,
  dashboardInsights,
  filterCacheKey,
  assetsMap,
  bodyMapGender,
  allAggregationMode,
  chartModes,
  toggleChartMode,
  prTrendView,
  setPrTrendView,
  weeklySetsView,
  setWeeklySetsView,
  muscleCompQuick,
  setMuscleCompQuick,
  secondarySetMultiplier,
  onMuscleClick,
  tooltipStyle,
}: {
  parsedData: WorkoutSet[];
  filteredData: WorkoutSet[];
  effectiveNow: Date;
  dashboardInsights: any;
  filterCacheKey: string;
  assetsMap: Map<string, ExerciseAsset> | null;
  bodyMapGender: BodyMapGender;
  allAggregationMode: 'daily' | 'weekly' | 'monthly';
  chartModes: { volumeVsDuration: TimeFilterMode; intensityEvo: TimeFilterMode; prTrend: TimeFilterMode };
  toggleChartMode: (key: string, mode: TimeFilterMode) => void;
  prTrendView: 'area' | 'bar';
  setPrTrendView: (v: 'area' | 'bar') => void;
  weeklySetsView: 'heatmap' | 'radar';
  setWeeklySetsView: (v: 'heatmap' | 'radar') => void;
  muscleCompQuick: 'all' | '7d' | '30d' | '365d';
  setMuscleCompQuick: (v: 'all' | '7d' | '30d' | '365d') => void;
  secondarySetMultiplier: number;
  onMuscleClick?: (muscleId: string, weeklySetsWindow: 'all' | '7d' | '30d' | '365d') => void;
  tooltipStyle: TooltipStyle;
}) => {
  const { prsData, prTrendDelta, prTrendDelta7d } = useDashboardPrTrend({
    fullData: filteredData,
    rangeMode: chartModes.prTrend as any,
    allAggregationMode: allAggregationMode as any,
    effectiveNow,
    dashboardInsights,
    filterCacheKey,
  });
  const { weeklySetsDashboard } = useDashboardWeeklySetsDashboard({
    assetsMap,
    fullData: filteredData,
    effectiveNow,
    muscleCompQuick,
    compositionGrouping: COMPOSITION_GROUPING,
    filterCacheKey,
    secondarySetMultiplier,
  });
  const { trainingLevel } = useTrainingLevel(parsedData, effectiveNow);
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 sm:gap-2">
      <Suspense fallback={<ChartSkeleton className="min-h-[400px] sm:min-h-[480px]" />}>
        <PrTrendCard
          mode={chartModes.prTrend}
          onToggle={(m) => toggleChartMode('prTrend', m)}
          view={prTrendView}
          onViewToggle={setPrTrendView}
          prsData={prsData}
          tooltipStyle={tooltipStyle as any}
          prTrendDelta={prTrendDelta}
          prTrendDelta7d={prTrendDelta7d}
        />
      </Suspense>
      <Suspense fallback={<ChartSkeleton className="min-h-[400px] sm:min-h-[480px]" />}>
        <WeeklySetsCard
          weeklySetsView={weeklySetsView}
          setWeeklySetsView={setWeeklySetsView}
          muscleCompQuick={muscleCompQuick}
          setMuscleCompQuick={setMuscleCompQuick}
          heatmap={weeklySetsDashboard.heatmap}
          tooltipStyle={tooltipStyle as any}
          onMuscleClick={(muscleId: string, weeklySetsWindow: 'all' | '7d' | '30d' | '365d') => onMuscleClick?.(muscleId, weeklySetsWindow)}
          bodyMapGender={bodyMapGender}
          windowStart={weeklySetsDashboard.windowStart}
          now={effectiveNow}
          trainingLevel={trainingLevel}
        />
      </Suspense>
    </div>
  );
});

const HypertrophyStep = React.memo(({
  filteredData,
  exerciseStats,
  assetsMap,
  filterCacheKey,
  parsedData,
  effectiveNow,
  now,
  secondarySetMultiplier,
  effectiveTrendMode,
  hypertrophyPeriod,
  setHypertrophyPeriod,
  muscleCompQuick,
  onMuscleClick,
}: {
  parsedData: WorkoutSet[];
  filteredData: WorkoutSet[];
  exerciseStats: ExerciseStats[];
  assetsMap: Map<string, ExerciseAsset> | null;
  filterCacheKey: string;
  effectiveNow: Date;
  now?: Date;
  secondarySetMultiplier: number;
  effectiveTrendMode: ExerciseTrendMode;
  hypertrophyPeriod: '7d' | '30d';
  setHypertrophyPeriod: (v: '7d' | '30d') => void;
  muscleCompQuick: 'all' | '7d' | '30d' | '365d';
  onMuscleClick?: (muscleId: string, weeklySetsWindow: 'all' | '7d' | '30d' | '365d') => void;
}) => {
  const { trainingLevel } = useTrainingLevel(parsedData, effectiveNow);
  const hypertrophyEffectiveNow = useMemo(() => {
    if (now) return now;
    if (!filteredData.length) return effectiveNow;
    let max = new Date(0);
    for (const s of filteredData) {
      if (s.parsedDate && s.parsedDate > max) max = s.parsedDate;
    }
    return max.getTime() > 0 ? max : effectiveNow;
  }, [filteredData, effectiveNow, now]);

  const exerciseTrendResults = useMemo(() => {
    const map = new Map<string, ExerciseTrendCoreResult>();
    for (const stat of exerciseStats) {
      map.set(stat.name, analyzeExerciseTrendCore(stat, { trendMode: effectiveTrendMode }));
    }
    return map;
  }, [exerciseStats, effectiveTrendMode]);

  const hypertrophyWindowStart = useMemo(() => {
    const days = hypertrophyPeriod === '7d' ? 7 : 30;
    return new Date(hypertrophyEffectiveNow.getTime() - days * 24 * 60 * 60 * 1000);
  }, [hypertrophyPeriod, hypertrophyEffectiveNow]);

  const hypertrophyWindowStart30d = useMemo(
    () => new Date(hypertrophyEffectiveNow.getTime() - 30 * 24 * 60 * 60 * 1000),
    [hypertrophyEffectiveNow],
  );

  const hypertrophyMuscleRatesMap30d = useMemo(() => {
    if (!assetsMap) return null;
    const result = computationCache.getOrCompute(
      dashboardCacheKeys.weeklySets(filterCacheKey, '30d', 'muscles', secondarySetMultiplier, hypertrophyEffectiveNow.getTime()),
      filteredData,
      () => computeWeeklySetsDashboardData(
        filteredData,
        assetsMap,
        hypertrophyEffectiveNow,
        '30d',
        'muscles',
        secondarySetMultiplier,
      ),
      { ttl: 10 * 60 * 1000 },
    );
    return toMuscleVolumeMap(result.heatmap.volumes);
  }, [assetsMap, filteredData, hypertrophyEffectiveNow, secondarySetMultiplier, filterCacheKey]);

  const hypertrophyMuscleRatesMap = useMemo(() => {
    if (!assetsMap) return null;
    if (hypertrophyPeriod === '30d') return hypertrophyMuscleRatesMap30d;
    const result = computationCache.getOrCompute(
      dashboardCacheKeys.weeklySets(filterCacheKey, hypertrophyPeriod, 'muscles', secondarySetMultiplier, hypertrophyEffectiveNow.getTime()),
      filteredData,
      () => computeWeeklySetsDashboardData(
        filteredData,
        assetsMap,
        hypertrophyEffectiveNow,
        hypertrophyPeriod,
        'muscles',
        secondarySetMultiplier,
      ),
      { ttl: 10 * 60 * 1000 },
    );
    return toMuscleVolumeMap(result.heatmap.volumes);
  }, [assetsMap, filteredData, hypertrophyEffectiveNow, hypertrophyPeriod, secondarySetMultiplier, filterCacheKey, hypertrophyMuscleRatesMap30d]);

  const hypertrophyData30d = useMemo(() => {
    if (!filteredData.length || !assetsMap || !hypertrophyMuscleRatesMap30d) return [];
    const cacheKey = dashboardCacheKeys.hypertrophyScores(
      filterCacheKey,
      '30d',
      hypertrophyEffectiveNow.getTime(),
      trainingLevel,
      secondarySetMultiplier,
      effectiveTrendMode,
    );
    return computationCache.getOrCompute(
      cacheKey,
      filteredData,
      () => calculateHypertrophyScoresWithExerciseTrends(
        exerciseStats,
        hypertrophyMuscleRatesMap30d,
        assetsMap,
        trainingLevel,
        '30d',
        hypertrophyEffectiveNow,
        filteredData,
        hypertrophyWindowStart30d,
        exerciseTrendResults,
      ),
      { ttl: 10 * 60 * 1000 },
    );
  }, [filteredData, assetsMap, exerciseStats, hypertrophyEffectiveNow, trainingLevel, hypertrophyMuscleRatesMap30d, hypertrophyWindowStart30d, exerciseTrendResults, filterCacheKey, secondarySetMultiplier, effectiveTrendMode]);

  const hypertrophyData = useMemo(() => {
    if (!filteredData.length || !assetsMap) return [];
    if (hypertrophyPeriod === '30d') return hypertrophyData30d;
    const cacheKey = dashboardCacheKeys.hypertrophyScores(
      filterCacheKey,
      hypertrophyPeriod,
      hypertrophyEffectiveNow.getTime(),
      trainingLevel,
      secondarySetMultiplier,
      effectiveTrendMode,
    );
    return computationCache.getOrCompute(
      cacheKey,
      filteredData,
      () => calculateHypertrophyScoresWithExerciseTrends(
        exerciseStats,
        hypertrophyMuscleRatesMap,
        assetsMap,
        trainingLevel,
        hypertrophyPeriod,
        hypertrophyEffectiveNow,
        filteredData,
        hypertrophyWindowStart,
        exerciseTrendResults,
      ),
      { ttl: 10 * 60 * 1000 },
    );
  }, [filteredData, assetsMap, exerciseStats, hypertrophyEffectiveNow, trainingLevel, hypertrophyPeriod, hypertrophyMuscleRatesMap, hypertrophyWindowStart, exerciseTrendResults, filterCacheKey, secondarySetMultiplier, effectiveTrendMode, hypertrophyData30d]);

  const scatterHypertrophyData = useMemo(
    () => hypertrophyData.filter((m) => m.score.raw.weeklySets >= 1.0 && m.score.raw.daysPerWeek >= 1.0),
    [hypertrophyData],
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 sm:gap-2">
      <LazyRender className="lg:h-auto" placeholder={<ChartSkeleton className="min-h-[450px] sm:min-h-[650px]" />}>
        <Suspense fallback={<ChartSkeleton className="min-h-[450px] sm:min-h-[650px]" />}>
          <HypertrophyScatterCard
            hypertrophyData={scatterHypertrophyData}
            hypertrophyPeriod={hypertrophyPeriod}
            setHypertrophyPeriod={setHypertrophyPeriod}
          />
        </Suspense>
      </LazyRender>
      <LazyRender className=" lg:h-auto" placeholder={<ChartSkeleton className="min-h-[400px] sm:min-h-[520px]" />}>
        <Suspense fallback={<ChartSkeleton className="min-h-[400px] sm:min-h-[520px]" />}>
          <HypertrophyBarCard
            hypertrophyData={hypertrophyData}
            hypertrophyData30d={hypertrophyData30d}
            selectedMuscleId={null}
            onMuscleClick={(muscleId) => onMuscleClick?.(muscleId, muscleCompQuick)}
            hypertrophyPeriod={hypertrophyPeriod}
            setHypertrophyPeriod={setHypertrophyPeriod}
          />
        </Suspense>
      </LazyRender>
    </div>
  );
});

const RiskStep = React.memo(({
  filteredData,
  assetsMap,
  assetsLowerMap,
  effectiveNow,
  filterCacheKey,
  secondarySetMultiplier,
  strengthBalanceResults,
  strengthBalanceTldr,
  sbCardRef,
  onExerciseClick,
}: {
  filteredData: WorkoutSet[];
  assetsMap: Map<string, ExerciseAsset> | null;
  assetsLowerMap: Map<string, ExerciseAsset> | null;
  effectiveNow: Date;
  filterCacheKey: string;
  secondarySetMultiplier: number;
  strengthBalanceResults: StrengthBalancePairResult[];
  strengthBalanceTldr: string | null;
  sbCardRef: React.RefObject<HTMLDivElement | null>;
  onExerciseClick?: (exerciseName: string) => void;
}) => {
  const { injuryRiskData } = useDashboardInjuryRisk({
    fullData: filteredData,
    assetsMap,
    assetsLowerMap,
    effectiveNow,
    filterCacheKey,
    secondarySetMultiplier,
  });

  if (injuryRiskData.length === 0 && strengthBalanceResults.length === 0) return null;

  return (
    <div className={injuryRiskData.length > 0 && strengthBalanceResults.length > 0 ? 'grid grid-cols-1 lg:grid-cols-2 gap-2 sm:gap-2' : ''}>
      {injuryRiskData.length > 0 && (
        <LazyRender className="min-w-0" placeholder={<ChartSkeleton className="min-h-[400px] sm:min-h-[520px]" />}>
          <Suspense fallback={<ChartSkeleton className="min-h-[400px] sm:min-h-[520px]" />}>
            <InjuryRiskCard injuryRiskData={injuryRiskData} />
          </Suspense>
        </LazyRender>
      )}
      {strengthBalanceResults.length > 0 && (
        <div ref={sbCardRef} className="min-w-0 scroll-mt-16 sm:scroll-mt-20">
          <LazyRender className="min-w-0" placeholder={<ChartSkeleton className="min-h-[400px] sm:min-h-[480px]" />}>
            <Suspense fallback={<ChartSkeleton className="min-h-[400px] sm:min-h-[480px]" />}>
              <StrengthBalanceCard
                results={strengthBalanceResults}
                tldr={strengthBalanceTldr}
                onExerciseClick={onExerciseClick}
              />
            </Suspense>
          </LazyRender>
        </div>
      )}
    </div>
  );
});

const AiVolumeStep = React.memo(({
  filteredData,
  dailyData,
  exerciseStats,
  effectiveNow,
  dashboardInsights,
  filterCacheKey,
  smartMode,
  chartModes,
  toggleChartMode,
  volumeView,
  setVolumeView,
  weightUnit,
  tooltipStyle,
}: {
  filteredData: WorkoutSet[];
  dailyData: DailySummary[];
  exerciseStats: ExerciseStats[];
  effectiveNow: Date;
  dashboardInsights: any;
  filterCacheKey: string;
  smartMode: 'all' | 'weekly' | 'monthly';
  chartModes: { volumeVsDuration: TimeFilterMode; intensityEvo: TimeFilterMode; prTrend: TimeFilterMode };
  toggleChartMode: (key: string, mode: TimeFilterMode) => void;
  volumeView: 'area' | 'bar';
  setVolumeView: (v: 'area' | 'bar') => void;
  weightUnit: WeightUnit;
  tooltipStyle: TooltipStyle;
}) => {
  const { volumeDurationData, volumeDensityTrend } = useDashboardVolumeDensity({
    dailyData,
    rangeMode: chartModes.volumeVsDuration as any,
    smartMode: smartMode as any,
    weightUnit,
    effectiveNow,
    dashboardInsights,
    filterCacheKey,
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 sm:gap-2">
      <DashboardAIAnalysisCard
        fullData={filteredData}
        dailyData={dailyData}
        exerciseStats={exerciseStats}
        effectiveNow={effectiveNow}
      />
      <LazyRender className="min-w-0" placeholder={<ChartSkeleton className="min-h-[400px] sm:min-h-[520px]" />}>
        <Suspense fallback={<ChartSkeleton className="min-h-[400px] sm:min-h-[520px]" />}>
          <VolumeDensityCard
            mode={chartModes.volumeVsDuration}
            onToggle={(m) => toggleChartMode('volumeVsDuration', m)}
            view={volumeView}
            onViewToggle={setVolumeView}
            weightUnit={weightUnit}
            volumeDurationData={volumeDurationData}
            volumeDensityTrend={volumeDensityTrend as any}
            tooltipStyle={tooltipStyle as any}
          />
        </Suspense>
      </LazyRender>
    </div>
  );
});

const IntensityStep = React.memo(({
  filteredData,
  effectiveNow,
  filterCacheKey,
  allAggregationMode,
  chartModes,
  toggleChartMode,
  tooltipStyle,
}: {
  filteredData: WorkoutSet[];
  effectiveNow: Date;
  filterCacheKey: string;
  allAggregationMode: 'daily' | 'weekly' | 'monthly';
  chartModes: { volumeVsDuration: TimeFilterMode; intensityEvo: TimeFilterMode; prTrend: TimeFilterMode };
  toggleChartMode: (key: string, mode: TimeFilterMode) => void;
  tooltipStyle: TooltipStyle;
}) => {
  const { intensityData, intensityInsight } = useDashboardIntensityEvolution({
    fullData: filteredData,
    rangeMode: chartModes.intensityEvo as any,
    allAggregationMode: allAggregationMode as any,
    effectiveNow,
    filterCacheKey,
  });

  return (
    <LazyRender className="min-w-0" placeholder={<ChartSkeleton className="min-h-[400px] sm:min-h-[480px]" />}>
      <Suspense fallback={<ChartSkeleton className="min-h-[400px] sm:min-h-[480px]" />}>
        <IntensityEvolutionCard
          mode={chartModes.intensityEvo}
          onToggle={(m) => toggleChartMode('intensityEvo', m)}
          intensityData={intensityData}
          intensityInsight={intensityInsight}
          tooltipStyle={tooltipStyle as any}
        />
      </Suspense>
    </LazyRender>
  );
});

const MuscleTrendStep = React.memo(({
  filteredData,
  assetsMap,
  assetsLowerMap,
  effectiveNow,
  filterCacheKey,
  secondarySetMultiplier,
  muscleGrouping,
  setMuscleGrouping,
  musclePeriod,
  setMusclePeriod,
  muscleTrendView,
  setMuscleTrendView,
  tooltipStyle,
}: {
  filteredData: WorkoutSet[];
  assetsMap: Map<string, ExerciseAsset> | null;
  assetsLowerMap: Map<string, ExerciseAsset> | null;
  effectiveNow: Date;
  filterCacheKey: string;
  secondarySetMultiplier: number;
  muscleGrouping: 'groups' | 'muscles';
  setMuscleGrouping: (v: 'groups' | 'muscles') => void;
  musclePeriod: TimeFilterMode | 'daily';
  setMusclePeriod: (v: any) => void;
  muscleTrendView: 'area' | 'stackedBar';
  setMuscleTrendView: (v: 'area' | 'stackedBar') => void;
  tooltipStyle: TooltipStyle;
}) => {
  const { trendData, trendKeys, muscleTrendInsight, muscleVsLabel } = useDashboardMuscleTrend({
    fullData: filteredData,
    assetsMap,
    assetsLowerMap,
    muscleGrouping,
    musclePeriod,
    effectiveNow,
    filterCacheKey,
    secondarySetMultiplier,
  });

  return (
    <LazyRender className="min-w-0" placeholder={<ChartSkeleton className="min-h-[400px] sm:min-h-[520px]" />}>
      <Suspense fallback={<ChartSkeleton className="min-h-[400px] sm:min-h-[520px]" />}>
        <MuscleTrendCard
          muscleGrouping={muscleGrouping}
          setMuscleGrouping={setMuscleGrouping}
          musclePeriod={musclePeriod}
          setMusclePeriod={(v: any) => setMusclePeriod(v)}
          muscleTrendView={muscleTrendView}
          setMuscleTrendView={setMuscleTrendView}
          trendData={trendData}
          trendKeys={trendKeys}
          muscleTrendInsight={muscleTrendInsight as any}
          tooltipStyle={tooltipStyle as any}
          muscleVsLabel={muscleVsLabel}
        />
      </Suspense>
    </LazyRender>
  );
});

const TopExercisesStep = React.memo(({
  filteredData,
  exerciseStats,
  effectiveNow,
  filterCacheKey,
  allAggregationMode,
  topExerciseMode,
  setTopExerciseMode,
  topExercisesView,
  setTopExercisesView,
  assetsMap,
  assetsLowerMap,
  onExerciseClick,
  pieColors,
  tooltipStyle,
}: {
  filteredData: WorkoutSet[];
  exerciseStats: ExerciseStats[];
  effectiveNow: Date;
  filterCacheKey: string;
  allAggregationMode: 'daily' | 'weekly' | 'monthly';
  topExerciseMode: 'all' | 'weekly' | 'monthly' | 'yearly';
  setTopExerciseMode: (v: 'all' | 'weekly' | 'monthly' | 'yearly') => void;
  topExercisesView: 'barh' | 'area';
  setTopExercisesView: (v: 'barh' | 'area') => void;
  assetsMap: Map<string, ExerciseAsset> | null;
  assetsLowerMap: Map<string, ExerciseAsset> | null;
  onExerciseClick?: (exerciseName: string) => void;
  pieColors: string[];
  tooltipStyle: TooltipStyle;
}) => {
  const { topExercisesBarData, topExercisesOverTimeData, topExerciseNames, topExercisesInsight } = useDashboardTopExercises({
    fullData: filteredData,
    exerciseStats,
    topExerciseMode: topExerciseMode as any,
    allAggregationMode: allAggregationMode as any,
    effectiveNow,
    filterCacheKey,
  });

  return (
    <div className="space-y-2" style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 360px' }}>
      <DashboardSecondaryCharts
        topExerciseMode={topExerciseMode}
        setTopExerciseMode={setTopExerciseMode}
        topExercisesView={topExercisesView}
        setTopExercisesView={setTopExercisesView}
        topExercisesBarData={topExercisesBarData}
        topExercisesOverTimeData={topExercisesOverTimeData}
        topExerciseNames={topExerciseNames}
        topExercisesInsight={topExercisesInsight}
        pieColors={pieColors}
        tooltipStyle={tooltipStyle as any}
        onExerciseClick={onExerciseClick}
        assetsMap={assetsMap}
        assetsLowerMap={assetsLowerMap}
      />
    </div>
  );
});

const PaperStep = React.memo(({
  filteredData,
  dailyData,
  weightUnit,
  effectiveNow,
  onExerciseClick,
  assetsMap,
  bodyMapGender,
  secondarySetMultiplier,
  streakWeeks,
}: {
  filteredData: WorkoutSet[];
  dailyData: DailySummary[];
  weightUnit: WeightUnit;
  effectiveNow: Date;
  onExerciseClick?: (exerciseName: string) => void;
  assetsMap: Map<string, ExerciseAsset> | null;
  bodyMapGender: BodyMapGender;
  secondarySetMultiplier: number;
  streakWeeks: number;
}) => (
  <div className="space-y-2" style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 576px' }}>
    <DashboardPaperSection
      fullData={filteredData}
      dailyData={dailyData}
      weightUnit={weightUnit}
      effectiveNow={effectiveNow}
      onExerciseClick={onExerciseClick}
      assetsMap={assetsMap ?? null}
      bodyMapGender={bodyMapGender}
      secondarySetMultiplier={secondarySetMultiplier}
      streakWeeks={streakWeeks}
    />
  </div>
));

export const DashboardBelowFold: React.FC<DashboardBelowFoldProps> = ({
  parsedData,
  filteredData,
  dailyData,
  exerciseStats,
  filterCacheKey,
  assetsMap,
  assetsLowerMap,
  effectiveNow,
  effectiveTrendMode,
  now,
  weightUnit,
  secondarySetMultiplier,
  bodyMapGender,
  dashboardInsights,
  strengthBalanceResults,
  strengthBalanceTldr,
  onDayClick,
  onMuscleClick,
  onExerciseClick,
  sbCardRef,
}) => {
  const spanDays = useMemo(() => getSpanDays(filteredData), [filteredData]);
  const smartMode = useMemo(() => getSmartFilterMode(spanDays), [spanDays]);
  const allAggregationMode = useMemo<'daily' | 'weekly' | 'monthly'>(
    () => (smartMode === 'all' ? 'daily' : (smartMode === 'weekly' ? 'weekly' : 'monthly')),
    [smartMode],
  );

  const [chartOverrides, setChartOverrides] = useState<Record<string, TimeFilterMode | null>>({
    volumeVsDuration: null,
    intensityEvo: null,
    prTrend: null,
  });
  const chartModes = useMemo(() => ({
    volumeVsDuration: chartOverrides.volumeVsDuration ?? 'monthly',
    intensityEvo: chartOverrides.intensityEvo ?? 'monthly',
    prTrend: chartOverrides.prTrend ?? 'monthly',
  }), [chartOverrides]);
  const toggleChartMode = useCallback((chart: string, mode: TimeFilterMode) => {
    setChartOverrides((prev) => ({ ...prev, [chart]: mode }));
  }, []);

  const [topExerciseMode, setTopExerciseMode] = useState<'all' | 'weekly' | 'monthly' | 'yearly'>('monthly');
  const [topExercisesView, setTopExercisesView] = useState<'barh' | 'area'>('barh');
  const [prTrendView, setPrTrendView] = useState<'area' | 'bar'>('area');
  const [volumeView, setVolumeView] = useState<'area' | 'bar'>('area');
  const [muscleGrouping, setMuscleGrouping] = useState<'groups' | 'muscles'>('groups');
  const [musclePeriod, setMusclePeriod] = useState<'daily' | 'weekly' | 'monthly' | 'yearly' | 'all'>('monthly');
  const [muscleTrendView, setMuscleTrendView] = useState<'area' | 'stackedBar'>('stackedBar');
  const [muscleCompQuick, setMuscleCompQuick] = useState<'all' | '7d' | '30d' | '365d'>('30d');
  const [weeklySetsView, setWeeklySetsView] = useState<'radar' | 'heatmap'>('heatmap');
  const [hypertrophyPeriod, setHypertrophyPeriod] = useState<'7d' | '30d'>('7d');

  const tooltipStyle = CHART_TOOLTIP_STYLE;
  const pieColors = useMemo(() => [...CHART_COLORS], []);

  const steps: Array<() => React.ReactNode> = [
    () => <TimelineStep parsedData={parsedData} effectiveNow={effectiveNow} />,
    () => (
      <HeatmapStep
        dailyData={dailyData}
        dashboardInsights={dashboardInsights}
        effectiveNow={effectiveNow}
        onDayClick={onDayClick}
      />
    ),
    () => (
      <PrWeeklyStep
        parsedData={parsedData}
        filteredData={filteredData}
        effectiveNow={effectiveNow}
        dashboardInsights={dashboardInsights}
        filterCacheKey={filterCacheKey}
        assetsMap={assetsMap}
        bodyMapGender={bodyMapGender}
        allAggregationMode={allAggregationMode}
        chartModes={chartModes}
        toggleChartMode={toggleChartMode}
        prTrendView={prTrendView}
        setPrTrendView={setPrTrendView}
        weeklySetsView={weeklySetsView}
        setWeeklySetsView={setWeeklySetsView}
        muscleCompQuick={muscleCompQuick}
        setMuscleCompQuick={setMuscleCompQuick}
        secondarySetMultiplier={secondarySetMultiplier}
        onMuscleClick={onMuscleClick}
        tooltipStyle={tooltipStyle}
      />
    ),
    () => (
      <HypertrophyStep
        parsedData={parsedData}
        filteredData={filteredData}
        exerciseStats={exerciseStats}
        assetsMap={assetsMap}
        filterCacheKey={filterCacheKey}
        effectiveNow={effectiveNow}
        now={now}
        secondarySetMultiplier={secondarySetMultiplier}
        effectiveTrendMode={effectiveTrendMode}
        hypertrophyPeriod={hypertrophyPeriod}
        setHypertrophyPeriod={setHypertrophyPeriod}
        muscleCompQuick={muscleCompQuick}
        onMuscleClick={onMuscleClick}
      />
    ),
    () => (
      <RiskStep
        filteredData={filteredData}
        assetsMap={assetsMap}
        assetsLowerMap={assetsLowerMap}
        effectiveNow={effectiveNow}
        filterCacheKey={filterCacheKey}
        secondarySetMultiplier={secondarySetMultiplier}
        strengthBalanceResults={strengthBalanceResults}
        strengthBalanceTldr={strengthBalanceTldr}
        sbCardRef={sbCardRef}
        onExerciseClick={onExerciseClick}
      />
    ),
    () => (
      <AiVolumeStep
        filteredData={filteredData}
        dailyData={dailyData}
        exerciseStats={exerciseStats}
        effectiveNow={effectiveNow}
        dashboardInsights={dashboardInsights}
        filterCacheKey={filterCacheKey}
        smartMode={smartMode === 'weekly' ? 'weekly' : smartMode === 'monthly' ? 'monthly' : 'all'}
        chartModes={chartModes}
        toggleChartMode={toggleChartMode}
        volumeView={volumeView}
        setVolumeView={setVolumeView}
        weightUnit={weightUnit}
        tooltipStyle={tooltipStyle}
      />
    ),
    () => (
      <IntensityStep
        filteredData={filteredData}
        effectiveNow={effectiveNow}
        filterCacheKey={filterCacheKey}
        allAggregationMode={allAggregationMode as 'daily' | 'weekly' | 'monthly'}
        chartModes={chartModes}
        toggleChartMode={toggleChartMode}
        tooltipStyle={tooltipStyle}
      />
    ),
    () => (
      <MuscleTrendStep
        filteredData={filteredData}
        assetsMap={assetsMap}
        assetsLowerMap={assetsLowerMap}
        effectiveNow={effectiveNow}
        filterCacheKey={filterCacheKey}
        secondarySetMultiplier={secondarySetMultiplier}
        muscleGrouping={muscleGrouping}
        setMuscleGrouping={setMuscleGrouping}
        musclePeriod={musclePeriod}
        setMusclePeriod={setMusclePeriod}
        muscleTrendView={muscleTrendView}
        setMuscleTrendView={setMuscleTrendView}
        tooltipStyle={tooltipStyle}
      />
    ),
    () => (
      <TopExercisesStep
        filteredData={filteredData}
        exerciseStats={exerciseStats}
        effectiveNow={effectiveNow}
        filterCacheKey={filterCacheKey}
        allAggregationMode={allAggregationMode as 'daily' | 'weekly' | 'monthly'}
        topExerciseMode={topExerciseMode}
        setTopExerciseMode={setTopExerciseMode}
        topExercisesView={topExercisesView}
        setTopExercisesView={setTopExercisesView}
        assetsMap={assetsMap}
        assetsLowerMap={assetsLowerMap}
        onExerciseClick={onExerciseClick}
        pieColors={pieColors}
        tooltipStyle={tooltipStyle}
      />
    ),
    () => (
      <PaperStep
        filteredData={filteredData}
        dailyData={dailyData}
        weightUnit={weightUnit}
        effectiveNow={effectiveNow}
        onExerciseClick={onExerciseClick}
        assetsMap={assetsMap}
        bodyMapGender={bodyMapGender}
        secondarySetMultiplier={secondarySetMultiplier}
        streakWeeks={dashboardInsights?.streakInfo?.currentStreak ?? 0}
      />
    ),
  ];

  return (
    <div className="space-y-2 pb-2">
      <DeferredSteps steps={steps} />
    </div>
  );
};
