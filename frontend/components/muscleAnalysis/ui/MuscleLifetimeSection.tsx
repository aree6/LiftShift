import React, { useMemo } from 'react';
import type { WorkoutSet } from '../../../types';
import type { ExerciseAsset } from '../../../utils/data/exerciseAssets';
import type { ExerciseMuscleData } from '../../../utils/muscle/mapping';
import type { MuscleHypertrophyData } from '../../../utils/muscle/hypertrophy/hypertrophyScore';
import type { TrainingLevel } from '../../../utils/muscle/hypertrophy/muscleParams';
import { computeMuscleVolumeSync } from '../../../utils/muscle/volume/muscleVolumeCalculations';
import { toMuscleVolumeMapSum } from '../../../utils/muscle/volume/muscleVolumeUtils';
import { useLifetimeAchievement } from '../hooks/useLifetimeAchievement';
import { LifetimeAchievementCard } from './LifetimeAchievementCard';

interface MuscleLifetimeSectionProps {
  lifetimeData: WorkoutSet[];
  exerciseMuscleData: Map<string, ExerciseMuscleData>;
  secondarySetMultiplier: number;
  selectedMuscle: string | null;
  onMuscleClick: (muscleId: string) => void;
  workoutData: WorkoutSet[];
  assetsMap: Map<string, ExerciseAsset> | null;
  effectiveNow: Date;
  windowStart: Date | null;
  muscleRatesMap: Map<string, number>;
  trainingLevel: TrainingLevel;
  hypertrophyScores: MuscleHypertrophyData[];
}

export const MuscleLifetimeSection: React.FC<MuscleLifetimeSectionProps> = ({
  lifetimeData,
  exerciseMuscleData,
  secondarySetMultiplier,
  selectedMuscle,
  onMuscleClick,
  workoutData,
  assetsMap,
  effectiveNow,
  windowStart,
  muscleRatesMap,
  trainingLevel,
  hypertrophyScores,
}) => {
  const lifetimeMuscleVolumes = useMemo(() => {
    if (exerciseMuscleData.size === 0 || lifetimeData.length === 0) {
      return new Map<string, number>();
    }
    const allTimeVolume = computeMuscleVolumeSync(lifetimeData, exerciseMuscleData, secondarySetMultiplier, {
      trackExercises: false,
    });
    const detailedSets = new Map<string, number>();
    allTimeVolume.forEach((entry, svgId) => {
      detailedSets.set(svgId, entry.sets);
    });
    return toMuscleVolumeMapSum(detailedSets);
  }, [lifetimeData, exerciseMuscleData, secondarySetMultiplier]);

  const lifetimeAchievementData = useLifetimeAchievement({
    lifetimeMuscleVolumes,
    weeklyMuscleVolumes: muscleRatesMap,
    selectedMuscle,
  });

  return (
    <LifetimeAchievementCard
      data={lifetimeAchievementData}
      selectedMuscleId={selectedMuscle}
      onMuscleClick={onMuscleClick}
      workoutData={workoutData}
      assetsMap={assetsMap ?? undefined}
      effectiveNow={effectiveNow}
      windowStart={windowStart}
      muscleRatesMap={muscleRatesMap}
      trainingLevel={trainingLevel}
      hypertrophyScores={hypertrophyScores}
    />
  );
};
