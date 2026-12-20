// Grades, attendance rates and teaching weeks, shared by the API and the screens.

export type AssessmentType = 'coursework' | 'quiz' | 'project' | 'exam';
export const ASSESSMENT_TYPES: AssessmentType[] = ['coursework', 'quiz', 'project', 'exam'];
export const ASSESSMENT_TYPE_LABEL: Record<AssessmentType, string> = {
  coursework: 'Coursework',
  quiz: 'Quiz',
  project: 'Project',
  exam: 'Examination',
};

export type AttendanceStatus = 'present' | 'late' | 'absent' | 'excused';
export const ATTENDANCE_STATUSES: AttendanceStatus[] = ['present', 'late', 'absent', 'excused'];
export const ATTENDANCE_LABEL: Record<AttendanceStatus, string> = {
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
  excused: 'Excused',
};
export type AttendanceSource = 'manual' | 'meet_report';
export const SOURCE_LABEL: Record<AttendanceSource, string> = { manual: 'Manual', meet_report: 'Joined Meet' };

/** Present, late and excused all count as attended, as in the prototype. */
export function attended(status: AttendanceStatus): boolean {
  return status !== 'absent';
}

/** The prototype's letter scale. */
export function letterGrade(percent: number): string {
  if (percent >= 80) return 'A';
  if (percent >= 75) return 'B+';
  if (percent >= 70) return 'B';
  if (percent >= 65) return 'C+';
  if (percent >= 60) return 'C';
  if (percent >= 55) return 'D+';
  if (percent >= 50) return 'D';
  return 'F';
}

/**
 * Teaching week of a date: week 1 starts on the semester's start date. Without
 * semester dates, weeks are counted from 1 January (as the prototype did).
 */
export function teachingWeek(isoDate: string, semesterStart: string | null): number {
  const day = 24 * 60 * 60 * 1000;
  const target = Date.parse(`${isoDate}T00:00:00Z`);
  if (semesterStart) {
    const diff = Math.floor((target - Date.parse(`${semesterStart}T00:00:00Z`)) / day);
    if (diff >= 0) return Math.min(60, Math.floor(diff / 7) + 1);
  }
  const jan1 = Date.parse(`${isoDate.slice(0, 4)}-01-01T00:00:00Z`);
  return Math.min(60, Math.floor((target - jan1) / day / 7) + 1);
}

/** Joining the Meet more than this many minutes after the class starts counts as late. */
export const LATE_AFTER_MINUTES = 15;

/** Students need this many minutes in the Google Meet call to be marked present. */
export function meetMinimumMinutes(startTime: string, endTime: string, percent: number): number {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return Math.ceil(((toMin(endTime) - toMin(startTime)) * percent) / 100);
}

/** Longest time limit a lecturer can set on a timed assessment. */
export const MAX_DURATION_MINUTES = 600;
/** Seconds of leeway after the countdown ends, so an answer sent at zero still arrives. */
export const TIMER_GRACE_SECONDS = 15;

/** The last instant of a due date (YYYY-MM-DD) in Kampala time, in milliseconds. */
export function endOfDueDateMs(dueDate: string): number {
  return Date.parse(`${dueDate}T23:59:59.999+03:00`);
}

/** A student's personal deadline: their time limit, but never later than the end of the due date. */
export function attemptDeadlineMs(startedAtMs: number, durationMinutes: number, dueDate: string): number {
  return Math.min(startedAtMs + durationMinutes * 60_000, endOfDueDateMs(dueDate));
}

/** Stored as the typed answer when a student submits only an uploaded answer sheet. */
export const FILE_ONLY_ANSWER = 'Answer sheet uploaded as a file.';
/** After the first submission a student may edit and submit again this many times, until the due date. */
export const MAX_SUBMISSION_EDITS = 2;
