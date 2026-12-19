// Administrator-only API: people, roles, set-password links, lecturer
// programme assignments and university settings. Every route here is behind
// requireRole('admin'), checked on the server for each request.

import { Hono } from 'hono';
import { z } from 'zod';
import { INTAKE_PATTERN } from '../../shared/intakes';
import { FACULTIES, normaliseRegNumber, programmeCodeFromReg } from '../../shared/programmes';
import type { AdminUserRow } from '../../shared/types';
import type { AppEnv } from '../env';
import { hashPassword } from '../lib/crypto';
import { ApiError, nowIso, readJson } from '../lib/http';
import { requireRole, signedInUser } from '../lib/session';
import { FIELD_TO_KEY, getSettings } from '../lib/settings';
import { audit, effectiveRole, getUserById, storedRole, toSessionUser, type UserRow } from '../lib/users';

export const admin = new Hono<AppEnv>();

admin.use(requireRole('admin'));

const ROLE = z.enum(['student', 'lecturer', 'admin', 'bursar']);
const NAME = z.string().trim().min(2, 'Enter a full name.').max(120);
const EMAIL = z.string().trim().toLowerCase().email('Enter a valid email address.').max(160);
const YEAR = z.string().trim().max(32);
const FACULTY = z.string().refine((v) => FACULTIES.some((f) => f.name === v), 'Choose one of the university’s faculties.');
const INTAKE = z.string().regex(INTAKE_PATTERN, 'Choose an intake such as August 2026.');

function isUniqueViolation(err: unknown): string | null {
  const msg = err instanceof Error ? err.message : String(err);
  if (!/UNIQUE constraint failed/i.test(msg)) return null;
  if (msg.includes('users.email')) return 'Another account already uses that email.';
  if (msg.includes('users.reg_number')) return 'Another account already uses that registration number.';
  return 'That record already exists.';
}

async function activeAdminCount(db: D1Database): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND admin_scope IS NULL AND status != 'disabled'`)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** Codes of the units each lecturer teaches in the active semester. */
async function unitsFor(db: D1Database, ids: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (!ids.length) return map;
  const placeholders = ids.map(() => '?').join(',');
  const { results } = await db
    .prepare(
      `SELECT cu.lecturer_id, cu.code FROM course_units cu JOIN semesters s ON s.id = cu.semester_id
       WHERE s.is_active = 1 AND cu.lecturer_id IN (${placeholders}) ORDER BY cu.code`
    )
    .bind(...ids)
    .all<{ lecturer_id: string; code: string }>();
  for (const r of results) map.set(r.lecturer_id, [...(map.get(r.lecturer_id) ?? []), r.code]);
  return map;
}

async function toAdminRow(db: D1Database, row: UserRow): Promise<AdminUserRow> {
  const units = effectiveRole(row) === 'lecturer' ? ((await unitsFor(db, [row.id])).get(row.id) ?? []) : [];
  return { ...toSessionUser(row), createdAt: row.created_at, units };
}

admin.get('/users', async (c) => {
  const role = c.req.query('role');
  const q = (c.req.query('q') ?? '').trim();
  const where: string[] = [];
  const args: unknown[] = [];
  if (role === 'admin') {
    where.push(`role = 'admin' AND admin_scope IS NULL`);
  } else if (role === 'bursar') {
    where.push(`role = 'admin' AND admin_scope = 'bursar'`);
  } else if (role && ROLE.safeParse(role).success) {
    where.push('role = ?');
    args.push(role);
  }
  if (q) {
    where.push('(display_name LIKE ? OR email LIKE ? OR reg_number LIKE ?)');
    const like = `%${q.replace(/[%_]/g, '')}%`;
    args.push(like, like, like);
  }
  const sql = `SELECT * FROM users ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
               ORDER BY role, admin_scope, display_name LIMIT 500`;
  const { results } = await c.env.DB.prepare(sql).bind(...args).all<UserRow>();
  const units = await unitsFor(
    c.env.DB,
    results.filter((r) => effectiveRole(r) === 'lecturer').map((r) => r.id)
  );
  const users: AdminUserRow[] = results.map((r) => ({
    ...toSessionUser(r),
    createdAt: r.created_at,
    units: units.get(r.id) ?? [],
  }));
  return c.json({ users });
});

const createUserSchema = z
  .object({
    role: ROLE,
    displayName: NAME,
    email: EMAIL.optional().or(z.literal('').transform(() => undefined)),
    regNumber: z.string().trim().max(48).optional(),
    yearOfStudy: YEAR.optional(),
    intake: INTAKE.nullable().optional(),
    hodFaculty: FACULTY.nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.role === 'student') {
      if (!v.regNumber) {
        ctx.addIssue({ code: 'custom', path: ['regNumber'], message: 'Students need a registration number.' });
      } else if (!programmeCodeFromReg(v.regNumber)) {
        ctx.addIssue({
          code: 'custom',
          path: ['regNumber'],
          message: 'Registration number must start with a programme code and "/", e.g. BAIT/2025/001.',
        });
      }
    } else if (!v.email) {
      ctx.addIssue({ code: 'custom', path: ['email'], message: 'Staff accounts need an email address.' });
    }
  });

admin.post('/users', async (c) => {
  const body = await readJson(c, createUserSchema);
  const actor = signedInUser(c);
  const id = crypto.randomUUID();
  const now = nowIso();
  const regNumber = body.role === 'student' && body.regNumber ? normaliseRegNumber(body.regNumber) : null;
  const programmeCode = regNumber ? programmeCodeFromReg(regNumber) : null;

  // New accounts start on the default password and must replace it at first sign-in.
  const passwordHash = await hashPassword(c.env.DEFAULT_PASSWORD);
  const stored = storedRole(body.role);

  try {
    await c.env.DB.prepare(
      `INSERT INTO users (id, email, reg_number, display_name, role, admin_scope, status, programme_code, year_of_study, intake, hod_faculty,
         password_hash, must_change_password, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, 1, ?, ?)`
    )
      .bind(
        id,
        body.email ?? null,
        regNumber,
        body.displayName,
        stored.role,
        stored.adminScope,
        programmeCode,
        body.role === 'student' ? (body.yearOfStudy || null) : null,
        body.role === 'student' ? (body.intake ?? null) : null,
        body.role === 'lecturer' ? (body.hodFaculty ?? null) : null,
        passwordHash,
        now,
        now
      )
      .run();
  } catch (err) {
    const msg = isUniqueViolation(err);
    if (msg) throw new ApiError(409, msg, 'duplicate');
    throw err;
  }

  await audit(c.env.DB, actor.id, 'user.create', { type: 'user', id }, { role: body.role });
  const row = await getUserById(c.env.DB, id);
  return c.json({ user: await toAdminRow(c.env.DB, row!), temporaryPassword: c.env.DEFAULT_PASSWORD }, 201);
});

const updateUserSchema = z
  .object({
    displayName: NAME.optional(),
    email: EMAIL.nullable().optional().or(z.literal('').transform(() => null)),
    regNumber: z.string().trim().max(48).optional(),
    role: ROLE.optional(),
    status: z.enum(['active', 'disabled']).optional(),
    yearOfStudy: YEAR.nullable().optional(),
    intake: INTAKE.nullable().optional(),
    hodFaculty: FACULTY.nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change.');

admin.patch('/users/:id', async (c) => {
  const body = await readJson(c, updateUserSchema);
  const actor = signedInUser(c);
  const db = c.env.DB;
  const target = await getUserById(db, c.req.param('id'));
  if (!target) throw new ApiError(404, 'No such account.', 'not_found');

  const targetRole = effectiveRole(target);
  const nextRole = body.role ?? targetRole;
  const nextStatus = body.status ?? target.status;

  if (target.id === actor.id && (nextRole !== 'admin' || nextStatus === 'disabled')) {
    throw new ApiError(400, 'You cannot remove your own administrator access or disable your own account.', 'self_lockout');
  }
  if (targetRole === 'admin' && target.status !== 'disabled' && (nextRole !== 'admin' || nextStatus === 'disabled')) {
    if ((await activeAdminCount(db)) <= 1) {
      throw new ApiError(400, 'There must always be at least one active administrator.', 'last_admin');
    }
  }

  if (targetRole === 'lecturer' && nextRole !== 'lecturer') {
    const teaching = await db.prepare('SELECT COUNT(*) AS n FROM course_units WHERE lecturer_id = ?').bind(target.id).first<{ n: number }>();
    if (teaching?.n) {
      throw new ApiError(409, `${target.display_name} teaches ${teaching.n} course unit(s). Assign them to another lecturer first.`, 'teaches_units');
    }
  }

  let regNumber = target.reg_number;
  let programmeCode = target.programme_code;
  if (body.regNumber !== undefined) {
    regNumber = body.regNumber ? normaliseRegNumber(body.regNumber) : null;
    programmeCode = regNumber ? programmeCodeFromReg(regNumber) : null;
    if (regNumber && !programmeCode) {
      throw new ApiError(400, 'Registration number must start with a programme code and "/", e.g. BAIT/2025/001.', 'invalid_input');
    }
  }
  if (nextRole === 'student' && !regNumber) {
    throw new ApiError(400, 'Students need a registration number.', 'invalid_input');
  }
  if (nextRole !== 'student') {
    regNumber = null;
    programmeCode = null;
  }
  const email = body.email === undefined ? target.email : body.email;
  if (nextRole !== 'student' && !email) {
    throw new ApiError(400, 'Staff accounts need an email address.', 'invalid_input');
  }
  // An invited account stays invited until its owner sets a password or uses Google.
  const status = body.status === 'active' && target.status === 'invited' ? 'invited' : nextStatus;

  const statements = [
    db
      .prepare(
        `UPDATE users SET display_name = ?, email = ?, reg_number = ?, programme_code = ?, role = ?, admin_scope = ?,
           status = ?, year_of_study = ?, intake = ?, hod_faculty = ?, updated_at = ? WHERE id = ?`
      )
      .bind(
        body.displayName ?? target.display_name,
        email,
        regNumber,
        programmeCode,
        storedRole(nextRole).role,
        storedRole(nextRole).adminScope,
        status,
        nextRole === 'student' ? (body.yearOfStudy === undefined ? target.year_of_study : body.yearOfStudy) : null,
        nextRole === 'student' ? (body.intake === undefined ? target.intake : body.intake) : null,
        nextRole === 'lecturer' ? (body.hodFaculty === undefined ? target.hod_faculty : body.hodFaculty) : null,
        nowIso(),
        target.id
      ),
  ];
  if (status === 'disabled' || nextRole !== targetRole) {
    // Sign the person out everywhere so the change takes effect immediately.
    statements.push(db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id));
  }

  try {
    await db.batch(statements);
  } catch (err) {
    const msg = isUniqueViolation(err);
    if (msg) throw new ApiError(409, msg, 'duplicate');
    throw err;
  }
  await audit(db, actor.id, 'user.update', { type: 'user', id: target.id }, body);
  const row = await getUserById(db, target.id);
  return c.json({ user: await toAdminRow(db, row!) });
});

/**
 * Puts the account back on the default password (for someone who forgot theirs).
 * Signs them out everywhere and clears any sign-in lockout; they must choose a
 * new password at their next sign-in.
 */
admin.post('/users/:id/reset-password', async (c) => {
  const actor = signedInUser(c);
  const db = c.env.DB;
  const target = await getUserById(db, c.req.param('id'));
  if (!target) throw new ApiError(404, 'No such account.', 'not_found');
  if (target.status === 'disabled') throw new ApiError(400, 'Enable the account first.', 'disabled');
  if (target.id === actor.id) {
    throw new ApiError(400, 'Change your own password from the menu instead.', 'self_reset');
  }
  const lockoutKeys = [target.email, target.reg_number].filter(Boolean).map((k) => `login:${k!.toLowerCase()}`);
  await db.batch([
    db
      .prepare(
        `UPDATE users SET password_hash = ?, must_change_password = 1,
           status = CASE WHEN status = 'invited' THEN 'active' ELSE status END, updated_at = ? WHERE id = ?`
      )
      .bind(await hashPassword(c.env.DEFAULT_PASSWORD), nowIso(), target.id),
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id),
    db.prepare('DELETE FROM account_tokens WHERE user_id = ? AND used_at IS NULL').bind(target.id),
    ...lockoutKeys.map((key) => db.prepare('DELETE FROM login_attempts WHERE identifier = ?').bind(key)),
  ]);
  await audit(db, actor.id, 'user.reset_password', { type: 'user', id: target.id });
  return c.json({ temporaryPassword: c.env.DEFAULT_PASSWORD });
});

admin.get('/settings', async (c) => c.json({ settings: await getSettings(c.env.DB) }));

const PERCENT = z.number().int('Use a whole number.').min(0).max(100);
const settingsSchema = z
  .object({
    brandName: z.string().trim().min(2).max(80),
    courseworkClearancePercent: PERCENT,
    examClearancePercent: PERCENT,
    zoomMinAttendancePercent: PERCENT,
    defaultTuitionFee: z.number().int('Use a whole number of shillings.').min(0).max(100_000_000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change.');

admin.put('/settings', async (c) => {
  const body = await readJson(c, settingsSchema);
  const actor = signedInUser(c);
  const now = nowIso();
  const entries = Object.entries(body) as Array<[string, string | number]>;
  await c.env.DB.batch(
    entries.map(([field, value]) =>
      c.env.DB.prepare(
        `INSERT INTO settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
      ).bind(FIELD_TO_KEY[field], String(value), actor.id, now)
    )
  );
  await audit(c.env.DB, actor.id, 'settings.update', undefined, body);
  return c.json({ settings: await getSettings(c.env.DB) });
});
