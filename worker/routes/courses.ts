// Course units and module registration.
//
// Rules enforced here, on the server:
// - Only administrators create, edit or delete course units, and they decide
//   which lecturer teaches each one. A lecturer can teach any number of units.
// - A lecturer can change exactly one thing: the Zoom link of a unit they teach.
// - Zoom links must be https on zoom.us or a zoom.us subdomain (issue 3).
// - Students see units of their own programme, register and drop only while the
//   semester is open, and receive a unit's Zoom link only once registered.
// - A unit with registered students cannot be deleted or moved to another
//   programme or semester, so no registration is lost.

import { Hono } from 'hono';
import { z } from 'zod';
import { normaliseRegNumber } from '../../shared/programmes';
import { cleanZoomUrl, isClockTime, semesterAcceptsChanges, semesterStatus, WEEK_DAYS } from '../../shared/schedule';
import type { CourseUnit, CourseUnitFormOptions, EnrolledStudent, SessionUser } from '../../shared/types';
import type { AppEnv } from '../env';
import { ApiError, nowIso, readJson } from '../lib/http';
import { requireRole, signedInUser } from '../lib/session';
import { audit } from '../lib/users';
import { listSemesters } from './semesters';

export const courses = new Hono<AppEnv>();
export const enrollments = new Hono<AppEnv>();

interface UnitRow {
  id: string;
  code: string;
  title: string;
  programme_code: string;
  programme_name: string;
  semester_id: string;
  semester_name: string;
  start_date: string | null;
  end_date: string | null;
  credits: number;
  schedule_day: CourseUnit['scheduleDay'];
  start_time: string;
  end_time: string;
  room: string;
  zoom_url: string | null;
  lecturer_id: string;
  lecturer_name: string;
  enrolled_count: number;
  my_status: string | null;
}

const UNIT_SELECT = `
  SELECT u.*, p.name AS programme_name, s.name AS semester_name, s.start_date, s.end_date,
         l.display_name AS lecturer_name,
         (SELECT COUNT(*) FROM enrollments e WHERE e.course_unit_id = u.id AND e.status = 'enrolled') AS enrolled_count,
         (SELECT e.status FROM enrollments e WHERE e.course_unit_id = u.id AND e.student_id = ?) AS my_status
  FROM course_units u
  JOIN programmes p ON p.code = u.programme_code
  JOIN semesters s ON s.id = u.semester_id
  JOIN users l ON l.id = u.lecturer_id`;

function toUnit(row: UnitRow, viewer: SessionUser): CourseUnit {
  const enrolled = row.my_status === 'enrolled';
  const canSeeLink = viewer.role !== 'student' || enrolled;
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    programmeCode: row.programme_code,
    programmeName: row.programme_name,
    semesterId: row.semester_id,
    semesterName: row.semester_name,
    semesterStatus: semesterStatus(row.start_date, row.end_date),
    credits: row.credits,
    scheduleDay: row.schedule_day,
    startTime: row.start_time,
    endTime: row.end_time,
    room: row.room,
    zoomUrl: canSeeLink ? row.zoom_url : null,
    lecturerId: row.lecturer_id,
    lecturerName: row.lecturer_name,
    enrolledCount: row.enrolled_count,
    enrolled,
    canEdit: viewer.role === 'admin',
    canEditZoomLink: viewer.role === 'admin' || (viewer.role === 'lecturer' && row.lecturer_id === viewer.id),
  };
}

async function loadUnit(db: D1Database, id: string, viewer: SessionUser): Promise<UnitRow | null> {
  return db.prepare(`${UNIT_SELECT} WHERE u.id = ?`).bind(viewer.id, id).first<UnitRow>();
}

async function mustLoadUnit(db: D1Database, id: string, viewer: SessionUser): Promise<UnitRow> {
  const row = await loadUnit(db, id, viewer);
  if (!row) throw new ApiError(404, 'No such course unit.', 'not_found');
  return row;
}

async function activeLecturer(db: D1Database, lecturerId: string | undefined): Promise<string> {
  if (!lecturerId) throw new ApiError(400, 'lecturerId: Choose the lecturer who teaches this unit.', 'invalid_input');
  const lecturer = await db.prepare(`SELECT 1 FROM users WHERE id = ? AND role = 'lecturer' AND status != 'disabled'`).bind(lecturerId).first();
  if (!lecturer) throw new ApiError(400, 'lecturerId: That person is not an active lecturer.', 'invalid_input');
  return lecturerId;
}

const zoomLink = z
  .string()
  .trim()
  .max(500)
  .default('')
  .transform((v, ctx) => {
    if (!v) return null;
    const cleaned = cleanZoomUrl(v);
    if (!cleaned) {
      ctx.addIssue({
        code: 'custom',
        message: 'The Zoom link must start with https:// and be on zoom.us (for example https://us02web.zoom.us/j/…).',
      });
      return z.NEVER;
    }
    return cleaned;
  });

// ------------------------------------------------------------------ reading

// The bursar has no use for course units, so the list is closed to that role.
courses.get('/', requireRole('student', 'lecturer', 'admin'), async (c) => {
  const viewer = signedInUser(c);
  const where: string[] = [];
  const args: unknown[] = [viewer.id];

  if (viewer.role === 'student') {
    if (!viewer.programmeCode) return c.json({ units: [] });
    where.push('u.programme_code = ?');
    args.push(viewer.programmeCode);
  } else if (viewer.role === 'lecturer') {
    where.push('u.lecturer_id = ?');
    args.push(viewer.id);
  }
  const semesterId = c.req.query('semesterId');
  if (semesterId) {
    where.push('u.semester_id = ?');
    args.push(semesterId);
  }
  const programme = c.req.query('programmeCode');
  if (programme && viewer.role === 'admin') {
    where.push('u.programme_code = ?');
    args.push(programme.toUpperCase());
  }
  const lecturerId = c.req.query('lecturerId');
  if (lecturerId && viewer.role === 'admin') {
    where.push('u.lecturer_id = ?');
    args.push(lecturerId);
  }

  const { results } = await c.env.DB.prepare(
    `${UNIT_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY COALESCE(s.start_date, '9999') DESC, u.programme_code, u.code LIMIT 1000`
  )
    .bind(...args)
    .all<UnitRow>();
  return c.json({ units: results.map((r) => toUnit(r, viewer)) });
});

courses.get('/form-options', requireRole('admin'), async (c) => {
  const db = c.env.DB;
  const [programmes, lecturers] = await Promise.all([
    db.prepare('SELECT code, name, faculty FROM programmes ORDER BY faculty, code').all<{ code: string; name: string; faculty: string }>(),
    db
      .prepare(`SELECT id, display_name, email FROM users WHERE role = 'lecturer' AND status != 'disabled' ORDER BY display_name`)
      .all<{ id: string; display_name: string; email: string | null }>(),
  ]);
  const options: CourseUnitFormOptions = {
    semesters: await listSemesters(db),
    programmes: programmes.results,
    lecturers: lecturers.results.map((l) => ({ id: l.id, displayName: l.display_name, email: l.email })),
  };
  return c.json(options);
});

// ------------------------------------------------------------------ administrators: units

const unitSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9 \-]{1,23}$/, 'Use a code like BAIT1101 (letters, numbers, spaces or hyphens).'),
    title: z.string().trim().min(2, 'Enter the unit title.').max(140),
    programmeCode: z.string().trim().toUpperCase().min(2).max(16),
    semesterId: z.string().min(1, 'Choose a semester.').max(64),
    credits: z.number().min(0.5, 'Credits must be between 0.5 and 15.').max(15, 'Credits must be between 0.5 and 15.'),
    scheduleDay: z.enum(WEEK_DAYS),
    startTime: z.string().refine(isClockTime, 'Use a start time like 09:00.'),
    endTime: z.string().refine(isClockTime, 'Use an end time like 12:00.'),
    room: z.string().trim().max(64).default(''),
    zoomUrl: zoomLink,
    lecturerId: z.string().max(64).optional(),
  })
  .refine((v) => v.endTime > v.startTime, { path: ['endTime'], message: 'The lecture must end after it starts.' });

type UnitInput = z.infer<typeof unitSchema>;

async function checkUnit(db: D1Database, input: UnitInput): Promise<string> {
  const [programme, semester] = await Promise.all([
    db.prepare('SELECT 1 FROM programmes WHERE code = ?').bind(input.programmeCode).first(),
    db.prepare('SELECT 1 FROM semesters WHERE id = ?').bind(input.semesterId).first(),
  ]);
  if (!programme) throw new ApiError(400, 'programmeCode: Unknown programme.', 'invalid_input');
  if (!semester) throw new ApiError(400, 'semesterId: Unknown semester.', 'invalid_input');
  return activeLecturer(db, input.lecturerId);
}

function duplicateUnit(err: unknown): boolean {
  return /UNIQUE constraint failed: course_units/i.test(err instanceof Error ? err.message : String(err));
}

courses.post('/', requireRole('admin'), async (c) => {
  const viewer = signedInUser(c);
  const input = await readJson(c, unitSchema);
  const lecturerId = await checkUnit(c.env.DB, input);
  const id = crypto.randomUUID();
  const now = nowIso();
  try {
    await c.env.DB.prepare(
      `INSERT INTO course_units (id, code, title, programme_code, semester_id, credits, schedule_day, start_time,
         end_time, room, zoom_url, lecturer_id, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(id, input.code, input.title, input.programmeCode, input.semesterId, input.credits, input.scheduleDay,
        input.startTime, input.endTime, input.room, input.zoomUrl, lecturerId, viewer.id, now, now)
      .run();
  } catch (err) {
    if (duplicateUnit(err)) throw new ApiError(409, `${input.programmeCode} already has ${input.code} in that semester.`, 'duplicate');
    throw err;
  }
  await audit(c.env.DB, viewer.id, 'unit.create', { type: 'course_unit', id }, { code: input.code, programme: input.programmeCode });
  return c.json({ unit: toUnit((await loadUnit(c.env.DB, id, viewer))!, viewer) }, 201);
});

courses.patch('/:id', requireRole('admin'), async (c) => {
  const viewer = signedInUser(c);
  const existing = await mustLoadUnit(c.env.DB, c.req.param('id'), viewer);
  const input = await readJson(c, unitSchema);
  const lecturerId = await checkUnit(c.env.DB, input);

  const moving = input.programmeCode !== existing.programme_code || input.semesterId !== existing.semester_id;
  if (moving && existing.enrolled_count > 0) {
    throw new ApiError(
      409,
      `${existing.enrolled_count} student(s) are registered for this unit, so its programme and semester cannot change.`,
      'has_students'
    );
  }
  try {
    await c.env.DB.prepare(
      `UPDATE course_units SET code = ?, title = ?, programme_code = ?, semester_id = ?, credits = ?, schedule_day = ?,
         start_time = ?, end_time = ?, room = ?, zoom_url = ?, lecturer_id = ?, updated_at = ? WHERE id = ?`
    )
      .bind(input.code, input.title, input.programmeCode, input.semesterId, input.credits, input.scheduleDay,
        input.startTime, input.endTime, input.room, input.zoomUrl, lecturerId, nowIso(), existing.id)
      .run();
  } catch (err) {
    if (duplicateUnit(err)) throw new ApiError(409, `${input.programmeCode} already has ${input.code} in that semester.`, 'duplicate');
    throw err;
  }
  await audit(c.env.DB, viewer.id, 'unit.update', { type: 'course_unit', id: existing.id }, { code: input.code });
  return c.json({ unit: toUnit((await loadUnit(c.env.DB, existing.id, viewer))!, viewer) });
});

/** Assign the unit to a lecturer (a lecturer may teach any number of units). */
courses.put('/:id/lecturer', requireRole('admin'), async (c) => {
  const viewer = signedInUser(c);
  const existing = await mustLoadUnit(c.env.DB, c.req.param('id'), viewer);
  const { lecturerId } = await readJson(c, z.object({ lecturerId: z.string().min(1).max(64) }));
  await activeLecturer(c.env.DB, lecturerId);
  await c.env.DB.prepare('UPDATE course_units SET lecturer_id = ?, updated_at = ? WHERE id = ?').bind(lecturerId, nowIso(), existing.id).run();
  await audit(c.env.DB, viewer.id, 'unit.assign_lecturer', { type: 'course_unit', id: existing.id }, { from: existing.lecturer_id, to: lecturerId });
  return c.json({ unit: toUnit((await loadUnit(c.env.DB, existing.id, viewer))!, viewer) });
});

/** The one change a lecturer can make: the Zoom link of a unit they teach. Empty removes it. */
courses.put('/:id/zoom-link', requireRole('lecturer', 'admin'), async (c) => {
  const viewer = signedInUser(c);
  const existing = await mustLoadUnit(c.env.DB, c.req.param('id'), viewer);
  if (viewer.role !== 'admin' && existing.lecturer_id !== viewer.id) {
    throw new ApiError(403, 'You can only set the Zoom link for units you teach.', 'forbidden');
  }
  const { zoomUrl } = await readJson(c, z.object({ zoomUrl: zoomLink }));
  await c.env.DB.prepare('UPDATE course_units SET zoom_url = ?, updated_at = ? WHERE id = ?').bind(zoomUrl, nowIso(), existing.id).run();
  await audit(c.env.DB, viewer.id, 'unit.zoom_link', { type: 'course_unit', id: existing.id });
  return c.json({ unit: toUnit((await loadUnit(c.env.DB, existing.id, viewer))!, viewer) });
});

courses.delete('/:id', requireRole('admin'), async (c) => {
  const viewer = signedInUser(c);
  const existing = await mustLoadUnit(c.env.DB, c.req.param('id'), viewer);
  if (existing.enrolled_count > 0) {
    throw new ApiError(
      409,
      `${existing.enrolled_count} student(s) are registered for ${existing.code}. Remove their registrations first.`,
      'has_students'
    );
  }
  await c.env.DB.prepare('DELETE FROM course_units WHERE id = ?').bind(existing.id).run();
  await audit(c.env.DB, viewer.id, 'unit.delete', { type: 'course_unit', id: existing.id }, { code: existing.code });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ class lists

courses.get('/:id/students', requireRole('lecturer', 'admin'), async (c) => {
  const viewer = signedInUser(c);
  const row = await loadUnit(c.env.DB, c.req.param('id'), viewer);
  if (!row) throw new ApiError(404, 'No such course unit.', 'not_found');
  if (viewer.role === 'lecturer' && row.lecturer_id !== viewer.id) {
    throw new ApiError(403, 'Only the unit’s lecturer can see its class list.', 'forbidden');
  }
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.display_name, u.reg_number, u.email, e.enrolled_at FROM enrollments e
     JOIN users u ON u.id = e.student_id
     WHERE e.course_unit_id = ? AND e.status = 'enrolled' ORDER BY u.display_name`
  )
    .bind(row.id)
    .all<{ id: string; display_name: string; reg_number: string | null; email: string | null; enrolled_at: string }>();
  const students: EnrolledStudent[] = results.map((s) => ({
    id: s.id,
    displayName: s.display_name,
    regNumber: s.reg_number,
    email: s.email,
    enrolledAt: s.enrolled_at,
  }));
  return c.json({ students });
});

/** Administrators can register any student for a unit, including outside their programme (e.g. a retake). */
courses.post('/:id/students', requireRole('admin'), async (c) => {
  const viewer = signedInUser(c);
  const { regNumber } = await readJson(c, z.object({ regNumber: z.string().trim().min(2).max(48) }));
  const unit = await loadUnit(c.env.DB, c.req.param('id'), viewer);
  if (!unit) throw new ApiError(404, 'No such course unit.', 'not_found');
  const student = await c.env.DB.prepare(`SELECT id, status FROM users WHERE reg_number = ? AND role = 'student'`)
    .bind(normaliseRegNumber(regNumber))
    .first<{ id: string; status: string }>();
  if (!student) throw new ApiError(404, 'No student has that registration number.', 'not_found');
  if (student.status === 'disabled') throw new ApiError(400, 'That student’s account is disabled.', 'disabled');
  await enrollStatement(c.env.DB, student.id, unit.id, viewer.id).run();
  await audit(c.env.DB, viewer.id, 'enrollment.admin_add', { type: 'course_unit', id: unit.id }, { studentId: student.id });
  return c.json({ ok: true }, 201);
});

courses.delete('/:id/students/:studentId', requireRole('admin'), async (c) => {
  const viewer = signedInUser(c);
  const result = await c.env.DB.prepare(
    `UPDATE enrollments SET status = 'dropped', dropped_at = ?, changed_by = ?
     WHERE course_unit_id = ? AND student_id = ? AND status = 'enrolled'`
  )
    .bind(nowIso(), viewer.id, c.req.param('id'), c.req.param('studentId'))
    .run();
  if (!result.meta.changes) throw new ApiError(404, 'That student is not registered for this unit.', 'not_found');
  await audit(c.env.DB, viewer.id, 'enrollment.admin_drop', { type: 'course_unit', id: c.req.param('id') }, {
    studentId: c.req.param('studentId'),
  });
  return c.json({ ok: true });
});

/** Registers a student (or re-registers after a drop), keeping the original date if already registered. */
function enrollStatement(db: D1Database, studentId: string, unitId: string, actorId: string): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO enrollments (student_id, course_unit_id, status, enrolled_at, changed_by) VALUES (?, ?, 'enrolled', ?, ?)
       ON CONFLICT (student_id, course_unit_id) DO UPDATE SET status = 'enrolled', dropped_at = NULL,
         enrolled_at = CASE WHEN enrollments.status = 'enrolled' THEN enrollments.enrolled_at ELSE excluded.enrolled_at END,
         changed_by = excluded.changed_by`
    )
    .bind(studentId, unitId, nowIso(), actorId);
}

// ------------------------------------------------------------------ students registering themselves

enrollments.use(requireRole('student'));

enrollments.post('/', async (c) => {
  const student = signedInUser(c);
  const { courseUnitIds } = await readJson(
    c,
    z.object({ courseUnitIds: z.array(z.string().min(1).max(64)).min(1, 'Choose at least one module.').max(20) })
  );
  const ids = [...new Set(courseUnitIds)];
  const placeholders = ids.map(() => '?').join(',');
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.code, u.programme_code, s.name AS semester_name, s.start_date, s.end_date
     FROM course_units u JOIN semesters s ON s.id = u.semester_id WHERE u.id IN (${placeholders})`
  )
    .bind(...ids)
    .all<{ id: string; code: string; programme_code: string; semester_name: string; start_date: string | null; end_date: string | null }>();

  if (results.length !== ids.length) throw new ApiError(404, 'One of those modules no longer exists. Refresh and try again.', 'not_found');
  for (const unit of results) {
    if (unit.programme_code !== student.programmeCode) {
      throw new ApiError(403, `${unit.code} is not part of your programme.`, 'wrong_programme');
    }
    const status = semesterStatus(unit.start_date, unit.end_date);
    if (!semesterAcceptsChanges(status)) {
      throw new ApiError(
        400,
        status === 'closed'
          ? `${unit.semester_name} has ended, so registration is closed.`
          : `${unit.semester_name} has not opened for registration yet.`,
        'semester_closed'
      );
    }
  }
  await c.env.DB.batch(ids.map((id) => enrollStatement(c.env.DB, student.id, id, student.id)));
  await audit(c.env.DB, student.id, 'enrollment.register', undefined, { courseUnitIds: ids });
  return c.json({ ok: true, registered: ids.length });
});

enrollments.delete('/:courseUnitId', async (c) => {
  const student = signedInUser(c);
  const unit = await c.env.DB.prepare(
    `SELECT u.code, s.name AS semester_name, s.start_date, s.end_date FROM enrollments e
     JOIN course_units u ON u.id = e.course_unit_id JOIN semesters s ON s.id = u.semester_id
     WHERE e.student_id = ? AND e.course_unit_id = ? AND e.status = 'enrolled'`
  )
    .bind(student.id, c.req.param('courseUnitId'))
    .first<{ code: string; semester_name: string; start_date: string | null; end_date: string | null }>();
  if (!unit) throw new ApiError(404, 'You are not registered for that module.', 'not_found');
  if (!semesterAcceptsChanges(semesterStatus(unit.start_date, unit.end_date))) {
    throw new ApiError(400, `${unit.semester_name} is closed, so its modules can no longer be dropped.`, 'semester_closed');
  }
  await c.env.DB.prepare(
    `UPDATE enrollments SET status = 'dropped', dropped_at = ?, changed_by = ? WHERE student_id = ? AND course_unit_id = ?`
  )
    .bind(nowIso(), student.id, student.id, c.req.param('courseUnitId'))
    .run();
  await audit(c.env.DB, student.id, 'enrollment.drop', { type: 'course_unit', id: c.req.param('courseUnitId') });
  return c.json({ ok: true });
});
