// Attendance registers (issue 2).
//
// A lecturer (or admin) opens the register for a unit and date, fills it in by
// hand or from a Google Meet attendance report (parsed in the browser), reviews it and
// saves. Saving records the class session (who held it and when), each student's
// status with its source, and a missed-class summary for each absent student.

import { Hono } from 'hono';
import { z } from 'zod';
import { attended, teachingWeek, meetMinimumMinutes } from '../../shared/academics';
import { WEEK_DAYS } from '../../shared/schedule';
import type {
  AttendanceRecordView,
  ClassSessionSummary,
  MissedClassSummary,
  MissingSession,
  Register,
  RegisterRow,
} from '../../shared/types';
import type { AppEnv } from '../env';
import { ApiError, nowIso, readJson } from '../lib/http';
import { requireRole, signedInUser } from '../lib/session';
import { notify, sendEmail } from '../lib/notify';
import { getSettings } from '../lib/settings';
import { kampalaIsoDate, staffUnit } from '../lib/units';
import { audit } from '../lib/users';

export const attendanceRoutes = new Hono<AppEnv>();

const DATE = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => new Date(`${v}T00:00:00Z`).toISOString().startsWith(v), 'That date does not exist.');

interface SessionRow {
  id: string;
  session_date: string;
  week_number: number;
  source: ClassSessionSummary['source'];
  meet_imported_at: string | null;
  present_count: number;
  total_count: number;
  saved_by_name: string | null;
  saved_at: string;
}

function toSession(r: SessionRow): ClassSessionSummary {
  return {
    id: r.id,
    sessionDate: r.session_date,
    weekNumber: r.week_number,
    source: r.source,
    meetImportedAt: r.meet_imported_at,
    presentCount: r.present_count,
    totalCount: r.total_count,
    savedByName: r.saved_by_name,
    savedAt: r.saved_at,
  };
}

const SESSION_SELECT = `SELECT cs.*, u.display_name AS saved_by_name FROM class_sessions cs LEFT JOIN users u ON u.id = cs.saved_by`;

interface RecordRow {
  session_id: string;
  course_unit_id: string;
  unit_code: string;
  unit_title: string;
  student_id: string;
  student_name: string;
  reg_number: string | null;
  session_date: string;
  week_number: number;
  status: AttendanceRecordView['status'];
  source: AttendanceRecordView['source'];
  meet_minutes: number | null;
  saved_by_name: string | null;
  saved_at: string;
}

const RECORD_SELECT = `
  SELECT a.session_id, cs.course_unit_id, cu.code AS unit_code, cu.title AS unit_title, a.student_id,
         st.display_name AS student_name, st.reg_number, cs.session_date, cs.week_number, a.status, a.source, a.meet_minutes, sb.display_name AS saved_by_name, a.saved_at
  FROM attendance a
  JOIN class_sessions cs ON cs.id = a.session_id
  JOIN course_units cu ON cu.id = cs.course_unit_id
  JOIN users st ON st.id = a.student_id
  LEFT JOIN users sb ON sb.id = a.saved_by`;

function toRecord(r: RecordRow): AttendanceRecordView {
  return {
    sessionId: r.session_id,
    courseUnitId: r.course_unit_id,
    unitCode: r.unit_code,
    unitTitle: r.unit_title,
    studentId: r.student_id,
    studentName: r.student_name,
    regNumber: r.reg_number,
    sessionDate: r.session_date,
    weekNumber: r.week_number,
    status: r.status,
    source: r.source,
    meetMinutes: r.meet_minutes,
    savedByName: r.saved_by_name,
    savedAt: r.saved_at,
  };
}

// ------------------------------------------------------------------ lecturers and admins

attendanceRoutes.get('/course-units/:id/sessions', requireRole('lecturer', 'admin'), async (c) => {
  const unit = await staffUnit(c.env.DB, signedInUser(c), c.req.param('id'));
  const { results } = await c.env.DB.prepare(`${SESSION_SELECT} WHERE cs.course_unit_id = ? ORDER BY cs.session_date DESC`)
    .bind(unit.id)
    .all<SessionRow>();
  return c.json({ sessions: results.map(toSession) });
});

/** Every saved attendance record for a unit: the lecturer's per-student view. */
attendanceRoutes.get('/course-units/:id/attendance', requireRole('lecturer', 'admin'), async (c) => {
  const unit = await staffUnit(c.env.DB, signedInUser(c), c.req.param('id'));
  const { results } = await c.env.DB.prepare(`${RECORD_SELECT} WHERE cs.course_unit_id = ? ORDER BY cs.session_date`)
    .bind(unit.id)
    .all<RecordRow>();
  return c.json({ records: results.map(toRecord) });
});

/** A registered student taps Join Meet: the time is kept so the register can fill itself in. */
attendanceRoutes.post('/course-units/:id/join', requireRole('student'), async (c) => {
  const student = signedInUser(c);
  const unitId = c.req.param('id');
  const enrolled = await c.env.DB.prepare(`SELECT 1 FROM enrollments WHERE course_unit_id = ? AND student_id = ? AND status = 'enrolled'`)
    .bind(unitId, student.id)
    .first();
  if (!enrolled) throw new ApiError(403, 'You are not registered for this unit.', 'not_enrolled');
  await c.env.DB.prepare('INSERT OR IGNORE INTO meet_joins (course_unit_id, session_date, student_id, joined_at) VALUES (?, ?, ?, ?)')
    .bind(unitId, kampalaIsoDate(), student.id, nowIso())
    .run();
  return c.json({ ok: true });
});

attendanceRoutes.get('/course-units/:id/register/:date', requireRole('lecturer', 'admin'), async (c) => {
  const date = DATE.safeParse(c.req.param('date'));
  if (!date.success) throw new ApiError(400, 'Use a date like 2026-12-14.', 'invalid_input');
  const unit = await staffUnit(c.env.DB, signedInUser(c), c.req.param('id'));
  const settings = await getSettings(c.env.DB);
  const session = await c.env.DB.prepare(`${SESSION_SELECT} WHERE cs.course_unit_id = ? AND cs.session_date = ?`)
    .bind(unit.id, date.data)
    .first<SessionRow>();
  // Registered students, plus anyone who has a record for this session even if they dropped since.
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.display_name, u.reg_number, u.email, a.status, a.source, a.meet_minutes, a.meet_name, a.note, j.joined_at
     FROM users u
     LEFT JOIN attendance a ON a.student_id = u.id AND a.session_id = ?
     LEFT JOIN meet_joins j ON j.student_id = u.id AND j.course_unit_id = ? AND j.session_date = ?
     WHERE u.id IN (SELECT student_id FROM enrollments WHERE course_unit_id = ? AND status = 'enrolled')
        OR a.session_id IS NOT NULL
     ORDER BY u.display_name`
  )
    .bind(session?.id ?? '', unit.id, date.data, unit.id)
    .all<{
      joined_at: string | null;
      id: string;
      display_name: string;
      reg_number: string | null;
      email: string | null;
      status: RegisterRow['status'];
      source: RegisterRow['source'];
      meet_minutes: number | null;
      meet_name: string | null;
      note: string | null;
    }>();
  const register: Register = {
    unit: { id: unit.id, code: unit.code, title: unit.title, scheduleDay: unit.schedule_day, startTime: unit.start_time, endTime: unit.end_time },
    sessionDate: date.data,
    weekNumber: teachingWeek(date.data, unit.semester_start),
    session: session ? toSession(session) : null,
    meetMinimumMinutes: meetMinimumMinutes(unit.start_time, unit.end_time, settings.meetMinAttendancePercent),
    rows: results.map((r) => ({
      studentId: r.id,
      displayName: r.display_name,
      regNumber: r.reg_number,
      email: r.email,
      status: r.status,
      source: r.source,
      meetMinutes: r.meet_minutes,
      meetName: r.meet_name,
      note: r.note,
      joinedAt: r.joined_at,
    })),
  };
  return c.json(register);
});

const saveSchema = z.object({
  meetImportedAt: z.string().datetime().nullable().optional(),
  entries: z
    .array(
      z.object({
        studentId: z.string().min(1).max(64),
        status: z.enum(['present', 'late', 'absent', 'excused']),
        source: z.enum(['manual', 'meet_report']),
        meetMinutes: z.number().int().min(0).max(1440).nullable().optional(),
        meetName: z.string().trim().max(120).nullable().optional(),
        note: z.string().trim().max(300).optional(),
      })
    )
    .min(1, 'There is nobody on the register.')
    .max(1000),
});

attendanceRoutes.put('/course-units/:id/register/:date', requireRole('lecturer', 'admin'), async (c) => {
  const viewer = signedInUser(c);
  const date = DATE.safeParse(c.req.param('date'));
  if (!date.success) throw new ApiError(400, 'Use a date like 2026-12-14.', 'invalid_input');
  if (date.data > kampalaIsoDate()) throw new ApiError(400, 'Attendance cannot be saved for a future date.', 'future_date');
  const unit = await staffUnit(c.env.DB, viewer, c.req.param('id'));
  const body = await readJson(c, saveSchema);
  const db = c.env.DB;

  if (unit.semester_start && (date.data < unit.semester_start || date.data > (unit.semester_end ?? date.data))) {
    throw new ApiError(400, `That date is outside the unit’s semester (${unit.semester_start} to ${unit.semester_end}).`, 'outside_semester');
  }
  const ids = [...new Set(body.entries.map((e) => e.studentId))];
  if (ids.length !== body.entries.length) throw new ApiError(400, 'A student appears twice on the register.', 'invalid_input');

  // Everyone on the register must be registered for the unit, or already on this session's register.
  const existingSession = await db
    .prepare('SELECT id FROM class_sessions WHERE course_unit_id = ? AND session_date = ?')
    .bind(unit.id, date.data)
    .first<{ id: string }>();
  const placeholders = ids.map(() => '?').join(',');
  const { results: allowed } = await db
    .prepare(
      `SELECT u.id, u.display_name, u.reg_number, u.email FROM users u
       WHERE u.id IN (${placeholders}) AND (
         u.id IN (SELECT student_id FROM enrollments WHERE course_unit_id = ? AND status = 'enrolled')
         OR u.id IN (SELECT student_id FROM attendance WHERE session_id = ?))`
    )
    .bind(...ids, unit.id, existingSession?.id ?? '')
    .all<{ id: string; display_name: string; reg_number: string | null; email: string | null }>();
  if (allowed.length !== ids.length) {
    throw new ApiError(400, 'The register includes someone who is not registered for this unit. Reload it and try again.', 'not_enrolled');
  }
  const studentById = new Map(allowed.map((s) => [s.id, s]));

  // Which students were already marked absent, so each absence gets one summary only.
  const previouslyAbsent = new Set<string>();
  if (existingSession) {
    const { results } = await db
      .prepare(`SELECT student_id FROM attendance WHERE session_id = ? AND status = 'absent'`)
      .bind(existingSession.id)
      .all<{ student_id: string }>();
    for (const r of results) previouslyAbsent.add(r.student_id);
  }

  const now = nowIso();
  const sessionId = existingSession?.id ?? crypto.randomUUID();
  const week = teachingWeek(date.data, unit.semester_start);
  const presentCount = body.entries.filter((e) => attended(e.status)).length;
  const sessionSource = body.entries.some((e) => e.source === 'meet_report') ? 'meet_report' : 'manual';

  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO class_sessions (id, course_unit_id, session_date, week_number, source, meet_imported_at, present_count, total_count, saved_by, saved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (course_unit_id, session_date) DO UPDATE SET week_number = excluded.week_number, source = excluded.source,
           meet_imported_at = COALESCE(excluded.meet_imported_at, class_sessions.meet_imported_at),
           present_count = excluded.present_count, total_count = excluded.total_count,
           saved_by = excluded.saved_by, saved_at = excluded.saved_at`
      )
      .bind(sessionId, unit.id, date.data, week, sessionSource, body.meetImportedAt ?? null, presentCount, body.entries.length, viewer.id, now),
    ...body.entries.map((e) =>
      db
        .prepare(
          `INSERT INTO attendance (session_id, student_id, status, source, meet_minutes, meet_name, note, saved_by, saved_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (session_id, student_id) DO UPDATE SET status = excluded.status, source = excluded.source,
             meet_minutes = excluded.meet_minutes, meet_name = excluded.meet_name, note = excluded.note,
             saved_by = excluded.saved_by, saved_at = excluded.saved_at`
        )
        .bind(sessionId, e.studentId, e.status, e.source, e.meetMinutes ?? null, e.meetName ?? null, e.note || null, viewer.id, now)
    ),
  ];

  // The automated catch-up summary for newly absent students: stored in the
  // portal, announced in the notification bell, and emailed when possible.
  const summaries: Array<{ studentId: string; email: string | null; subject: string; text: string }> = [];
  const newlyAbsent = body.entries.filter((e) => e.status === 'absent' && !previouslyAbsent.has(e.studentId));
  for (const e of newlyAbsent) {
    const student = studentById.get(e.studentId)!;
    const subject = `[${unit.code}] Missed class summary — ${date.data} (Week ${week})`;
    const text = [
      `Dear ${student.display_name}${student.reg_number ? ` (${student.reg_number})` : ''},`,
      '',
      `You were recorded as ABSENT for ${unit.code}: ${unit.title} on ${date.data} (Week ${week}).`,
      ...(e.note ? [`Lecturer’s note: ${e.note}`] : []),
      '',
      'Please review the lecture notes for this unit and contact your lecturer through the portal if you have questions.',
    ].join('\n');
    summaries.push({ studentId: e.studentId, email: student.email, subject, text });
    statements.push(
      db
        .prepare(
          `INSERT INTO missed_class_summaries (id, student_id, session_id, subject, body, created_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (student_id, session_id) DO NOTHING`
        )
        .bind(crypto.randomUUID(), e.studentId, sessionId, subject, text, now)
    );
  }

  await db.batch(statements);
  await notify(
    c,
    summaries.map((s) => ({
      userId: s.studentId,
      type: 'absence',
      title: `Absence recorded: ${unit.code}`,
      body: `You were marked absent on ${date.data} (Week ${week}). Read the missed-class summary on your Overview.`,
      linkTab: 'overview',
    }))
  );
  for (const s of summaries) sendEmail(c, s.email, s.subject, s.text);
  await audit(db, viewer.id, 'attendance.save', { type: 'class_session', id: sessionId }, {
    unit: unit.code,
    date: date.data,
    source: sessionSource,
    present: presentCount,
    total: body.entries.length,
  });
  return c.json({ ok: true, sessionId, presentCount, total: body.entries.length, absenceSummaries: newlyAbsent.length });
});

/** Scheduled classes (active semester, up to yesterday, last 8 weeks at most) with no register saved. */
attendanceRoutes.get('/admin/attendance/missing', requireRole('admin'), async (c) => {
  const db = c.env.DB;
  const semester = await db
    .prepare('SELECT id, start_date, end_date FROM semesters WHERE is_active = 1')
    .first<{ id: string; start_date: string | null; end_date: string | null }>();
  if (!semester) return c.json({ missing: [] });

  const today = kampalaIsoDate();
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86400_000).toISOString().slice(0, 10);
  const eightWeeksAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 56 * 86400_000).toISOString().slice(0, 10);
  const from = semester.start_date && semester.start_date > eightWeeksAgo ? semester.start_date : eightWeeksAgo;
  const to = semester.end_date && semester.end_date < yesterday ? semester.end_date : yesterday;

  const [{ results: units }, { results: held }] = await Promise.all([
    db
      .prepare(
        `SELECT cu.id, cu.code, cu.title, cu.schedule_day, l.display_name AS lecturer_name,
                (SELECT COUNT(*) FROM enrollments e WHERE e.course_unit_id = cu.id AND e.status = 'enrolled') AS students
         FROM course_units cu JOIN users l ON l.id = cu.lecturer_id WHERE cu.semester_id = ?`
      )
      .bind(semester.id)
      .all<{ id: string; code: string; title: string; schedule_day: string; lecturer_name: string; students: number }>(),
    db
      .prepare(
        `SELECT cs.course_unit_id, cs.session_date FROM class_sessions cs JOIN course_units cu ON cu.id = cs.course_unit_id
         WHERE cu.semester_id = ? AND cs.session_date BETWEEN ? AND ?`
      )
      .bind(semester.id, from, to)
      .all<{ course_unit_id: string; session_date: string }>(),
  ]);
  const heldSet = new Set(held.map((h) => `${h.course_unit_id}|${h.session_date}`));
  const missing: MissingSession[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86400_000) {
    const d = new Date(t);
    const iso = d.toISOString().slice(0, 10);
    const day = WEEK_DAYS[(d.getUTCDay() + 6) % 7];
    for (const u of units) {
      if (u.students > 0 && u.schedule_day === day && !heldSet.has(`${u.id}|${iso}`)) {
        missing.push({ courseUnitId: u.id, unitCode: u.code, unitTitle: u.title, lecturerName: u.lecturer_name, date: iso });
      }
    }
  }
  missing.sort((a, b) => b.date.localeCompare(a.date) || a.unitCode.localeCompare(b.unitCode));
  return c.json({ missing, from, to });
});

// ------------------------------------------------------------------ students

attendanceRoutes.get('/attendance/me', requireRole('student'), async (c) => {
  const student = signedInUser(c);
  const [records, summaries] = await Promise.all([
    c.env.DB.prepare(`${RECORD_SELECT} WHERE a.student_id = ? ORDER BY cs.session_date DESC`).bind(student.id).all<RecordRow>(),
    c.env.DB.prepare(
      `SELECT m.id, cu.code AS unit_code, cs.session_date, m.subject, m.body, m.created_at
       FROM missed_class_summaries m JOIN class_sessions cs ON cs.id = m.session_id JOIN course_units cu ON cu.id = cs.course_unit_id
       WHERE m.student_id = ? ORDER BY cs.session_date DESC LIMIT 50`
    )
      .bind(student.id)
      .all<{ id: string; unit_code: string; session_date: string; subject: string; body: string; created_at: string }>(),
  ]);
  const missed: MissedClassSummary[] = summaries.results.map((m) => ({
    id: m.id,
    unitCode: m.unit_code,
    sessionDate: m.session_date,
    subject: m.subject,
    body: m.body,
    createdAt: m.created_at,
  }));
  return c.json({ records: records.results.map(toRecord), missed });
});
