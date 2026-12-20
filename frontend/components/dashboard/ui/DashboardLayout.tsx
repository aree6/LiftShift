import React from 'react';
import type { WeightUnit } from '../../../utils/storage/localStorage';
import type { DashboardSummaryResult } from '../../../utils/analysis/dashboardSummary/dashboardSummary';
import { DashboardHeaderBar } from './DashboardHeaderBar';
import { DashboardInsightsSection } from './DashboardInsightsSection';

interface DashboardLayoutProps {
  filtersSlot?: React.ReactNode;
  stickyHeader: boolean;
  totalWorkouts: number;
  totalSets: number;
  totalPrs: number;
  dashboardInsights: any;
  dashboardSummary: DashboardSummaryResult;
  onDayClick?: (date: Date) => void;
  onExerciseClick?: (exerciseName: string) => void;
  activePlateauExercises: any[];
  assetsMap?: Map<string, any> | null;
  assetsLowerMap?: Map<string, any> | null;
  weightUnit: WeightUnit;
  effectiveNow: Date;
  weeklySetsDashboard30d: any;
  animationKeyframes: string;
  onStrengthBalanceDetails?: () => void;
  belowFold: React.ReactNode;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  filtersSlot,
  stickyHeader,
  totalWorkouts,
  totalSets,
  totalPrs,
  dashboardInsights,
  dashboardSummary,
  onDayClick,
  onExerciseClick,
  activePlateauExercises,
  assetsMap,
  assetsLowerMap,
  weightUnit,
  effectiveNow,
  weeklySetsDashboard30d,
  animationKeyframes,
  onStrengthBalanceDetails,
  belowFold,
}) => (
  <>
    <style>{animationKeyframes}</style>
    <div className="space-y-2 pb-2 animate-[fadeIn_0.2s_ease-out]">
      <DashboardHeaderBar
        totalWorkouts={totalWorkouts}
        filtersSlot={filtersSlot}
        stickyHeader={stickyHeader}
      />
      <DashboardInsightsSection
        dashboardInsights={dashboardInsights}
        totalWorkouts={totalWorkouts}
        totalSets={totalSets}
        totalPrs={totalPrs}
        weightUnit={weightUnit}
        dashboardSummary={dashboardSummary}
        effectiveNow={effectiveNow}
        onExerciseClick={onExerciseClick}
        onDayClick={onDayClick}
        activePlateauExercises={activePlateauExercises}
        assetsMap={assetsMap}
        assetsLowerMap={assetsLowerMap}
        weeklySetsDashboard30d={weeklySetsDashboard30d}
        onStrengthBalanceDetails={onStrengthBalanceDetails}
      />
    </div>
    {belowFold}
  </>
);
