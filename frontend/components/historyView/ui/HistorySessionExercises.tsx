import React from 'react';
import type { ExerciseMuscleData } from '../../../utils/muscle/mapping';
import type { WeightUnit } from '../../../utils/storage/localStorage';
import type { BodyMapGender } from '../../bodyMap/BodyMap';
import type { Session } from '../utils/historySessions';
import type { ExerciseBestEvent, ExerciseVolumePrEvent } from '../utils/historyViewTypes';
import { HistoryExerciseCard } from './HistoryExerciseCard';
import { HistoryCardSkeleton } from './HistoryCardSkeleton';
import { LazyRender } from '../../ui/LazyRender';
import { ExerciseAsset } from '../../../utils/data/exerciseAssets';
import type { TooltipState } from './HistoryTooltipPortal';
import type { WorkoutSet } from '../../../types';
import type { TrainingLevel } from '../../../utils/muscle/hypertrophy/muscleParams';

interface HistorySessionExercisesProps {
  session: Session;
  eager?: boolean;
  assetsMap: Map<string, ExerciseAsset> | null;
  exerciseMuscleData: Map<string, ExerciseMuscleData>;
  bodyMapGender: BodyMapGender;
  weightUnit: WeightUnit;
  exerciseVolumeHistory: Map<string, { date: Date; volume: number; sessionKey: string }[]>;
  exerciseBests: Map<string, ExerciseBestEvent[]>;
  currentBests: Map<string, number>;
  exerciseVolumePrBests: Map<string, ExerciseVolumePrEvent[]>;
  exerciseHistoricalSets: Map<string, WorkoutSet[]>;
  trainingLevel: TrainingLevel;
  onExerciseClick?: (exerciseName: string) => void;
  onTooltipToggle: (e: React.MouseEvent, data: any, variant: 'set' | 'macro') => void;
  onMouseEnter: (e: React.MouseEvent, data: any, variant: 'set' | 'macro') => void;
  onClearTooltip: () => void;
  setTooltip: (state: TooltipState | null) => void;
}

export const HistorySessionExercises: React.FC<HistorySessionExercisesProps> = React.memo(function HistorySessionExercises({
  session,
  eager = false,
  assetsMap,
  exerciseMuscleData,
  bodyMapGender,
  weightUnit,
  exerciseVolumeHistory,
  exerciseBests,
  currentBests,
  exerciseVolumePrBests,
  exerciseHistoricalSets,
  trainingLevel,
  onExerciseClick,
  onTooltipToggle,
  onMouseEnter,
  onClearTooltip,
  setTooltip,
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2 animate-in fade-in">
      {session.exercises.map((group, groupIndex) => (
        <LazyRender
          key={`${session.key}:${group.exerciseName}`}
          className="w-full"
          placeholder={<HistoryCardSkeleton minHeight={260} />}
          rootMargin="200px 0px"
          eager={eager && groupIndex === 0}
        >
          <HistoryExerciseCard
            sessionKey={session.key}
            group={group}
            assetsMap={assetsMap}
            exerciseMuscleData={exerciseMuscleData}
            bodyMapGender={bodyMapGender}
            weightUnit={weightUnit}
            exerciseVolumeHistory={exerciseVolumeHistory}
            exerciseBests={exerciseBests}
            currentBests={currentBests}
            exerciseVolumePrBests={exerciseVolumePrBests}
            exerciseHistoricalSets={exerciseHistoricalSets}
            trainingLevel={trainingLevel}
            onExerciseClick={onExerciseClick}
            onTooltipToggle={onTooltipToggle}
            onMouseEnter={onMouseEnter}
            onClearTooltip={onClearTooltip}
            setTooltip={setTooltip}
          />
        </LazyRender>
      ))}
    </div>
  );
});
