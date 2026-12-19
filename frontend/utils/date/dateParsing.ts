const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

const buildLocalDate = (
  year: number,
  monthIndex: number,
  day: number,
  hours: number,
  minutes: number,
  seconds: number,
): Date | undefined => {
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(monthIndex) ||
    !Number.isFinite(day) ||
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds)
  ) {
    return undefined;
  }
  if (year <= 1970 || year >= 2100) return undefined;

  const date = new Date(year, monthIndex, day, hours, minutes, seconds, 0);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== monthIndex ||
    date.getDate() !== day ||
    date.getHours() !== hours ||
    date.getMinutes() !== minutes ||
    date.getSeconds() !== seconds
  ) {
    return undefined;
  }
  return date;
};

const ISO_LOCAL_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/;
const HEVY_LOCAL_RE = /^(\d{1,2}) ([A-Za-z]{3}) (\d{4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?$/;

/**
 * Fast path for the date formats CSV imports and Hevy data use most.
 * Returns undefined when the string doesn't match either shape (or is not a
 * valid local date), letting callers fall back to the full date-fns parser.
 */
export const parseCommonLocalDateTime = (raw: string): Date | undefined => {
  const s = raw.trim();
  if (!s) return undefined;

  const iso = ISO_LOCAL_RE.exec(s);
  if (iso) {
    const year = Number(iso[1]);
    const monthIndex = Number(iso[2]) - 1;
    const day = Number(iso[3]);
    const hours = Number(iso[4]);
    const minutes = Number(iso[5]);
    const seconds = iso[6] ? Number(iso[6]) : 0;
    return buildLocalDate(year, monthIndex, day, hours, minutes, seconds);
  }

  const hevy = HEVY_LOCAL_RE.exec(s);
  if (hevy) {
    const monthIndex = MONTH_INDEX[hevy[2].toLowerCase()];
    if (monthIndex === undefined) return undefined;
    const year = Number(hevy[3]);
    const day = Number(hevy[1]);
    const hours = Number(hevy[4]);
    const minutes = Number(hevy[5]);
    const seconds = hevy[6] ? Number(hevy[6]) : 0;
    return buildLocalDate(year, monthIndex, day, hours, minutes, seconds);
  }

  return undefined;
};

const pad2 = (value: number): string => (value < 10 ? `0${value}` : String(value));
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** Fast equivalent of date-fns `format(date, 'dd MMM yyyy, HH:mm')` (local time). */
export const formatCsvDateTime = (date: Date): string =>
  `${pad2(date.getDate())} ${MONTH_ABBR[date.getMonth()] ?? ''} ${date.getFullYear()}, ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

const MAX_PARSE_CACHE = 4000;

/** Small bounded memo used by the date parsers: repeated workout timestamps dominate CSV/API hydration. */
export const createDateParseCache = () => {
  const cache = new Map<string, Date | null>();
  return {
    get: (key: string): Date | undefined | null => {
      if (!cache.has(key)) return null;
      const hit = cache.get(key);
      return hit === null ? undefined : hit;
    },
    has: (key: string): boolean => cache.has(key),
    set: (key: string, value: Date | undefined): void => {
      if (cache.size >= MAX_PARSE_CACHE) cache.clear();
      cache.set(key, value ?? null);
    },
  };
};
