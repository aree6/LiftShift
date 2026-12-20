import React from 'react';
import type { ExerciseMuscleData } from '../../../utils/muscle/mapping';
import { buildSessionMuscleHeatmap } from '../utils/muscleHeatmaps';
import { toMuscleVolumeMap } from '../../../utils/muscle/mapping';
import type { Session } from '../utils/historySessions';
import type { WeightUnit } from '../../../utils/storage/localStorage';
import type { BodyMapGender } from '../../bodyMap/BodyMap';
import { HistorySessionHeaderCard } from './HistorySessionHeaderCard';
import { HistorySessionExercises } from './HistorySessionExercises';
import { HistoryRestDivider } from './HistoryRestDivider';
import { Reveal } from '../../ui/Reveal';
import { formatRestDuration, isSameCalendarDay } from '../utils/historyViewConstants';
import { findPreviousRoutineSession } from '../utils/routineNameMatcher';
import type { ExerciseBestEvent, ExerciseVolumePrEvent } from '../utils/historyViewTypes';
import type { TooltipState } from './HistoryTooltipPortal';
import { ExerciseAsset } from '../../../utils/data/exerciseAssets';
import type { WorkoutSet } from '../../../types';
import type { TrainingLevel } from '../../../utils/muscle/hypertrophy/muscleParams';

interface HistorySessionBlockProps {
  session: Session;
  index: number;
  eager?: boolean;
  currentSessions: Session[];
  sessions: Session[];
  collapsedSessions: Set<string>;
  setCollapsedSessions: React.Dispatch<React.SetStateAction<Set<string>>>;
  weightUnit: WeightUnit;
  bodyMapGender: BodyMapGender;
  exerciseMuscleData: Map<string, ExerciseMuscleData>;
  assetsMap: Map<string, ExerciseAsset> | null;
  effectiveNow: Date;
  isLightMode: boolean;
  exerciseVolumeHistory: Map<string, { date: Date; volume: number; sessionKey: string }[]>;
  exerciseBests: Map<string, ExerciseBestEvent[]>;
  currentBests: Map<string, number>;
  exerciseVolumePrBests: Map<string, ExerciseVolumePrEvent[]>;
  exerciseHistoricalSets: Map<string, WorkoutSet[]>;
  trainingLevel: TrainingLevel;
  secondarySetMultiplier: number;
  onExerciseClick?: (exerciseName: string) => void;
  onTooltipToggle: (e: React.MouseEvent, data: any, variant: 'set' | 'macro') => void;
  onMouseEnter: (e: React.MouseEvent, data: any, variant: 'set' | 'macro') => void;
  onClearTooltip: () => void;
  setTooltip: (state: TooltipState | null) => void;
  onNavigateToSession?: (sessionKey: string) => void;
}

export const HistorySessionBlock: React.FC<HistorySessionBlockProps> = React.memo(function HistorySessionBlock({
  session,
  index,
  eager = false,
  currentSessions,
  sessions,
  collapsedSessions,
  setCollapsedSessions,
  weightUnit,
  bodyMapGender,
  exerciseMuscleData,
  assetsMap,
  effectiveNow,
  isLightMode,
  exerciseVolumeHistory,
  exerciseBests,
  currentBests,
  exerciseVolumePrBests,
  exerciseHistoricalSets,
  trainingLevel,
  secondarySetMultiplier,
  onExerciseClick,
  onTooltipToggle,
  onMouseEnter,
  onClearTooltip,
  setTooltip,
  onNavigateToSession,
}) {
  // Heatmap derivation runs only when the session/data inputs actually
  // change — not on unrelated re-renders such as tooltip hover in
  // HistoryView (which re-renders this subtree's parent).
  const { sessionMuscleVolumes, sessionMuscleMaxVolume, sessionHeatmapHasData } = React.useMemo(() => {
    const allSessionSets = session.exercises.flatMap((e) => e.sets);
    const heatmap = buildSessionMuscleHeatmap(allSessionSets, exerciseMuscleData, secondarySetMultiplier);
    const volumes = toMuscleVolumeMap(heatmap.volumes);
    let maxVolume = 1;
    for (const v of volumes.values()) {
      if (v > maxVolume) maxVolume = v;
    }
    return {
      sessionMuscleVolumes: volumes,
      sessionMuscleMaxVolume: maxVolume,
      sessionHeatmapHasData: heatmap.volumes.size > 0,
    };
  }, [session, exerciseMuscleData, secondarySetMultiplier]);

  const isCollapsed = collapsedSessions.has(session.key);
  const exerciseCount = session.exercises.length;

  const previousDisplayedSession = index > 0 ? currentSessions[index - 1] : null;
  const restMs = previousDisplayedSession?.date && session.date
    ? previousDisplayedSession.date.getTime() - session.date.getTime()
    : null;
  const restText = restMs != null ? formatRestDuration(restMs) : null;
  const restIsDayBreak = !!(previousDisplayedSession?.date && session.date && !isSameCalendarDay(previousDisplayedSession.date, session.date));

  const prevSession = React.useMemo(
    () => findPreviousRoutineSession(session, sessions),
    [session, sessions],
  );

  const toggleCollapsed = React.useCallback(() => {
    setCollapsedSessions((prev) => {
      const next = new Set(prev);
      if (next.has(session.key)) next.delete(session.key);
      else next.add(session.key);
      return next;
    });
  }, [session.key, setCollapsedSessions]);

  return (
    <React.Fragment key={session.key}>
      {index > 0 && restText && (
        <HistoryRestDivider restText={restText} isDayBreak={restIsDayBreak} />
      )}
      <Reveal
        className="space-y-1 sm:space-y-2"
        style={{ animationDelay: `${index * 100}ms` }}
      >
        <HistorySessionHeaderCard
          session={session}
          effectiveNow={effectiveNow}
          weightUnit={weightUnit}
          exerciseCount={exerciseCount}
          prevSession={prevSession}
          isCollapsed={isCollapsed}
          isLightMode={isLightMode}
          sessionHeatmapHasData={sessionHeatmapHasData}
          sessionMuscleVolumes={sessionMuscleVolumes}
          sessionMuscleMaxVolume={sessionMuscleMaxVolume}
          bodyMapGender={bodyMapGender}
          setTooltip={setTooltip}
          toggleCollapsed={toggleCollapsed}
          onNavigateToSession={onNavigateToSession}
        />

        {!isCollapsed && (
          <HistorySessionExercises
            session={session}
            eager={eager}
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
        )}
      </Reveal>
    </React.Fragment>
  );
});
