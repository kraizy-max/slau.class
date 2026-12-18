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
export type AttendanceSource = 'manual' | 'zoom_report';
export const SOURCE_LABEL: Record<AttendanceSource, string> = { manual: 'Manual', zoom_report: 'Zoom report' };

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

/** Students need this many minutes in the Zoom meeting to be marked present. */
export function zoomMinimumMinutes(startTime: string, endTime: string, percent: number): number {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return Math.ceil(((toMin(endTime) - toMin(startTime)) * percent) / 100);
}

/** Stored as the typed answer when a student submits only an uploaded answer sheet. */
export const FILE_ONLY_ANSWER = 'Answer sheet uploaded as a file.';
/** After the first submission a student may edit and submit again this many times, until the due date. */
export const MAX_SUBMISSION_EDITS = 2;
