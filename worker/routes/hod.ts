// Head of department: add and drop modules for the students of the department's programmes.
//
// A head of department is a lecturer an administrator has appointed to a faculty (users.hod_faculty).
// Students can no longer drop modules themselves, so this is where a module change is made.
// The server checks every request: the student must be in one of the head's programmes,
// the module must belong to the student's programme, and the semester must not have ended.

import { Hono } from 'hono';
import { z } from 'zod';
import { FACULTIES } from '../../shared/programmes';
import { semesterAcceptsChanges, semesterStatus } from '../../shared/schedule';
import type { HodStudent, HodStudentModule, SessionUser } from '../../shared/types';
import type { AppEnv } from '../env';
import { ApiError, nowIso, readJson } from '../lib/http';
import { notify } from '../lib/notify';
import { requireRole, signedInUser } from '../lib/session';
import { audit } from '../lib/users';

export const hodRoutes = new Hono<AppEnv>();

hodRoutes.use('/hod/*', requireRole('lecturer'));
hodRoutes.use('/hod/*', async (c, next) => {
  if (!signedInUser(c).hodFaculty) throw new ApiError(403, 'Only a head of department can do that.', 'forbidden');
  await next();
});

function programmeCodesOf(viewer: SessionUser): string[] {
  return FACULTIES.find((f) => f.name === viewer.hodFaculty)?.programmes.map((p) => p.code) ?? [];
}

async function loadStudent(db: D1Database, viewer: SessionUser, studentId: string) {
  const codes = programmeCodesOf(viewer);
  const student = await db
    .prepare(`SELECT id, display_name, programme_code, status FROM users WHERE id = ? AND role = 'student'`)
    .bind(studentId)
    .first<{ id: string; display_name: string; programme_code: string | null; status: string }>();
  if (!student || !student.programme_code || !codes.includes(student.programme_code)) {
    throw new ApiError(404, 'That student is not in your department.', 'not_found');
  }
  return student;
}

hodRoutes.get('/hod/overview', (c) => {
  const viewer = signedInUser(c);
  const faculty = FACULTIES.find((f) => f.name === viewer.hodFaculty);
  return c.json({ faculty: faculty?.name ?? viewer.hodFaculty, programmes: faculty?.programmes ?? [] });
});

hodRoutes.get('/hod/students', async (c) => {
  const viewer = signedInUser(c);
  const codes = programmeCodesOf(viewer);
  if (codes.length === 0) return c.json({ students: [] });
  const q = (c.req.query('q') ?? '').trim().slice(0, 60);
  const like = `%${q.replace(/[%_]/g, '')}%`;
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.display_name, u.reg_number, u.programme_code, u.year_of_study, u.intake,
            (SELECT COUNT(*) FROM enrollments e WHERE e.student_id = u.id AND e.status = 'enrolled') AS registered
     FROM users u
     WHERE u.role = 'student' AND u.status != 'disabled' AND u.programme_code IN (${codes.map(() => '?').join(',')})
       AND (? = '' OR u.display_name LIKE ? OR u.reg_number LIKE ?)
     ORDER BY u.display_name LIMIT 200`
  )
    .bind(...codes, q, like, like)
    .all<{ id: string; display_name: string; reg_number: string | null; programme_code: string | null; year_of_study: string | null; intake: string | null; registered: number }>();
  const students: HodStudent[] = results.map((r) => ({
    id: r.id,
    displayName: r.display_name,
    regNumber: r.reg_number,
    programmeCode: r.programme_code,
    yearOfStudy: r.year_of_study,
    intake: r.intake,
    registeredCount: r.registered,
  }));
  return c.json({ students });
});

hodRoutes.get('/hod/students/:id/modules', async (c) => {
  const viewer = signedInUser(c);
  const student = await loadStudent(c.env.DB, viewer, c.req.param('id'));
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.code, u.title, u.credits, u.schedule_day, u.start_time, u.end_time,
            s.name AS semester_name, s.start_date, s.end_date, l.display_name AS lecturer_name,
            (SELECT e.status FROM enrollments e WHERE e.course_unit_id = u.id AND e.student_id = ?) AS my_status
     FROM course_units u
     JOIN semesters s ON s.id = u.semester_id
     JOIN users l ON l.id = u.lecturer_id
     WHERE u.programme_code = ?
     ORDER BY s.start_date DESC, u.code`
  )
    .bind(student.id, student.programme_code)
    .all<{
      id: string; code: string; title: string; credits: number; schedule_day: string; start_time: string; end_time: string;
      semester_name: string; start_date: string | null; end_date: string | null; lecturer_name: string; my_status: string | null;
    }>();
  const modules: HodStudentModule[] = results.map((r) => ({
    id: r.id,
    code: r.code,
    title: r.title,
    credits: r.credits,
    semesterName: r.semester_name,
    scheduleDay: r.schedule_day,
    startTime: r.start_time,
    endTime: r.end_time,
    lecturerName: r.lecturer_name,
    enrolled: r.my_status === 'enrolled',
    canChange: semesterAcceptsChanges(semesterStatus(r.start_date, r.end_date)),
  }));
  return c.json({ modules });
});

async function unitFor(db: D1Database, studentProgramme: string | null, unitId: string) {
  const unit = await db
    .prepare(
      `SELECT u.id, u.code, u.title, u.programme_code, s.name AS semester_name, s.start_date, s.end_date
       FROM course_units u JOIN semesters s ON s.id = u.semester_id WHERE u.id = ?`
    )
    .bind(unitId)
    .first<{ id: string; code: string; title: string; programme_code: string; semester_name: string; start_date: string | null; end_date: string | null }>();
  if (!unit) throw new ApiError(404, 'No such module.', 'not_found');
  if (unit.programme_code !== studentProgramme) throw new ApiError(403, `${unit.code} is not part of this student’s programme.`, 'wrong_programme');
  if (!semesterAcceptsChanges(semesterStatus(unit.start_date, unit.end_date))) {
    throw new ApiError(400, `${unit.semester_name} has ended, so its modules can no longer be changed.`, 'semester_closed');
  }
  return unit;
}

hodRoutes.post('/hod/students/:id/modules', async (c) => {
  const viewer = signedInUser(c);
  const student = await loadStudent(c.env.DB, viewer, c.req.param('id'));
  const { courseUnitId } = await readJson(c, z.object({ courseUnitId: z.string().min(1).max(64) }));
  const unit = await unitFor(c.env.DB, student.programme_code, courseUnitId);
  await c.env.DB.prepare(
    `INSERT INTO enrollments (student_id, course_unit_id, status, enrolled_at, changed_by) VALUES (?, ?, 'enrolled', ?, ?)
     ON CONFLICT (student_id, course_unit_id) DO UPDATE SET status = 'enrolled', dropped_at = NULL,
       enrolled_at = CASE WHEN enrollments.status = 'enrolled' THEN enrollments.enrolled_at ELSE excluded.enrolled_at END,
       changed_by = excluded.changed_by`
  )
    .bind(student.id, unit.id, nowIso(), viewer.id)
    .run();
  await audit(c.env.DB, viewer.id, 'enrollment.hod_add', { type: 'course_unit', id: unit.id }, { studentId: student.id });
  await notify(c, [{ userId: student.id, type: 'message', title: `${unit.code} added to your modules`, body: `Your head of department, ${viewer.displayName}, registered you for ${unit.title}.`, linkTab: 'modules' }]);
  return c.json({ ok: true }, 201);
});

hodRoutes.delete('/hod/students/:id/modules/:unitId', async (c) => {
  const viewer = signedInUser(c);
  const student = await loadStudent(c.env.DB, viewer, c.req.param('id'));
  const unit = await unitFor(c.env.DB, student.programme_code, c.req.param('unitId'));
  const result = await c.env.DB.prepare(
    `UPDATE enrollments SET status = 'dropped', dropped_at = ?, changed_by = ?
     WHERE student_id = ? AND course_unit_id = ? AND status = 'enrolled'`
  )
    .bind(nowIso(), viewer.id, student.id, unit.id)
    .run();
  if (!result.meta.changes) throw new ApiError(404, 'That student is not registered for this module.', 'not_found');
  await audit(c.env.DB, viewer.id, 'enrollment.hod_drop', { type: 'course_unit', id: unit.id }, { studentId: student.id });
  await notify(c, [{ userId: student.id, type: 'message', title: `${unit.code} removed from your modules`, body: `Your head of department, ${viewer.displayName}, dropped ${unit.title} for you.`, linkTab: 'modules' }]);
  return c.json({ ok: true });
});
