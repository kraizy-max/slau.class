// Lecture timing, semester status and Google Meet link rules, shared by the API and the app.
// All times are Kampala wall-clock time (East Africa Time, UTC+3, no daylight saving),
// so a phone set to the wrong time zone still shows the right lecture state.

export const WEEK_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export type WeekDay = (typeof WEEK_DAYS)[number];

const KAMPALA_OFFSET = '+03:00';
const KAMPALA_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Kampala calendar date (YYYY-MM-DD) and weekday for an instant. */
export function kampalaToday(now: Date = new Date()): { isoDate: string; weekdayIndex: number } {
  const shifted = new Date(now.getTime() + KAMPALA_OFFSET_MS);
  const isoDate = shifted.toISOString().slice(0, 10);
  const jsDay = shifted.getUTCDay(); // 0 = Sunday
  return { isoDate, weekdayIndex: jsDay === 0 ? 6 : jsDay - 1 }; // 0 = Monday
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The date of `day` in the current Monday-to-Sunday week, in Kampala. */
export function dateThisWeek(day: WeekDay, now: Date = new Date()): string {
  const { isoDate, weekdayIndex } = kampalaToday(now);
  return addDays(isoDate, WEEK_DAYS.indexOf(day) - weekdayIndex);
}

export function isClockTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

// ---------------------------------------------------------------- semesters

export type SemesterStatus = 'open' | 'upcoming' | 'closed' | 'unscheduled';

export function semesterStatus(
  startDate: string | null,
  endDate: string | null,
  now: Date = new Date()
): SemesterStatus {
  if (!startDate || !endDate) return 'unscheduled';
  const today = kampalaToday(now).isoDate;
  if (today < startDate) return 'upcoming';
  if (today > endDate) return 'closed';
  return 'open';
}

/** Students may register and drop modules only while this is true. */
export function semesterAcceptsChanges(status: SemesterStatus): boolean {
  return status === 'open' || status === 'unscheduled';
}

// ---------------------------------------------------------------- Google Meet links

/**
 * Only https links on meet.google.com, with a meeting code or nickname after it
 * (https://meet.google.com/abc-defg-hij). Returns the cleaned link or null.
 */
export function cleanMeetUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (host !== 'meet.google.com') return null;
  if (!/^\/[A-Za-z0-9][A-Za-z0-9_\-/]*$/.test(url.pathname)) return null;
  return url.toString();
}

// ---------------------------------------------------------------- lecture cards
// Same states, labels and countdown wording as the prototype's module cards.

export type LectureLabel = 'Locked' | 'Join Meet' | 'Expired';

export interface LectureStatus {
  label: LectureLabel;
  targetDate: string;
  message: string;
  timerText: string;
  durationMinutes: number;
  progressPercent: number;
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) return `${days}d ${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
  if (hours > 0) return `${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
  return `${pad(mins)}m ${pad(secs)}s`;
}

function minutesOf(clock: string): number {
  const [h, m] = clock.split(':').map(Number);
  return h * 60 + m;
}

/** Status of this week's lecture for a unit that meets on `day` from `start` to `end`. */
export function lectureStatus(day: WeekDay, start: string, end: string, now: Date = new Date()): LectureStatus {
  const targetDate = dateThisWeek(day, now);
  const today = kampalaToday(now).isoDate;
  const startMs = Date.parse(`${targetDate}T${start}:00${KAMPALA_OFFSET}`);
  const endMs = Date.parse(`${targetDate}T${end}:00${KAMPALA_OFFSET}`);
  const nowMs = now.getTime();
  const durationMinutes = Math.max(1, minutesOf(end) - minutesOf(start));

  if (nowMs < startMs) {
    const secondsUntilStart = Math.max(1, Math.ceil((startMs - nowMs) / 1000));
    return {
      label: 'Locked',
      targetDate,
      message:
        today === targetDate
          ? `Lecture is locked until its scheduled start time (${start}).`
          : `Lecture is locked until ${targetDate} at ${start}.`,
      timerText: `Opens in ${formatCountdown(secondsUntilStart)}`,
      durationMinutes,
      progressPercent: 0,
    };
  }
  if (nowMs >= endMs) {
    const secondsSinceEnd = Math.max(0, Math.floor((nowMs - endMs) / 1000));
    return {
      label: 'Expired',
      targetDate,
      message: `Lecture expired at ${end} on ${targetDate}. This scheduled session (${start}–${end}) is now closed.`,
      timerText: secondsSinceEnd < 86400 ? `Ended ${formatCountdown(secondsSinceEnd)} ago` : `Closed ${targetDate} at ${end}`,
      durationMinutes,
      progressPercent: 100,
    };
  }
  const secondsRemaining = Math.max(1, Math.ceil((endMs - nowMs) / 1000));
  return {
    label: 'Join Meet',
    targetDate,
    message: `Live session open until ${end}.`,
    timerText: `Ends in ${formatCountdown(secondsRemaining)}`,
    durationMinutes,
    progressPercent: Math.min(100, Math.max(0, ((nowMs - startMs) / Math.max(1000, endMs - startMs)) * 100)),
  };
}
