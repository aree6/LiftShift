import { useMemo } from 'react';

import type { WorkoutSet } from '../../../types';
import { isWarmupSet } from '../../../utils/analysis/masterAlgorithm';
import { getSessionKey } from '../../../utils/date/dateUtils';
import { getLoadProgressionDirection } from '../../../utils/exercise/loadProgression';
import { computationCache } from '../../../utils/storage/computationCache';

const HISTORY_HOOKS_TTL = 10 * 60 * 1000;

export interface HistoricalSetsForExercise {
  exerciseName: string;
  sets: WorkoutSet[];
}

export const computeExerciseHistoricalSets = (
  data: WorkoutSet[],
  filterCacheKey?: string,
  scopeNames?: readonly string[],
  scopeKey: string = 'all',
) =>
  computationCache.getOrCompute(
    `historyHistoricalSets:v1:${filterCacheKey ?? ''}:scope:${scopeKey}`,
    data,
    () => {
      const allowed = scopeNames ? new Set(scopeNames) : null;
      const exerciseSessions = new Map<string, WorkoutSet[]>();

      for (const set of data) {
        if (!set.parsedDate) continue;
        if (!Number.isFinite(set.weight_kg) || !Number.isFinite(set.reps)) continue;
        if ((set.weight_kg || 0) <= 0 || (set.reps || 0) <= 0) continue;
        const sessionKey = getSessionKey(set);
        if (!sessionKey) continue;
        const exercise = set.exercise_title;
        if (allowed && !allowed.has(exercise)) continue;

        if (!exerciseSessions.has(exercise)) {
          exerciseSessions.set(exercise, []);
        }
        exerciseSessions.get(exercise)!.push(set);
      }

      const result = new Map<string, WorkoutSet[]>();
      exerciseSessions.forEach((sets, exerciseName) => {
        const groupedBySession = new Map<string, WorkoutSet[]>();
        for (const set of sets) {
          const sessionKey = getSessionKey(set);
          if (!sessionKey) continue;
          if (!groupedBySession.has(sessionKey)) {
            groupedBySession.set(sessionKey, []);
          }
          groupedBySession.get(sessionKey)!.push(set);
        }

        const sessions = Array.from(groupedBySession.entries())
          .sort((a, b) => {
            const aDate = a[1][0]?.parsedDate?.getTime() ?? 0;
            const bDate = b[1][0]?.parsedDate?.getTime() ?? 0;
            return bDate - aDate;
          })
          .flatMap(([, sessionSets]) => sessionSets);

        result.set(exerciseName, sessions);
      });

      return result;
    },
    { ttl: HISTORY_HOOKS_TTL },
  );

export const useExerciseHistoricalSets = (
  data: WorkoutSet[],
  filterCacheKey?: string,
  scopeNames?: readonly string[],
  scopeKey: string = 'all',
) =>
  useMemo(
    () => computeExerciseHistoricalSets(data, filterCacheKey, scopeNames, scopeKey),
    [data, filterCacheKey, scopeKey],
  );

export const computeExerciseVolumeHistory = (
  data: WorkoutSet[],
  filterCacheKey?: string,
  scopeNames?: readonly string[],
  scopeKey: string = 'all',
) =>
  computationCache.getOrCompute(
    `historyVolumeHistory:v1:${filterCacheKey ?? ''}:scope:${scopeKey}`,
    data,
    () => {
      const allowed = scopeNames ? new Set(scopeNames) : null;
      const exerciseHistory = new Map<string, { date: Date; volume: number; sessionKey: string }[]>();
      const sessionExercises = new Map<string, Map<string, { volume: number; date: Date }>>();

      for (const set of data) {
        if (!set.parsedDate) continue;
        if (isWarmupSet(set)) continue;
        if (!Number.isFinite(set.weight_kg) || !Number.isFinite(set.reps)) continue;
        if ((set.weight_kg || 0) <= 0 || (set.reps || 0) <= 0) continue;
        const sessionKey = getSessionKey(set);
        if (!sessionKey) continue;
        const exercise = set.exercise_title;
        if (allowed && !allowed.has(exercise)) continue;

        if (!sessionExercises.has(sessionKey)) {
          sessionExercises.set(sessionKey, new Map());
        }
        const sessionMap = sessionExercises.get(sessionKey)!;

        if (!sessionMap.has(exercise)) {
          sessionMap.set(exercise, { volume: 0, date: set.parsedDate });
        }
        const exData = sessionMap.get(exercise)!;
        exData.volume += (set.weight_kg || 0) * (set.reps || 0);
      }

      sessionExercises.forEach((exercises, sessionKey) => {
        exercises.forEach((entry, exerciseName) => {
          if (!exerciseHistory.has(exerciseName)) {
            exerciseHistory.set(exerciseName, []);
          }
          exerciseHistory.get(exerciseName)!.push({
            date: entry.date,
            volume: Number(entry.volume.toFixed(2)),
            sessionKey,
          });
        });
      });

      exerciseHistory.forEach((history) => {
        history.sort((a, b) => b.date.getTime() - a.date.getTime());
      });

      return exerciseHistory;
    },
    { ttl: HISTORY_HOOKS_TTL },
  );

export const useExerciseVolumeHistory = (
  data: WorkoutSet[],
  filterCacheKey?: string,
  scopeNames?: readonly string[],
  scopeKey: string = 'all',
) =>
  useMemo(
    () => computeExerciseVolumeHistory(data, filterCacheKey, scopeNames, scopeKey),
    [data, filterCacheKey, scopeKey],
  );

export const computeExerciseBestHistory = (
  data: WorkoutSet[],
  filterCacheKey?: string,
  scopeNames?: readonly string[],
  scopeKey: string = 'all',
) =>
  computationCache.getOrCompute(
    `historyBestHistory:v1:${filterCacheKey ?? ''}:scope:${scopeKey}`,
    data,
    () => {
      const allowed = scopeNames ? new Set(scopeNames) : null;
      const exerciseBests = new Map<string, { date: Date; weight: number; sessionKey: string; previousBest: number }[]>();

      const sortedSets = [...data]
        .filter((s) => s.parsedDate && s.weight_kg > 0 && !isWarmupSet(s) && (!allowed || allowed.has(s.exercise_title)))
        .map((s, i) => ({ s, i }))
        .sort((a, b) => {
          const dt = a.s.parsedDate!.getTime() - b.s.parsedDate!.getTime();
          if (dt !== 0) return dt;
          const dsi = (a.s.set_index || 0) - (b.s.set_index || 0);
          if (dsi !== 0) return dsi;
          return a.i - b.i;
        })
        .map((x) => x.s);

      const runningBest = new Map<string, number>();

      for (const set of sortedSets) {
        const exercise = set.exercise_title;
        const isLowerWeightBetter = getLoadProgressionDirection(exercise) === 'lower';
        const hasBest = runningBest.has(exercise);
        const currentBestRaw = runningBest.get(exercise) || 0;
        const sessionKey = getSessionKey(set);
        if (!sessionKey) continue;

        const isNewBest = !hasBest
          ? set.weight_kg > 0
          : (isLowerWeightBetter ? set.weight_kg < currentBestRaw : set.weight_kg > currentBestRaw);

        if (isNewBest) {
          if (!exerciseBests.has(exercise)) {
            exerciseBests.set(exercise, []);
          }
          exerciseBests.get(exercise)!.push({
            date: set.parsedDate!,
            weight: set.weight_kg,
            sessionKey,
            previousBest: hasBest ? currentBestRaw : 0,
          });
          runningBest.set(exercise, set.weight_kg);
        }
      }

      const currentBests = new Map<string, number>();
      runningBest.forEach((bestRaw, exercise) => {
        currentBests.set(exercise, bestRaw);
      });

      return { exerciseBests, currentBests };
    },
    { ttl: HISTORY_HOOKS_TTL },
  );

export const useExerciseBestHistory = (
  data: WorkoutSet[],
  filterCacheKey?: string,
  scopeNames?: readonly string[],
  scopeKey: string = 'all',
) =>
  useMemo(
    () => computeExerciseBestHistory(data, filterCacheKey, scopeNames, scopeKey),
    [data, filterCacheKey, scopeKey],
  );

export const computeExerciseVolumePrHistory = (
  data: WorkoutSet[],
  filterCacheKey?: string,
  scopeNames?: readonly string[],
  scopeKey: string = 'all',
) =>
  computationCache.getOrCompute(
    `historyVolumePrHistory:v1:${filterCacheKey ?? ''}:scope:${scopeKey}`,
    data,
    () => {
      const allowed = scopeNames ? new Set(scopeNames) : null;
      const exerciseVolumePrBests = new Map<
        string,
        {
          date: Date;
          volume: number;
          sessionKey: string;
          previousBest: number;
          weight: number;
          reps: number;
          setIndex: number;
        }[]
      >();

      const runningBest = new Map<string, number>();

      const sortedSets = [...data]
        .filter(
          (s) =>
            s.parsedDate &&
            !isWarmupSet(s) &&
            (s.weight_kg || 0) > 0 &&
            (s.reps || 0) > 0 &&
            (!allowed || allowed.has(s.exercise_title)),
        )
        .sort((a, b) => {
          const dt = a.parsedDate!.getTime() - b.parsedDate!.getTime();
          if (dt !== 0) return dt;
          return (a.set_index || 0) - (b.set_index || 0);
        });

      for (const set of sortedSets) {
        const exercise = set.exercise_title;
        const vol = (set.weight_kg || 0) * (set.reps || 0);
        const currentBest = runningBest.get(exercise) || 0;
        if (vol <= currentBest) continue;

        if (!exerciseVolumePrBests.has(exercise)) {
          exerciseVolumePrBests.set(exercise, []);
        }

        const sessionKey = getSessionKey(set);
        if (!sessionKey) continue;
        exerciseVolumePrBests.get(exercise)!.push({
          date: set.parsedDate!,
          volume: Number(vol.toFixed(2)),
          sessionKey,
          previousBest: Number(currentBest.toFixed(2)),
          weight: set.weight_kg,
          reps: set.reps,
          setIndex: set.set_index,
        });

        runningBest.set(exercise, vol);
      }

      return { exerciseVolumePrBests };
    },
    { ttl: HISTORY_HOOKS_TTL },
  );

export const useExerciseVolumePrHistory = (
  data: WorkoutSet[],
  filterCacheKey?: string,
  scopeNames?: readonly string[],
  scopeKey: string = 'all',
) =>
  useMemo(
    () => computeExerciseVolumePrHistory(data, filterCacheKey, scopeNames, scopeKey),
    [data, filterCacheKey, scopeKey],
  );
