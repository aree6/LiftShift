import React from 'react';
import { BodyMap, BodyMapGender } from '../../bodyMap/BodyMap';
import { MUSCLE_NAMES, MUSCLE_IDS } from '../../../utils/muscle/mapping';
import type { TooltipState } from './HistoryTooltipPortal';
import { SEMI_FANCY_FONT } from '../../../utils/ui/uiConstants';

interface HistorySessionBodyMapProps {
  muscleVolumes: Map<string, number>;
  muscleMaxVolume: number;
  bodyMapGender: BodyMapGender;
  setTooltip: (state: TooltipState | null) => void;
}

const formatSets = (value: number): string => {
  const rounded = Math.round(value * 100) / 100;
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
};

export const getMuscleSetsListData = (muscleVolumes: Map<string, number>) => {
  const muscleList: { id: string; name: string; sets: number }[] = [];
  MUSCLE_IDS.forEach((muscleId) => {
    const sets = muscleVolumes.get(muscleId) || 0;
    if (sets > 0) {
      muscleList.push({
        id: muscleId,
        name: MUSCLE_NAMES[muscleId as keyof typeof MUSCLE_NAMES] || muscleId,
        sets,
      });
    }
  });
  return muscleList.sort((a, b) => b.sets - a.sets);
};

export const MuscleSetsList: React.FC<{ muscleVolumes: Map<string, number> }> = React.memo(function MuscleSetsList({ muscleVolumes }) {
  const sortedMuscles = React.useMemo(() => getMuscleSetsListData(muscleVolumes), [muscleVolumes]);

  if (sortedMuscles.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-x-2 mt-5 gap-y-0.5 text-[12px] sm:text-sm">
      {sortedMuscles.map((muscle) => (
        <span key={muscle.id} className="text-slate-600 dark:text-slate-400">
          <span className="capitalize" style={SEMI_FANCY_FONT}>{muscle.name}</span>
          <span className="text-slate-500 dark:text-slate-500">: </span>
          <span>{formatSets(muscle.sets)}</span>
          <span className="text-slate-500 dark:text-slate-500"> {Math.abs(muscle.sets - 1) < 0.000001 ? 'set' : 'sets'}</span>
        </span>
      ))}
    </div>
  );
});

// Hoisted so the memoized BodyMap keeps stable prop identities across renders.
const BODY_MAP_STROKE = { width: 3, color: '#484a68', opacity: 0.8 } as const;
const noopPartClick = () => {};

export const HistorySessionBodyMap: React.FC<HistorySessionBodyMapProps> = React.memo(function HistorySessionBodyMap({
  muscleVolumes,
  muscleMaxVolume,
  bodyMapGender,
  setTooltip,
}) {
  return (
  <BodyMap
    onPartClick={noopPartClick}
    selectedPart={null}
    muscleVolumes={muscleVolumes}
    maxVolume={muscleMaxVolume}
    compact
    compactFill
    interactive
    gender={bodyMapGender}
    stroke={BODY_MAP_STROKE}
    onPartHover={(muscleId, ev) => {
      if (!muscleId || !ev) {
        setTooltip(null);
        return;
      }
      const hoveredEl = (ev.target as Element | null)?.closest('g[id]');
      const rect = hoveredEl?.getBoundingClientRect();
      if (!rect) return;
      const label = (MUSCLE_NAMES as any)[muscleId] || muscleId;
      const sets = muscleVolumes.get(muscleId) || 0;
      const setsText = formatSets(sets);
      setTooltip({ rect, title: label, body: `${setsText} sets`, status: 'info' });
    }}
  />
  );
});
