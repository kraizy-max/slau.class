// Shapes shared by the Hono API and the React app.

import type { SemesterStatus, WeekDay } from './schedule';
import type { AssessmentType, AttendanceSource, AttendanceStatus } from './academics';
import type { Clearance, FeeSource, PaymentMethod, PaymentStatus } from './tuition';

/**
 * A bursar is an account that sees only fees: tuition per programme, bursaries,
 * payments and clearance. (Stored as an administrator with admin_scope = 'bursar'.)
 */
export type Role = 'student' | 'lecturer' | 'admin' | 'bursar';
export type AccountStatus = 'invited' | 'active' | 'disabled';

export interface SessionUser {
  id: string;
  role: Role;
  status: AccountStatus;
  displayName: string;
  email: string | null;
  regNumber: string | null;
  programmeCode: string | null;
  yearOfStudy: string | null;
  /** Students: the intake they joined, "YYYY-MM". */
  intake: string | null;
  /** Lecturers: the faculty/department they head, if they are a head of department. */
  hodFaculty: string | null;
  photoUrl: string | null;
  hasPassword: boolean;
  googleLinked: boolean;
  /** Still on the default password: must choose a new one before using the portal. */
  mustChangePassword: boolean;
}

export interface PortalSettings {
  brandName: string;
  /** Name of the active semester (set under Semesters, not here). */
  activeSemester: string;
  activeSemesterId: string | null;
  courseworkClearancePercent: number;
  examClearancePercent: number;
  meetMinAttendancePercent: number;
  maxUploadMb: number;
  /** UGX charged per semester when a student has no fee of their own; 0 = not set. */
  defaultTuitionFee: number;
}

export interface PublicConfig {
  brandName: string;
  activeSemester: string;
  googleSignInEnabled: boolean;
}

export interface AdminUserRow extends SessionUser {
  createdAt: string;
  /** Lecturers: codes of the units they teach in the active semester. */
  units: string[];
}

export interface ApiErrorBody {
  error: string;
  code?: string;
}

export interface Semester {
  id: string;
  name: string;
  startDate: string | null;
  endDate: string | null;
  isActive: boolean;
  status: SemesterStatus;
  unitCount: number;
}

export interface CourseUnit {
  id: string;
  code: string;
  title: string;
  programmeCode: string;
  programmeName: string;
  semesterId: string;
  semesterName: string;
  semesterStatus: SemesterStatus;
  credits: number;
  scheduleDay: WeekDay;
  startTime: string;
  endTime: string;
  room: string;
  /** Students only receive this for units they are enrolled in. */
  meetUrl: string | null;
  lecturerId: string;
  lecturerName: string;
  enrolledCount: number;
  /** Students: whether they are registered for this unit. */
  enrolled: boolean;
  /** Administrators only: may edit, delete or reassign this unit. */
  canEdit: boolean;
  /** Administrators, and the unit's own lecturer: may set its Google Meet link. */
  canEditMeetLink: boolean;
}

export interface CourseUnitInput {
  code: string;
  title: string;
  programmeCode: string;
  semesterId: string;
  credits: number;
  scheduleDay: WeekDay;
  startTime: string;
  endTime: string;
  room: string;
  meetUrl: string;
  lecturerId?: string;
}

export interface CourseUnitFormOptions {
  semesters: Semester[];
  programmes: Array<{ code: string; name: string; faculty: string }>;
  /** Lecturers who can be put in charge of a unit. */
  lecturers: Array<{ id: string; displayName: string; email: string | null }>;
}

export interface EnrolledStudent {
  id: string;
  displayName: string;
  regNumber: string | null;
  email: string | null;
  enrolledAt: string;
}

export interface PaymentRecord {
  id: string;
  studentId: string;
  studentName: string;
  regNumber: string | null;
  semesterId: string;
  semesterName: string;
  amount: number;
  method: PaymentMethod;
  reference: string;
  paidOn: string;
  status: PaymentStatus;
  rejectionReason: string | null;
  submittedAt: string;
  /** True when an administrator recorded it rather than the student. */
  recordedByAdmin: boolean;
  reviewedByName: string | null;
  reviewedAt: string | null;
}

export interface BursaryShare {
  sponsorName: string;
  percent: number;
}

export interface StudentTuition {
  semesterId: string;
  semesterName: string;
  clearance: Clearance;
  /** True when the fee was not set for this student (it is the programme fee or the university default). */
  usesDefaultFee: boolean;
  feeSource: FeeSource;
  /** Sponsors covering part of this student's tuition this semester. */
  bursaries: BursaryShare[];
  note: string | null;
  payments: PaymentRecord[];
}

export interface AdminTuitionRow {
  studentId: string;
  studentName: string;
  regNumber: string | null;
  programmeCode: string | null;
  ownFee: number | null;
  usesDefaultFee: boolean;
  feeSource: FeeSource;
  note: string | null;
  clearance: Clearance;
}

export interface ProgrammeFeeRow {
  programmeCode: string;
  programmeName: string;
  faculty: string;
  /** Null when no fee is set for the programme (students then use the university default). */
  fee: number | null;
  students: number;
}

export interface BursaryRecord {
  id: string;
  studentId: string;
  studentName: string;
  regNumber: string | null;
  programmeCode: string | null;
  semesterId: string;
  semesterName: string;
  percent: number;
  /** UGX covered: the student's fee times the percentage; null while no fee is set. */
  amount: number | null;
  sponsorName: string;
  note: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface FinanceSummaryRow {
  /** A programme code, or "—" for students with none. */
  key: string;
  label: string;
  students: number;
  /** Total of the fees of students whose fee is known. */
  expected: number;
  collected: number;
  bursary: number;
  outstanding: number;
  clearedCoursework: number;
  clearedExam: number;
}

export interface FinanceSummary {
  semesterId: string;
  semesterName: string;
  students: number;
  /** Students with no fee set at all: neither their own, a programme fee nor a default. */
  withoutFee: number;
  expected: number;
  collected: number;
  bursary: number;
  outstanding: number;
  pendingCount: number;
  pendingAmount: number;
  clearedCoursework: number;
  clearedExam: number;
  withBursary: number;
  byProgramme: FinanceSummaryRow[];
}

// ------------------------------------------------------------------ attendance

export interface ClassSessionSummary {
  id: string;
  sessionDate: string;
  weekNumber: number;
  source: AttendanceSource;
  meetImportedAt: string | null;
  presentCount: number;
  totalCount: number;
  savedByName: string | null;
  savedAt: string;
}

export interface RegisterRow {
  studentId: string;
  displayName: string;
  regNumber: string | null;
  email: string | null;
  status: AttendanceStatus | null;
  source: AttendanceSource | null;
  meetMinutes: number | null;
  meetName: string | null;
  note: string | null;
  /** When the student tapped Join Meet on this class day. */
  joinedAt: string | null;
}

export interface Register {
  unit: { id: string; code: string; title: string; scheduleDay: string; startTime: string; endTime: string };
  sessionDate: string;
  weekNumber: number;
  session: ClassSessionSummary | null;
  /** Minutes in the Google Meet call needed to count as present (setting × session length). */
  meetMinimumMinutes: number;
  rows: RegisterRow[];
}

export interface AttendanceEntryInput {
  studentId: string;
  status: AttendanceStatus;
  source: AttendanceSource;
  meetMinutes?: number | null;
  meetName?: string | null;
  note?: string;
}

export interface AttendanceRecordView {
  sessionId: string;
  courseUnitId: string;
  unitCode: string;
  unitTitle: string;
  studentId: string;
  studentName: string;
  regNumber: string | null;
  sessionDate: string;
  weekNumber: number;
  status: AttendanceStatus;
  source: AttendanceSource;
  meetMinutes: number | null;
  savedByName: string | null;
  savedAt: string;
}

export interface MissedClassSummary {
  id: string;
  unitCode: string;
  sessionDate: string;
  subject: string;
  body: string;
  createdAt: string;
}

export interface MissingSession {
  courseUnitId: string;
  unitCode: string;
  unitTitle: string;
  lecturerName: string;
  date: string;
}

// ------------------------------------------------------------------ assessments and grades

export interface AssessmentInput {
  title: string;
  type: AssessmentType;
  maxScore: number;
  weightPercent: number;
  dueDate: string;
  instructions: string;
  allowDownload: boolean;
  allowCopyPaste: boolean;
  published: boolean;
  /** Time limit per student, counted from when they press Start. null = untimed. */
  durationMinutes: number | null;
}

export interface AssessmentView extends AssessmentInput {
  id: string;
  courseUnitId: string;
  unitCode: string;
  unitTitle: string;
  /** Tuition share needed to open it: the university-wide threshold for its type. */
  requiredPercent: number;
  submissionCount: number;
  gradedCount: number;
}

export interface StudentAssessment {
  id: string;
  courseUnitId: string;
  unitCode: string;
  unitTitle: string;
  title: string;
  type: AssessmentType;
  maxScore: number;
  weightPercent: number;
  dueDate: string;
  allowDownload: boolean;
  allowCopyPaste: boolean;
  durationMinutes: number | null;
  requiredPercent: number;
  yourPercent: number;
  cleared: boolean;
  /** Still accepting answers (on or before the due date). */
  open: boolean;
  submittedAt: string | null;
  score: number | null;
  remarks: string | null;
}

export interface AssessmentPaper {
  assessment: StudentAssessment;
  instructions: string;
  answerText: string | null;
  /** The student has submitted something (typed or an uploaded file). */
  submitted: boolean;
  /** Changes still allowed after the first submission (two in all). */
  editsLeft: number;
  fileName: string | null;
  /** Timed assessments: the student has not pressed Start, so the questions are withheld. */
  needsStart: boolean;
  /** Timed assessments: this student's own clock, once started. */
  attempt: { startedAt: string; deadlineAt: string } | null;
  /** Server time when this was sent, so the countdown does not depend on the device clock. */
  serverNow: string;
}

export interface GradebookRow {
  studentId: string;
  displayName: string;
  regNumber: string | null;
  submittedAt: string | null;
  answerText: string | null;
  fileName: string | null;
  score: number | null;
  remarks: string | null;
}

export interface StudentUnitResult {
  courseUnitId: string;
  unitCode: string;
  unitTitle: string;
  credits: number;
  semesterName: string;
  items: Array<{ id: string; title: string; type: AssessmentType; maxScore: number; weightPercent: number; score: number; percent: number }>;
  /** Weighted mark out of 100 over the assessments graded so far; null when none. */
  percent: number | null;
  letter: string | null;
}

// ------------------------------------------------------------------ notifications and live updates

export type NotificationType = 'payment' | 'material' | 'assessment' | 'grade' | 'absence' | 'message' | 'event';

export interface NotificationView {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  /** The screen to open when the notification is clicked, e.g. "payments". */
  linkTab: string | null;
  createdAt: string;
  read: boolean;
}

export interface MessageView {
  id: string;
  senderId: string;
  recipientId: string;
  body: string;
  createdAt: string;
  readAt: string | null;
}

export type LiveEvent =
  | { kind: 'notification'; notification: NotificationView }
  | { kind: 'message'; message: MessageView; senderName: string };

// ------------------------------------------------------------------ messages

export interface Contact {
  id: string;
  displayName: string;
  role: Role;
  /** e.g. "BAIT/2025/001", "Lecturer · BAIT1101", "Administrator". */
  detail: string;
}

export interface Conversation {
  contact: Contact;
  lastMessage: MessageView | null;
  unread: number;
}

// ------------------------------------------------------------------ documents

export type MaterialCategory = 'lecture_notes' | 'slides' | 'syllabus' | 'lab_guide' | 'reading';

export interface MaterialView {
  id: string;
  courseUnitId: string;
  unitCode: string;
  unitTitle: string;
  title: string;
  category: MaterialCategory;
  description: string | null;
  linkUrl: string | null;
  hasFile: boolean;
  fileName: string | null;
  fileSize: number | null;
  mimeType: string | null;
  published: boolean;
  uploadedByName: string | null;
  createdAt: string;
  canEdit: boolean;
}

// ------------------------------------------------------------------ calendar

export type EventCategory = 'academic' | 'registration' | 'examination' | 'holiday' | 'seminar' | 'campus_life' | 'deadline';

export interface CalendarItem {
  id: string;
  kind: 'event' | 'class' | 'assessment' | 'semester';
  title: string;
  category: EventCategory | null;
  startDate: string;
  endDate: string | null;
  /** Classes only: "09:00–12:00". */
  time: string | null;
  location: string | null;
  description: string | null;
  unitCode: string | null;
  /** Events aimed at one programme (students of that programme see it). */
  programmeCode: string | null;
  canEdit: boolean;
}

/** A student in a head of department's department. */
export interface HodStudent {
  id: string;
  displayName: string;
  regNumber: string | null;
  programmeCode: string | null;
  yearOfStudy: string | null;
  intake: string | null;
  registeredCount: number;
}

/** One module offered to a student's programme, with whether the student is registered. */
export interface HodStudentModule {
  id: string;
  code: string;
  title: string;
  credits: number;
  semesterName: string;
  scheduleDay: string;
  startTime: string;
  endTime: string;
  lecturerName: string;
  enrolled: boolean;
  /** False once the semester has ended: nothing can change. */
  canChange: boolean;
}
