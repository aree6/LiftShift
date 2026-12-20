import type { WorkoutSet } from '../../types';
import type { TimePeriod } from './dateWindows';
import {
  formatDayContraction,
  formatMonthYearContraction,
  formatWeekContraction,
  formatYearContraction,
} from './dateFormatting';

export interface DateKeyResult {
  key: string;
  timestamp: number;
  label: string;
}

const pad2 = (value: number): string => (value < 10 ? `0${value}` : String(value));

/** Local-time yyyy-MM-dd key without date-fns format() overhead. */
export const toLocalDateKey = (date: Date): string =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

/** Local-time yyyy-MM key. */
export const toLocalMonthKey = (date: Date): string =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;

/** Local-time yyyy key. */
export const toLocalYearKey = (date: Date): string => String(date.getFullYear()).padStart(4, '0');

export const getLocalDayStart = (date: Date): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** Monday-based local week start, matching date-fns startOfWeek({ weekStartsOn: 1 }). */
export const getLocalWeekStart = (date: Date): Date => {
  const daysSinceMonday = (date.getDay() + 6) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysSinceMonday);
};

export const getLocalMonthStart = (date: Date): Date =>
  new Date(date.getFullYear(), date.getMonth(), 1);

export const getLocalYearStart = (date: Date): Date =>
  new Date(date.getFullYear(), 0, 1);

export const getDateKey = (date: Date, period: TimePeriod): DateKeyResult => {
  let start: Date;
  let key: string;
  let label: string;

  if (period === 'daily') {
    start = getLocalDayStart(date);
    key = toLocalDateKey(start);
    label = formatDayContraction(start);
  } else if (period === 'weekly') {
    start = getLocalWeekStart(date);
    key = `wk-${toLocalDateKey(start)}`;
    label = formatWeekContraction(start);
  } else if (period === 'monthly') {
    start = getLocalMonthStart(date);
    key = toLocalMonthKey(start);
    label = formatMonthYearContraction(start);
  } else {
    start = getLocalYearStart(date);
    key = toLocalYearKey(start);
    label = formatYearContraction(start);
  }

  return {
    key,
    timestamp: start.getTime(),
    label,
  };
};

export const sortByTimestamp = <T extends { timestamp: number }>(arr: T[], ascending = true): T[] => {
  return [...arr].sort((a, b) => (ascending ? a.timestamp - b.timestamp : b.timestamp - a.timestamp));
};

export const DATE_FORMAT_HEVY = 'd MMM yyyy, HH:mm';

const sessionKeyCache = new WeakMap<object, string>();

export const getSessionKey = (set: Pick<WorkoutSet, 'start_time' | 'title' | 'parsedDate'>): string => {
  const cached = sessionKeyCache.get(set);
  if (cached !== undefined) return cached;
  const start = String(set.start_time ?? '').trim();
  const title = String(set.title ?? '').trim();
  const ts = set.parsedDate?.getTime?.() ?? NaN;
  const dateKey = Number.isFinite(ts) ? String(ts) : '';
  let key: string;
  if (start && title) key = `${start}_${title}`;
  else if (start) key = start;
  else if (dateKey && title) key = `${dateKey}_${title}`;
  else key = dateKey || title;
  sessionKeyCache.set(set, key);
  return key;
};
