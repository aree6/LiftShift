import React from 'react';

import type { WorkoutSet } from '../../../types';
import type { PRInsights, StreakInfo } from '../../../utils/analysis/insights';
import type { WeightUnit } from '../../../utils/storage/localStorage';
import type { BodyMapGender } from '../../bodyMap/BodyMap';
import { BestMonthCard } from '../ui/BestMonthCard';
import { MuscleFocusCard } from '../ui/MuscleFocusCard';
import { PersonalRecordsCard } from '../ui/PersonalRecordsCard';
import { ReceiptCard } from '../ui/ReceiptCard';
import { StreakCard } from '../ui/StreakCard';
import { SummaryCard } from '../ui/SummaryCard';
import { TopExercisesCard } from '../ui/TopExercisesCard';
import { VolumeComparisonCard } from '../ui/VolumeComparisonCard';
import { YearlyHeatmapCard } from '../ui/YearlyHeatmapCard';
import type { CardTheme } from '../ui/FlexCard';
import type { FlexCardId } from '../utils/flexViewConstants';
import type { FlexStats, FlexTopPRExercise } from '../utils/flexViewTypes';
import type { ExerciseMuscleData } from '../../../utils/muscle/mapping';
import { useFlexMuscleHeatmap } from '../hooks/useFlexMuscleHeatmap';

const MuscleFocusCardWithHeatmap: React.FC<{
  data: WorkoutSet[];
  effectiveNow: Date;
  exerciseMuscleData: Map<string, ExerciseMuscleData>;
  secondarySetMultiplier: number;
  filterCacheKey: string;
  assetsVersion: number;
  muscleData: FlexStats['muscleData'];
  theme: CardTheme;
  gender: BodyMapGender;
}> = ({
  data,
  effectiveNow,
  exerciseMuscleData,
  secondarySetMultiplier,
  filterCacheKey,
  assetsVersion,
  muscleData,
  theme,
  gender,
}) => {
  const muscleHeatmap = useFlexMuscleHeatmap(
    data,
    effectiveNow,
    exerciseMuscleData,
    secondarySetMultiplier,
    filterCacheKey,
    assetsVersion,
  );
  return (
    <MuscleFocusCard
      muscleData={muscleData}
      muscleHeatmap={muscleHeatmap}
      theme={theme}
      gender={gender}
      effectiveNow={effectiveNow}
    />
  );
};

interface FlexCardRendererProps {
  cardId: FlexCardId;
  stats: FlexStats;
  weightUnit: WeightUnit;
  cardTheme: CardTheme;
  volumeCardTheme: CardTheme;
  onToggleVolumeTheme: () => void;
  data: WorkoutSet[];
  streakInfo: StreakInfo;
  prInsights: PRInsights;
  topPRExercises: FlexTopPRExercise[];
  effectiveYear: number;
  exerciseMuscleData: Map<string, ExerciseMuscleData>;
  filterCacheKey: string;
  secondarySetMultiplier: number;
  assetsVersion: number;
  bodyMapGender: BodyMapGender;
  effectiveNow: Date;
}

export const FlexCardRenderer: React.FC<FlexCardRendererProps> = ({
  cardId,
  stats,
  weightUnit,
  cardTheme,
  volumeCardTheme,
  onToggleVolumeTheme,
  data,
  streakInfo,
  prInsights,
  topPRExercises,
  effectiveYear,
  exerciseMuscleData,
  filterCacheKey,
  secondarySetMultiplier,
  assetsVersion,
  bodyMapGender,
  effectiveNow,
}) => {
  switch (cardId) {
    case 'receipt':
      // Rendered only on non-desktop (FlexView filters it out of the card
      // list at lg+), so no viewport classes needed here.
      return (
        <ReceiptCard
          data={data}
          weightUnit={weightUnit}
          effectiveNow={effectiveNow}
          streakWeeks={streakInfo?.currentStreak ?? 0}
        />
      );
    case 'summary':
      return (
        <SummaryCard
          totalWorkouts={stats.totalWorkouts}
          totalDuration={stats.totalDuration}
          totalVolume={stats.totalVolume}
          totalSets={stats.totalSets}
          totalReps={stats.totalReps}
          weightUnit={weightUnit}
          theme={cardTheme}
        />
      );
    case 'volume':
      return (
        <VolumeComparisonCard
          totalVolume={stats.totalVolume}
          totalVolumeKg={stats.totalVolumeKg}
          weightUnit={weightUnit}
          theme={volumeCardTheme}
          showThemeToggle={true}
          onThemeToggle={onToggleVolumeTheme}
        />
      );
    case 'year-heatmap':
      return <YearlyHeatmapCard data={data} theme={cardTheme} />;
    case 'streak':
      return <StreakCard streakInfo={streakInfo} theme={cardTheme} />;
    case 'prs':
      return (
        <PersonalRecordsCard
          prInsights={prInsights}
          topPRExercises={topPRExercises}
          weightUnit={weightUnit}
          theme={cardTheme}
        />
      );
    case 'best-month':
      return <BestMonthCard monthlyData={stats.monthlyData} theme={cardTheme} selectedYear={effectiveYear} />;
    case 'top-exercises':
      return <TopExercisesCard exercises={stats.topExercises} theme={cardTheme} />;
    case 'muscle-focus':
      return (
        <MuscleFocusCardWithHeatmap
          data={data}
          effectiveNow={effectiveNow}
          exerciseMuscleData={exerciseMuscleData}
          secondarySetMultiplier={secondarySetMultiplier}
          filterCacheKey={filterCacheKey}
          assetsVersion={assetsVersion}
          muscleData={stats.muscleData}
          theme={cardTheme}
          gender={bodyMapGender}
        />
      );
    default:
      return null;
  }
};
