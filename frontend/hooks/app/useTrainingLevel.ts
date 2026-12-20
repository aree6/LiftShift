import { useMemo } from 'react';
import { differenceInMonths } from 'date-fns';
import type { WorkoutSet } from '../../types';
import { isWarmupSet } from '../../utils/analysis/classification';
import { isUnilateralSet } from '../../utils/analysis/classification/setClassification';
import { calculateUnifiedScore, findCurrentCheckpointIndexByScore, CHECKPOINTS } from '../../utils/training/trainingTimeline';
import type { TrainingLevel } from '../../utils/muscle/hypertrophy/muscleParams';

interface UseTrainingLevelResult {
  /** User's training level based on data history (sets + months) */
  trainingLevel: TrainingLevel;
  /** Months of training history found in data */
  monthsTraining: number;
  /** Total lifetime sets */
  totalSets: number;
  /** Earliest workout date in the dataset */
  earliestDate: Date | null;
}

/**
 * Calculate user's training level from their workout history.
 * This provides personalized volume thresholds based on training experience.
 * 
 * Uses a sets-based approach:
 * - Total sets = primary driver (measures actual work done)
 * - Months = secondary minimum (prevents speed-running)
 * 
 * The checkpoint system handles the progression:
 * - Beginner: Seedling → Sprout → Sapling
 * - Intermediate: Foundation → Builder → Sculptor
 * - Advanced: Elite → Master → Legend
 * 
 * Volume thresholds by level (see muscleParams.ts for source of truth):
 * - beginner: { mv: 4, mev: 8, mrv: 16, maxv: 20 }
 * - intermediate: { mv: 6, mev: 12, mrv: 22, maxv: 28 }
 * - advanced: { mv: 8, mev: 15, mrv: 26, maxv: 32 }
 */
const trainingLevelCache = new WeakMap<WorkoutSet[], Map<number, UseTrainingLevelResult>>();

const computeTrainingLevel = (data: WorkoutSet[], effectiveNow?: Date): UseTrainingLevelResult => {
  let byNow = trainingLevelCache.get(data);
  const nowTs = effectiveNow?.getTime() ?? 0;
  const cached = byNow?.get(nowTs);
  if (cached) return cached;

  let result: UseTrainingLevelResult;
  if (!data || data.length === 0) {
    result = {
      trainingLevel: 'beginner',
      monthsTraining: 0,
      totalSets: 0,
      earliestDate: null,
    };
  } else {
    // Count total sets and find earliest date
    let totalSets = 0;
    let earliestDate: Date | null = null;

    for (const set of data) {
      if (isWarmupSet(set)) continue;

      const date = set.parsedDate;
      if (!date) continue;

      if (!earliestDate || date < earliestDate) {
        earliestDate = date;
      }

      // Count sets (0.5 for unilateral, 1 for bilateral)
      totalSets += isUnilateralSet(set) ? 0.5 : 1;
    }

    if (!earliestDate) {
      result = {
        trainingLevel: 'beginner',
        monthsTraining: 0,
        totalSets: 0,
        earliestDate: null,
      };
    } else {
      const referenceNow = effectiveNow ?? new Date();
      const monthsTraining = differenceInMonths(referenceNow, earliestDate);

      // Use checkpoint index to determine training level
      const unifiedScore = calculateUnifiedScore(totalSets, monthsTraining);
      const checkpointIndex = findCurrentCheckpointIndexByScore(unifiedScore);
      const currentCheckpoint = CHECKPOINTS[checkpointIndex];
      const trainingLevel = currentCheckpoint.phase;

      result = {
        trainingLevel,
        monthsTraining,
        totalSets,
        earliestDate,
      };
    }
  }

  if (!byNow) {
    byNow = new Map();
    trainingLevelCache.set(data, byNow);
  }
  if (byNow.size < 8) byNow.set(nowTs, result);
  return result;
};

export const useTrainingLevel = (
  data: WorkoutSet[],
  effectiveNow?: Date
): UseTrainingLevelResult => {
  return useMemo(() => computeTrainingLevel(data, effectiveNow), [data, effectiveNow]);
};

export type { TrainingLevel };
