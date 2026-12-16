// Semesters: everyone signed in can list them; only administrators can change them.

import { Hono } from 'hono';
import { z } from 'zod';
import { semesterStatus } from '../../shared/schedule';
import type { Semester } from '../../shared/types';
import type { AppEnv } from '../env';
import { ApiError, nowIso, readJson } from '../lib/http';
import { requireRole, signedInUser } from '../lib/session';
import { audit } from '../lib/users';

export const semesters = new Hono<AppEnv>();

interface SemesterRow {
  id: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
  is_active: number;
  unit_count: number;
}

export function toSemester(row: SemesterRow): Semester {
  return {
    id: row.id,
    name: row.name,
    startDate: row.start_date,
    endDate: row.end_date,
    isActive: Boolean(row.is_active),
    status: semesterStatus(row.start_date, row.end_date),
    unitCount: row.unit_count ?? 0,
  };
}

export async function listSemesters(db: D1Database): Promise<Semester[]> {
  const { results } = await db
    .prepare(
      `SELECT s.*, (SELECT COUNT(*) FROM course_units u WHERE u.semester_id = s.id) AS unit_count
       FROM semesters s ORDER BY COALESCE(s.start_date, '9999') DESC, s.name`
    )
    .all<SemesterRow>();
  return results.map(toSemester);
}

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-08-17.')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v), 'That date does not exist.');

const semesterSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter a semester name.').max(64),
    startDate: isoDate.nullable(),
    endDate: isoDate.nullable(),
  })
  .refine((v) => (v.startDate === null) === (v.endDate === null), 'Give both a start and an end date, or neither.')
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, 'The end date must be on or after the start date.');

function duplicateName(err: unknown): boolean {
  return /UNIQUE constraint failed: semesters\.name/i.test(err instanceof Error ? err.message : String(err));
}

semesters.get('/', requireRole(), async (c) => c.json({ semesters: await listSemesters(c.env.DB) }));

semesters.post('/', requireRole('admin'), async (c) => {
  const body = await readJson(c, semesterSchema);
  const actor = signedInUser(c);
  const id = crypto.randomUUID();
  try {
    await c.env.DB.prepare('INSERT INTO semesters (id, name, start_date, end_date) VALUES (?, ?, ?, ?)')
      .bind(id, body.name, body.startDate, body.endDate)
      .run();
  } catch (err) {
    if (duplicateName(err)) throw new ApiError(409, 'A semester with that name already exists.', 'duplicate');
    throw err;
  }
  await audit(c.env.DB, actor.id, 'semester.create', { type: 'semester', id }, body);
  return c.json({ semesters: await listSemesters(c.env.DB) }, 201);
});

semesters.patch('/:id', requireRole('admin'), async (c) => {
  const body = await readJson(c, semesterSchema);
  const actor = signedInUser(c);
  const id = c.req.param('id');
  try {
    const result = await c.env.DB.prepare(
      'UPDATE semesters SET name = ?, start_date = ?, end_date = ?, updated_at = ? WHERE id = ?'
    )
      .bind(body.name, body.startDate, body.endDate, nowIso(), id)
      .run();
    if (!result.meta.changes) throw new ApiError(404, 'No such semester.', 'not_found');
  } catch (err) {
    if (duplicateName(err)) throw new ApiError(409, 'A semester with that name already exists.', 'duplicate');
    throw err;
  }
  await audit(c.env.DB, actor.id, 'semester.update', { type: 'semester', id }, body);
  return c.json({ semesters: await listSemesters(c.env.DB) });
});

/** Makes this the active semester: its name becomes the semester label across the portal. */
semesters.post('/:id/activate', requireRole('admin'), async (c) => {
  const actor = signedInUser(c);
  const id = c.req.param('id');
  const exists = await c.env.DB.prepare('SELECT 1 FROM semesters WHERE id = ?').bind(id).first();
  if (!exists) throw new ApiError(404, 'No such semester.', 'not_found');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE semesters SET is_active = 0 WHERE is_active = 1'),
    c.env.DB.prepare('UPDATE semesters SET is_active = 1, updated_at = ? WHERE id = ?').bind(nowIso(), id),
  ]);
  await audit(c.env.DB, actor.id, 'semester.activate', { type: 'semester', id });
  return c.json({ semesters: await listSemesters(c.env.DB) });
});

semesters.delete('/:id', requireRole('admin'), async (c) => {
  const actor = signedInUser(c);
  const id = c.req.param('id');
  const row = await c.env.DB.prepare(
    `SELECT is_active, (SELECT COUNT(*) FROM course_units WHERE semester_id = semesters.id) AS units
     FROM semesters WHERE id = ?`
  )
    .bind(id)
    .first<{ is_active: number; units: number }>();
  if (!row) throw new ApiError(404, 'No such semester.', 'not_found');
  if (row.is_active) throw new ApiError(400, 'Make another semester active before deleting this one.', 'active');
  if (row.units > 0) {
    throw new ApiError(409, 'This semester has course units. Remove them first; nothing is deleted automatically.', 'in_use');
  }
  await c.env.DB.prepare('DELETE FROM semesters WHERE id = ?').bind(id).run();
  await audit(c.env.DB, actor.id, 'semester.delete', { type: 'semester', id });
  return c.json({ semesters: await listSemesters(c.env.DB) });
});
