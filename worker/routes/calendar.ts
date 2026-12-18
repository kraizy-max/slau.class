// The academic calendar: stored events plus, for each person, their classes,
// assessment due dates and semester start/end, worked out from existing data.

import { Hono } from 'hono';
import { z } from 'zod';
import { findProgramme } from '../../shared/programmes';
import { WEEK_DAYS } from '../../shared/schedule';
import type { CalendarItem, EventCategory, SessionUser } from '../../shared/types';
import type { AppEnv } from '../env';
import { ApiError, nowIso, readJson } from '../lib/http';
import { notify } from '../lib/notify';
import { requireRole, signedInUser } from '../lib/session';
import { audit } from '../lib/users';

export const calendarRoutes = new Hono<AppEnv>();

const DATE = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-20.')
  .refine((v) => new Date(`${v}T00:00:00Z`).toISOString().startsWith(v), 'That date does not exist.');

const CATEGORIES = ['academic', 'registration', 'examination', 'holiday', 'seminar', 'campus_life', 'deadline'] as const;

/** Units whose classes and deadlines this person sees. */
function myUnitsSql(viewer: SessionUser): { sql: string; args: unknown[] } {
  if (viewer.role === 'student') {
    return { sql: `SELECT course_unit_id FROM enrollments WHERE student_id = ? AND status = 'enrolled'`, args: [viewer.id] };
  }
  if (viewer.role === 'lecturer') return { sql: 'SELECT id FROM course_units WHERE lecturer_id = ?', args: [viewer.id] };
  return { sql: 'SELECT id FROM course_units WHERE 0', args: [] }; // admins: events and semesters only
}

/** Programmes whose events this person sees: a student's own, and those of the units a lecturer teaches. */
function myProgrammesSql(viewer: SessionUser): { sql: string; args: unknown[] } {
  if (viewer.role === 'student') return { sql: 'SELECT programme_code FROM users WHERE id = ? AND programme_code IS NOT NULL', args: [viewer.id] };
  if (viewer.role === 'lecturer') return { sql: 'SELECT programme_code FROM course_units WHERE lecturer_id = ?', args: [viewer.id] };
  return { sql: 'SELECT code FROM programmes WHERE 0', args: [] };
}

calendarRoutes.get('/calendar', requireRole(), async (c) => {
  const viewer = signedInUser(c);
  const from = DATE.safeParse(c.req.query('from'));
  const to = DATE.safeParse(c.req.query('to'));
  if (!from.success || !to.success || to.data < from.data) throw new ApiError(400, 'Give from and to dates.', 'invalid_input');
  const spanDays = (Date.parse(to.data) - Date.parse(from.data)) / 86400_000;
  if (spanDays > 100) throw new ApiError(400, 'Ask for at most 100 days at a time.', 'invalid_input');

  const db = c.env.DB;
  const mine = myUnitsSql(viewer);
  const mineProgrammes = myProgrammesSql(viewer);
  const [events, units, assessments, semesters] = await Promise.all([
    db
      .prepare(
        `SELECT e.*, cu.code AS unit_code, cu.lecturer_id FROM events e LEFT JOIN course_units cu ON cu.id = e.course_unit_id
         WHERE e.start_date <= ? AND COALESCE(e.end_date, e.start_date) >= ?
           AND (${
             viewer.role === 'admin'
               ? '1'
               : `(e.course_unit_id IS NULL AND e.programme_code IS NULL)
                  OR e.course_unit_id IN (${mine.sql})
                  OR e.programme_code IN (${mineProgrammes.sql})`
           })
         ORDER BY e.start_date`
      )
      .bind(to.data, from.data, ...(viewer.role === 'admin' ? [] : [...mine.args, ...mineProgrammes.args]))
      .all<{ id: string; title: string; category: EventCategory; start_date: string; end_date: string | null; location: string; description: string | null; unit_code: string | null; lecturer_id: string | null; created_by: string | null; course_unit_id: string | null; programme_code: string | null }>(),
    db
      .prepare(
        `SELECT cu.id, cu.code, cu.title, cu.schedule_day, cu.start_time, cu.end_time, cu.room, s.start_date, s.end_date
         FROM course_units cu JOIN semesters s ON s.id = cu.semester_id WHERE cu.id IN (${mine.sql})`
      )
      .bind(...mine.args)
      .all<{ id: string; code: string; title: string; schedule_day: string; start_time: string; end_time: string; room: string; start_date: string | null; end_date: string | null }>(),
    db
      .prepare(
        `SELECT a.id, a.title, a.type, a.due_date, cu.code FROM assessments a JOIN course_units cu ON cu.id = a.course_unit_id
         WHERE a.course_unit_id IN (${mine.sql}) AND a.due_date BETWEEN ? AND ? ${viewer.role === 'student' ? 'AND a.published = 1' : ''}`
      )
      .bind(...mine.args, from.data, to.data)
      .all<{ id: string; title: string; type: string; due_date: string; code: string }>(),
    db
      .prepare('SELECT id, name, start_date, end_date FROM semesters WHERE start_date IS NOT NULL AND (start_date BETWEEN ? AND ? OR end_date BETWEEN ? AND ?)')
      .bind(from.data, to.data, from.data, to.data)
      .all<{ id: string; name: string; start_date: string; end_date: string }>(),
  ]);

  const items: CalendarItem[] = events.results.map((e) => ({
    id: e.id,
    kind: 'event',
    title: e.title,
    category: e.category,
    startDate: e.start_date,
    endDate: e.end_date,
    time: null,
    location: e.location || null,
    description: e.description,
    unitCode: e.unit_code,
    programmeCode: e.programme_code,
    canEdit: viewer.role === 'admin' || (e.course_unit_id !== null && e.lecturer_id === viewer.id),
  }));

  // Weekly classes inside the range (and inside their semester, when it has dates).
  for (let t = Date.parse(`${from.data}T00:00:00Z`); t <= Date.parse(`${to.data}T00:00:00Z`); t += 86400_000) {
    const d = new Date(t);
    const iso = d.toISOString().slice(0, 10);
    const day = WEEK_DAYS[(d.getUTCDay() + 6) % 7];
    for (const u of units.results) {
      if (u.schedule_day !== day) continue;
      if (u.start_date && (iso < u.start_date || iso > (u.end_date ?? iso))) continue;
      items.push({
        id: `class-${u.id}-${iso}`,
        kind: 'class',
        title: `${u.code} · ${u.title}`,
        category: null,
        startDate: iso,
        endDate: null,
        time: `${u.start_time}–${u.end_time}`,
        location: u.room || 'Online',
        description: null,
        unitCode: u.code,
        programmeCode: null,
        canEdit: false,
      });
    }
  }
  for (const a of assessments.results) {
    items.push({
      id: `assessment-${a.id}`,
      kind: 'assessment',
      title: `${a.code}: ${a.title} due`,
      category: a.type === 'exam' ? 'examination' : 'deadline',
      startDate: a.due_date,
      endDate: null,
      time: null,
      location: null,
      description: null,
      unitCode: a.code,
      programmeCode: null,
      canEdit: false,
    });
  }
  for (const s of semesters.results) {
    for (const [date, label] of [
      [s.start_date, 'begins'],
      [s.end_date, 'ends'],
    ] as const) {
      if (date >= from.data && date <= to.data) {
        items.push({ id: `semester-${s.id}-${label}`, kind: 'semester', title: `${s.name} ${label}`, category: 'academic', startDate: date, endDate: null, time: null, location: null, description: null, unitCode: null, programmeCode: null, canEdit: false });
      }
    }
  }
  items.sort((a, b) => a.startDate.localeCompare(b.startDate) || (a.time ?? '').localeCompare(b.time ?? ''));
  return c.json({ items });
});

const eventSchema = z
  .object({
    title: z.string().trim().min(2, 'Enter a title.').max(140),
    category: z.enum(CATEGORIES),
    startDate: DATE,
    endDate: DATE.nullable().optional(),
    location: z.string().trim().max(120).default(''),
    description: z.string().trim().max(2000).optional(),
    courseUnitId: z.string().max(64).nullable().optional(),
    programmeCode: z.string().max(16).nullable().optional(),
  })
  .refine((v) => !v.endDate || v.endDate >= v.startDate, { path: ['endDate'], message: 'The end date must be on or after the start date.' })
  .refine((v) => !(v.courseUnitId && v.programmeCode), { path: ['programmeCode'], message: 'Choose a programme or a unit, not both.' });

async function checkEventScope(db: D1Database, viewer: SessionUser, courseUnitId: string | null | undefined, programmeCode?: string | null) {
  if (programmeCode) {
    if (viewer.role !== 'admin') throw new ApiError(403, 'Only administrators can add events for a whole programme.', 'forbidden');
    if (!findProgramme(programmeCode)) throw new ApiError(400, 'Unknown programme.', 'invalid_input');
  }
  if (viewer.role === 'admin') {
    if (courseUnitId && !(await db.prepare('SELECT 1 FROM course_units WHERE id = ?').bind(courseUnitId).first())) {
      throw new ApiError(400, 'Unknown course unit.', 'invalid_input');
    }
    return;
  }
  // Lecturers only post events for their own units; campus-wide events are for administrators.
  if (!courseUnitId) throw new ApiError(403, 'Choose one of your units. Campus-wide events are added by administrators.', 'forbidden');
  const own = await db.prepare('SELECT 1 FROM course_units WHERE id = ? AND lecturer_id = ?').bind(courseUnitId, viewer.id).first();
  if (!own) throw new ApiError(403, 'You can only add events to units you teach.', 'forbidden');
}

calendarRoutes.post('/events', requireRole('lecturer', 'admin'), async (c) => {
  const viewer = signedInUser(c);
  const body = await readJson(c, eventSchema);
  await checkEventScope(c.env.DB, viewer, body.courseUnitId, body.programmeCode);
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO events (id, title, category, start_date, end_date, location, description, course_unit_id, programme_code, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(id, body.title, body.category, body.startDate, body.endDate ?? null, body.location, body.description || null, body.courseUnitId ?? null, body.programmeCode ?? null, viewer.id, nowIso())
    .run();
  await audit(c.env.DB, viewer.id, 'event.create', { type: 'event', id }, { title: body.title });
  if (body.courseUnitId) {
    const { results } = await c.env.DB.prepare(`SELECT student_id FROM enrollments WHERE course_unit_id = ? AND status = 'enrolled'`)
      .bind(body.courseUnitId)
      .all<{ student_id: string }>();
    await notify(
      c,
      results.map((s) => ({ userId: s.student_id, type: 'event', title: `New event: ${body.title}`, body: `${body.startDate}${body.location ? ` · ${body.location}` : ''}`, linkTab: 'calendar' }))
    );
  }
  if (body.programmeCode) {
    const { results } = await c.env.DB.prepare(`SELECT id FROM users WHERE role = 'student' AND status != 'disabled' AND programme_code = ?`)
      .bind(body.programmeCode)
      .all<{ id: string }>();
    await notify(
      c,
      results.map((s) => ({ userId: s.id, type: 'event', title: `New event: ${body.title}`, body: `${body.startDate}${body.location ? ` · ${body.location}` : ''}`, linkTab: 'calendar' }))
    );
  }
  return c.json({ id }, 201);
});

async function editableEvent(db: D1Database, viewer: SessionUser, id: string) {
  const row = await db
    .prepare('SELECT e.id, e.course_unit_id, cu.lecturer_id FROM events e LEFT JOIN course_units cu ON cu.id = e.course_unit_id WHERE e.id = ?')
    .bind(id)
    .first<{ id: string; course_unit_id: string | null; lecturer_id: string | null }>();
  if (!row) throw new ApiError(404, 'No such event.', 'not_found');
  if (viewer.role !== 'admin' && !(row.course_unit_id && row.lecturer_id === viewer.id)) {
    throw new ApiError(403, 'You cannot change this event.', 'forbidden');
  }
  return row;
}

calendarRoutes.patch('/events/:id', requireRole('lecturer', 'admin'), async (c) => {
  const viewer = signedInUser(c);
  const row = await editableEvent(c.env.DB, viewer, c.req.param('id'));
  const body = await readJson(c, eventSchema);
  await checkEventScope(c.env.DB, viewer, body.courseUnitId, body.programmeCode);
  await c.env.DB.prepare(
    'UPDATE events SET title = ?, category = ?, start_date = ?, end_date = ?, location = ?, description = ?, course_unit_id = ?, programme_code = ? WHERE id = ?'
  )
    .bind(body.title, body.category, body.startDate, body.endDate ?? null, body.location, body.description || null, body.courseUnitId ?? null, body.programmeCode ?? null, row.id)
    .run();
  return c.json({ ok: true });
});

calendarRoutes.delete('/events/:id', requireRole('lecturer', 'admin'), async (c) => {
  const viewer = signedInUser(c);
  const row = await editableEvent(c.env.DB, viewer, c.req.param('id'));
  await c.env.DB.prepare('DELETE FROM events WHERE id = ?').bind(row.id).run();
  await audit(c.env.DB, viewer.id, 'event.delete', { type: 'event', id: row.id });
  return c.json({ ok: true });
});
