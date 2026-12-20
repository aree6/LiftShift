import { differenceInCalendarWeeks, subWeeks } from 'date-fns';
import { WorkoutSet } from '../../../types';
import { getSessionKey } from '../../date/dateUtils';
import { getLocalWeekStart, toLocalDateKey } from '../../date/dateKeys';
import { isWarmupSet } from '../classification/setClassification';

export interface StreakInfo {
  currentStreak: number;
  longestStreak: number;
  isOnStreak: boolean;
  streakType: 'hot' | 'warm' | 'cold';
  workoutsThisWeek: number;
  avgWorkoutsPerWeek: number;
  totalWeeksTracked: number;
  weeksWithWorkouts: number;
  consistencyScore: number;
}

const streakCache = new WeakMap<WorkoutSet[], Map<number, StreakInfo>>();

export const calculateStreakInfo = (data: WorkoutSet[], now: Date = new Date(0)): StreakInfo => {
  const nowTs = now.getTime();
  let byTime = streakCache.get(data);
  const cached = byTime?.get(nowTs);
  if (cached) return cached;
  const computeAndStore = (value: StreakInfo): StreakInfo => {
    if (!byTime) {
      byTime = new Map();
      streakCache.set(data, byTime);
    }
    if (byTime.size < 8) byTime.set(nowTs, value);
    return value;
  };
  if (data.length === 0) {
    return computeAndStore({
      currentStreak: 0,
      longestStreak: 0,
      isOnStreak: false,
      streakType: 'cold',
      workoutsThisWeek: 0,
      avgWorkoutsPerWeek: 0,
      totalWeeksTracked: 0,
      weeksWithWorkouts: 0,
      consistencyScore: 0,
    });
  }

  const workoutDates = new Set<string>();
  const workoutWeeks = new Set<string>();
  const workoutSessions = new Set<string>();
  const sessionsThisWeek = new Set<string>();
  const thisWeekStart = getLocalWeekStart(now);
  const thisWeekStartMs = thisWeekStart.getTime();
  const nowMs = now.getTime();

  for (const set of data) {
    if (set.parsedDate && !isWarmupSet(set)) {
      const d = set.parsedDate;
      workoutDates.add(toLocalDateKey(d));
      workoutWeeks.add(toLocalDateKey(getLocalWeekStart(d)));

      const sessionKey = getSessionKey(set);
      if (sessionKey) {
        workoutSessions.add(sessionKey);
        const ts = d.getTime();
        if (ts >= thisWeekStartMs && ts <= nowMs) {
          sessionsThisWeek.add(sessionKey);
        }
      }
    }
  }

  const sortedDates = Array.from(workoutDates).sort();
  if (sortedDates.length === 0) {
    return computeAndStore({
      currentStreak: 0,
      longestStreak: 0,
      isOnStreak: false,
      streakType: 'cold',
      workoutsThisWeek: 0,
      avgWorkoutsPerWeek: 0,
      totalWeeksTracked: 0,
      weeksWithWorkouts: 0,
      consistencyScore: 0,
    });
  }

  const firstDate = new Date(sortedDates[0]);
  const workoutsThisWeek = sessionsThisWeek.size;

  const sortedWeeks = Array.from(workoutWeeks).sort();
  let currentStreak = 0;
  let longestStreak = 0;
  let tempStreak = 0;

  const thisWeekKey = toLocalDateKey(thisWeekStart);
  const lastWeekKey = toLocalDateKey(subWeeks(thisWeekStart, 1));

  const hasThisWeek = workoutWeeks.has(thisWeekKey);
  const hasLastWeek = workoutWeeks.has(lastWeekKey);

  for (let i = sortedWeeks.length - 1; i >= 0; i--) {
    const weekDate = new Date(sortedWeeks[i]);
    const expectedPrevWeek = i > 0 ? new Date(sortedWeeks[i - 1]) : null;

    tempStreak++;

    if (expectedPrevWeek) {
      const weekDiff = differenceInCalendarWeeks(weekDate, expectedPrevWeek, { weekStartsOn: 1 });
      if (weekDiff > 1) {
        if (tempStreak > longestStreak) longestStreak = tempStreak;
        tempStreak = 0;
      }
    }
  }
  if (tempStreak > longestStreak) longestStreak = tempStreak;

  if (hasThisWeek || hasLastWeek) {
    let checkWeek = hasThisWeek ? thisWeekStart : subWeeks(thisWeekStart, 1);
    currentStreak = 0;
    while (workoutWeeks.has(toLocalDateKey(checkWeek))) {
      currentStreak++;
      checkWeek = subWeeks(checkWeek, 1);
    }
  }

  const totalWeeksTracked = Math.max(1, differenceInCalendarWeeks(now, firstDate, { weekStartsOn: 1 }) + 1);
  const weeksWithWorkouts = workoutWeeks.size;
  const consistencyScore = Math.round((weeksWithWorkouts / totalWeeksTracked) * 100);

  const avgWorkoutsPerWeek = totalWeeksTracked > 0
    ? Math.round((workoutSessions.size / totalWeeksTracked) * 10) / 10
    : 0;

  let streakType: 'hot' | 'warm' | 'cold' = 'cold';
  if (currentStreak >= 4) streakType = 'hot';
  else if (currentStreak >= 2) streakType = 'warm';

  return computeAndStore({
    currentStreak,
    longestStreak,
    isOnStreak: hasThisWeek || hasLastWeek,
    streakType,
    workoutsThisWeek,
    avgWorkoutsPerWeek,
    totalWeeksTracked,
    weeksWithWorkouts,
    consistencyScore,
  });
};
