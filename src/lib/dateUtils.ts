/**
 * Authoritative Asia/Bangkok (+07:00) calendar date & timeframe utilities.
 * Ensures consistent dates, exam countdowns, streaks, and Mon–Sun week bounds
 * across Student Dashboard, Study Planner, Parent Dashboard, Reminders, and PDF exports
 * regardless of the user's browser or container local timezone.
 */

export const BANGKOK_TIMEZONE = 'Asia/Bangkok';
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Formats any Date or ISO string into a calendar date string (YYYY-MM-DD) in Asia/Bangkok.
 */
export function getBangkokDateKey(input: Date | string | number = new Date()): string {
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) {
    return getBangkokDateKey(new Date());
  }
  const shifted = new Date(dt.getTime() + BANGKOK_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parses a calendar date string (YYYY-MM-DD) into Gregorian { year, month, day }.
 * Automatically converts Buddhist Era (พ.ศ., year >= 2400) to Common Era (ค.ศ., year - 543).
 */
export function parseCalendarYmd(raw: string | null | undefined): {
  year: number;
  month: number;
  day: number;
} | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(trimmed);
  if (!match) return null;
  let year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year >= 2400) {
    year -= 543;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const verify = new Date(Date.UTC(year, month - 1, day));
  if (
    verify.getUTCFullYear() !== year ||
    verify.getUTCMonth() !== month - 1 ||
    verify.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

/**
 * Normalizes a calendar date string (including Buddhist Era YYYY-MM-DD) into Gregorian YYYY-MM-DD.
 */
export function normalizeCalendarDateYmd(
  raw: string | null | undefined,
  fallbackYmd?: string
): string {
  const parsed = parseCalendarYmd(raw);
  if (!parsed) {
    return fallbackYmd ?? getBangkokDateKey();
  }
  return `${String(parsed.year).padStart(4, '0')}-${String(parsed.month).padStart(2, '0')}-${String(parsed.day).padStart(2, '0')}`;
}

/**
 * Pure integer calendar-day difference between two YYYY-MM-DD dates (toYmd - fromYmd).
 * Uses UTC midnight so DST transitions never cause off-by-one errors.
 * Example: daysBetweenYmd('2026-12-12', '2027-03-12') === 90.
 */
export function daysBetweenYmd(fromYmd: string, toYmd: string): number {
  const a = parseCalendarYmd(fromYmd);
  const b = parseCalendarYmd(toYmd);
  if (!a || !b) return 0;
  const utcA = Date.UTC(a.year, a.month - 1, a.day);
  const utcB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((utcB - utcA) / 86400000);
}

/**
 * Adds a whole number of calendar days to a YYYY-MM-DD date string without timezone drift.
 */
export function addDaysToYmd(baseYmd: string, days: number): string {
  const parsed = parseCalendarYmd(baseYmd) ?? parseCalendarYmd(getBangkokDateKey())!;
  const dt = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + Math.round(days)));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Converts a YYYY-MM-DD date string to start-of-day (00:00:00.000) in Asia/Bangkok as epoch ms.
 */
export function bangkokStartOfDayMs(ymd: string): number {
  const parsed = parseCalendarYmd(ymd);
  if (!parsed) return Date.now();
  return Date.UTC(parsed.year, parsed.month - 1, parsed.day, 0, 0, 0, 0) - BANGKOK_OFFSET_MS;
}

/**
 * Converts a YYYY-MM-DD date string to end-of-day (23:59:59.999) in Asia/Bangkok as epoch ms.
 */
export function bangkokEndOfDayMs(ymd: string): number {
  const parsed = parseCalendarYmd(ymd);
  if (!parsed) return Date.now();
  return Date.UTC(parsed.year, parsed.month - 1, parsed.day, 23, 59, 59, 999) - BANGKOK_OFFSET_MS;
}

/**
 * Returns the current Monday–Sunday week bounds in Asia/Bangkok timezone.
 */
export function getBangkokWeekBounds(now: Date = new Date()): {
  mondayYmd: string;
  sundayYmd: string;
  todayYmd: string;
  startMs: number;
  endMs: number;
  daysRemaining: number;
} {
  const todayYmd = getBangkokDateKey(now);
  const parsed = parseCalendarYmd(todayYmd)!;
  const utcDay = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = utcDay === 0 ? -6 : 1 - utcDay;
  const mondayYmd = addDaysToYmd(todayYmd, diffToMonday);
  const sundayYmd = addDaysToYmd(mondayYmd, 6);
  const daysPassed = Math.max(0, daysBetweenYmd(mondayYmd, todayYmd));
  const daysRemaining = Math.max(1, 7 - daysPassed);
  return {
    mondayYmd,
    sundayYmd,
    todayYmd,
    startMs: bangkokStartOfDayMs(mondayYmd),
    endMs: bangkokEndOfDayMs(sundayYmd),
    daysRemaining,
  };
}

/**
 * Returns inclusive Asia/Bangkok calendar-day range for rolling windows (1=today, 7=last 7 days, 30=last 30 days).
 */
export function getBangkokWindowDateRange(
  windowDays: number,
  now: Date = new Date()
): {
  startYmd: string;
  endYmd: string;
  startMs: number;
  endMs: number;
} {
  const safeDays = Math.max(1, Math.floor(windowDays));
  const endYmd = getBangkokDateKey(now);
  const startYmd = addDaysToYmd(endYmd, -(safeDays - 1));
  return {
    startYmd,
    endYmd,
    startMs: bangkokStartOfDayMs(startYmd),
    endMs: bangkokEndOfDayMs(endYmd),
  };
}

/**
 * Returns current time-of-day in minutes (0..1439) in Asia/Bangkok timezone.
 */
export function getBangkokTimeMinutes(now: Date = new Date()): number {
  const shifted = new Date(now.getTime() + BANGKOK_OFFSET_MS);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}
