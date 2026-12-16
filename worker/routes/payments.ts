// Tuition payments (issues 1 and 5).
//
// Students submit payments; each starts "pending" and counts for nothing until an
// administrator verifies it. Only administrators can verify, reject, record a
// payment directly, set fees or grant manual clearance: every admin route below
// is behind requireRole('admin') on the server.

import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { normaliseRegNumber } from '../../shared/programmes';
import { ADMIN_PAYMENT_METHODS, computeClearance, normaliseReference, PAYMENT_METHODS } from '../../shared/tuition';
import type { AdminTuitionRow, StudentTuition } from '../../shared/types';
import type { AppEnv } from '../env';
import { ApiError, nowIso, readJson } from '../lib/http';
import { requireRole, signedInUser } from '../lib/session';
import { notify } from '../lib/notify';
import { getSettings } from '../lib/settings';
import { getClearance, PAYMENT_SELECT, toPayment, type PaymentRow } from '../lib/tuition';
import { audit } from '../lib/users';

export const payments = new Hono<AppEnv>();
export const adminPayments = new Hono<AppEnv>();

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-15.')
  .refine((v) => new Date(`${v}T00:00:00Z`).toISOString().startsWith(v), 'That date does not exist.');

const AMOUNT = z
  .number({ message: 'Enter the amount in shillings.' })
  .int('Enter a whole number of shillings.')
  .min(1000, 'The smallest payment is UGX 1,000.')
  .max(100_000_000, 'That amount is too large.');

const REFERENCE = z
  .string()
  .transform(normaliseReference)
  .pipe(
    z
      .string()
      .min(4, 'Enter the transaction or receipt reference.')
      .max(64)
      .regex(/^[A-Z0-9\-/_.]+$/, 'References may only contain letters, numbers and - / _ .')
  );

async function semesterOrActive(db: D1Database, requested: string | undefined): Promise<{ id: string; name: string }> {
  const row = requested
    ? await db.prepare('SELECT id, name FROM semesters WHERE id = ?').bind(requested).first<{ id: string; name: string }>()
    : await db.prepare('SELECT id, name FROM semesters WHERE is_active = 1').first<{ id: string; name: string }>();
  if (!row) throw new ApiError(404, requested ? 'No such semester.' : 'No active semester has been set.', 'no_semester');
  return row;
}

function duplicateReference(err: unknown): boolean {
  return /UNIQUE constraint failed: payments\.student_id, payments\.reference/i.test(
    err instanceof Error ? err.message : String(err)
  );
}

function todayIsoKampala(): string {
  return new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
}

// ------------------------------------------------------------------ students

payments.use(requireRole('student'));

payments.get('/me', async (c) => {
  const student = signedInUser(c);
  const semester = await semesterOrActive(c.env.DB, c.req.query('semesterId'));
  const [{ clearance, usesDefaultFee, note }, { results }] = await Promise.all([
    getClearance(c.env.DB, student.id, semester.id),
    c.env.DB.prepare(`${PAYMENT_SELECT} WHERE p.student_id = ? AND p.semester_id = ? ORDER BY p.submitted_at DESC`)
      .bind(student.id, semester.id)
      .all<PaymentRow>(),
  ]);
  const body: StudentTuition = {
    semesterId: semester.id,
    semesterName: semester.name,
    clearance,
    usesDefaultFee,
    note,
    payments: results.map(toPayment),
  };
  return c.json(body);
});

payments.post('/', async (c) => {
  const student = signedInUser(c);
  const body = await readJson(
    c,
    z.object({
      amount: AMOUNT,
      method: z.enum(PAYMENT_METHODS, { message: 'Choose how you paid.' }),
      reference: REFERENCE,
      paidOn: isoDate.refine((d) => d <= todayIsoKampala(), 'The payment date cannot be in the future.'),
    })
  );
  const semester = await semesterOrActive(c.env.DB, undefined);
  const id = crypto.randomUUID();
  try {
    // Always "pending": a student's own report never changes their clearance (issue 1).
    await c.env.DB.prepare(
      `INSERT INTO payments (id, student_id, semester_id, amount, method, reference, paid_on, status, submitted_by, submitted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    )
      .bind(id, student.id, semester.id, body.amount, body.method, body.reference, body.paidOn, student.id, nowIso())
      .run();
  } catch (err) {
    if (duplicateReference(err)) {
      throw new ApiError(409, `You have already submitted a payment with reference ${body.reference}.`, 'duplicate_reference');
    }
    throw err;
  }
  await audit(c.env.DB, student.id, 'payment.submit', { type: 'payment', id }, { amount: body.amount, reference: body.reference });
  return c.json({ ok: true, id }, 201);
});

// ------------------------------------------------------------------ administrators

adminPayments.use(requireRole('admin'));

async function notifyPaymentDecision(c: Context<AppEnv>, paymentId: string) {
  const p = await c.env.DB.prepare('SELECT student_id, amount, reference, status, rejection_reason FROM payments WHERE id = ?')
    .bind(paymentId)
    .first<{ student_id: string; amount: number; reference: string; status: string; rejection_reason: string | null }>();
  if (!p) return;
  const amount = `UGX ${p.amount.toLocaleString('en-UG')}`;
  await notify(c, [
    p.status === 'verified'
      ? { userId: p.student_id, type: 'payment', title: 'Payment verified', body: `${amount} (ref ${p.reference}) now counts towards your clearance.`, linkTab: 'payments' }
      : { userId: p.student_id, type: 'payment', title: 'Payment rejected', body: `${amount} (ref ${p.reference}): ${p.rejection_reason ?? ''}`, linkTab: 'payments' },
  ]);
}

adminPayments.get('/payments', async (c) => {
  const status = c.req.query('status');
  const where: string[] = [];
  const args: unknown[] = [];
  if (status === 'pending' || status === 'verified' || status === 'rejected') {
    where.push('p.status = ?');
    args.push(status);
  }
  const semesterId = c.req.query('semesterId');
  if (semesterId) {
    where.push('p.semester_id = ?');
    args.push(semesterId);
  }
  const q = (c.req.query('q') ?? '').trim();
  if (q) {
    where.push('(st.display_name LIKE ? OR st.reg_number LIKE ? OR p.reference LIKE ?)');
    const like = `%${q.replace(/[%_]/g, '')}%`;
    args.push(like, like, like.toUpperCase());
  }
  // Oldest pending first, so the queue is worked in order; otherwise newest first.
  const order = status === 'pending' ? 'p.submitted_at ASC' : 'p.submitted_at DESC';
  const { results } = await c.env.DB.prepare(
    `${PAYMENT_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${order} LIMIT 500`
  )
    .bind(...args)
    .all<PaymentRow>();
  return c.json({ payments: results.map(toPayment) });
});

adminPayments.post('/payments/:id/approve', async (c) => {
  const admin = signedInUser(c);
  const id = c.req.param('id');
  const result = await c.env.DB.prepare(
    `UPDATE payments SET status = 'verified', reviewed_by = ?, reviewed_at = ? WHERE id = ? AND status = 'pending'`
  )
    .bind(admin.id, nowIso(), id)
    .run();
  if (!result.meta.changes) throw new ApiError(409, 'This payment is no longer pending. Refresh the list.', 'not_pending');
  await audit(c.env.DB, admin.id, 'payment.approve', { type: 'payment', id });
  await notifyPaymentDecision(c, id);
  return c.json({ ok: true });
});

adminPayments.post('/payments/:id/reject', async (c) => {
  const admin = signedInUser(c);
  const { reason } = await readJson(
    c,
    z.object({ reason: z.string().trim().min(5, 'Give the student a reason (at least 5 characters).').max(300) })
  );
  const id = c.req.param('id');
  const result = await c.env.DB.prepare(
    `UPDATE payments SET status = 'rejected', rejection_reason = ?, reviewed_by = ?, reviewed_at = ?
     WHERE id = ? AND status = 'pending'`
  )
    .bind(reason, admin.id, nowIso(), id)
    .run();
  if (!result.meta.changes) throw new ApiError(409, 'This payment is no longer pending. Refresh the list.', 'not_pending');
  await audit(c.env.DB, admin.id, 'payment.reject', { type: 'payment', id }, { reason });
  await notifyPaymentDecision(c, id);
  return c.json({ ok: true });
});

/** A payment the bursar has already seen (cash, bank slip, opening balance): verified immediately. */
adminPayments.post('/payments', async (c) => {
  const admin = signedInUser(c);
  const body = await readJson(
    c,
    z.object({
      regNumber: z.string().trim().min(2).max(48),
      semesterId: z.string().max(64).optional(),
      amount: z.number().int('Enter a whole number of shillings.').min(1).max(100_000_000),
      method: z.enum(ADMIN_PAYMENT_METHODS),
      reference: REFERENCE,
      paidOn: isoDate,
    })
  );
  const student = await c.env.DB.prepare(`SELECT id FROM users WHERE reg_number = ? AND role = 'student'`)
    .bind(normaliseRegNumber(body.regNumber))
    .first<{ id: string }>();
  if (!student) throw new ApiError(404, 'No student has that registration number.', 'not_found');
  const semester = await semesterOrActive(c.env.DB, body.semesterId);
  const id = crypto.randomUUID();
  const now = nowIso();
  try {
    await c.env.DB.prepare(
      `INSERT INTO payments (id, student_id, semester_id, amount, method, reference, paid_on, status,
         submitted_by, submitted_at, reviewed_by, reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'verified', ?, ?, ?, ?)`
    )
      .bind(id, student.id, semester.id, body.amount, body.method, body.reference, body.paidOn, admin.id, now, admin.id, now)
      .run();
  } catch (err) {
    if (duplicateReference(err)) throw new ApiError(409, `This student already has a payment with reference ${body.reference}.`, 'duplicate_reference');
    throw err;
  }
  await audit(c.env.DB, admin.id, 'payment.record', { type: 'payment', id }, { studentId: student.id, amount: body.amount });
  return c.json({ ok: true, id }, 201);
});

/** Every student's fee, verified total and clearance for a semester. */
adminPayments.get('/tuition', async (c) => {
  const semester = await semesterOrActive(c.env.DB, c.req.query('semesterId'));
  const settings = await getSettings(c.env.DB);
  const q = (c.req.query('q') ?? '').trim();
  const args: unknown[] = [semester.id, semester.id];
  let filter = '';
  if (q) {
    filter = 'AND (u.display_name LIKE ? OR u.reg_number LIKE ?)';
    const like = `%${q.replace(/[%_]/g, '')}%`;
    args.push(like, like);
  }
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.display_name, u.reg_number, u.programme_code, a.fee, a.manual_clearance, a.note,
            COALESCE(SUM(CASE WHEN p.status = 'verified' THEN p.amount END), 0) AS paid,
            COALESCE(SUM(CASE WHEN p.status = 'pending' THEN p.amount END), 0) AS pending
     FROM users u
     LEFT JOIN tuition_accounts a ON a.student_id = u.id AND a.semester_id = ?
     LEFT JOIN payments p ON p.student_id = u.id AND p.semester_id = ?
     WHERE u.role = 'student' AND u.status != 'disabled' ${filter}
     GROUP BY u.id ORDER BY u.display_name LIMIT 1000`
  )
    .bind(...args)
    .all<{
      id: string;
      display_name: string;
      reg_number: string | null;
      programme_code: string | null;
      fee: number | null;
      manual_clearance: number | null;
      note: string | null;
      paid: number;
      pending: number;
    }>();
  const rows: AdminTuitionRow[] = results.map((r) => ({
    studentId: r.id,
    studentName: r.display_name,
    regNumber: r.reg_number,
    programmeCode: r.programme_code,
    ownFee: r.fee,
    usesDefaultFee: r.fee === null,
    note: r.note,
    clearance: computeClearance(r.fee ?? settings.defaultTuitionFee, r.paid, r.pending, Boolean(r.manual_clearance), settings),
  }));
  return c.json({ semesterId: semester.id, semesterName: semester.name, rows });
});

/** Set a student's own fee (null = use the default) and manual clearance for a semester. */
adminPayments.put('/tuition/:studentId', async (c) => {
  const admin = signedInUser(c);
  const body = await readJson(
    c,
    z.object({
      semesterId: z.string().max(64).optional(),
      fee: z.number().int().min(0).max(100_000_000).nullable(),
      manualClearance: z.boolean(),
      note: z.string().trim().max(300).optional(),
    })
  );
  const studentId = c.req.param('studentId');
  const student = await c.env.DB.prepare(`SELECT 1 FROM users WHERE id = ? AND role = 'student'`).bind(studentId).first();
  if (!student) throw new ApiError(404, 'No such student.', 'not_found');
  if (body.manualClearance && !body.note) {
    throw new ApiError(400, 'note: Record why manual clearance is being granted.', 'invalid_input');
  }
  const semester = await semesterOrActive(c.env.DB, body.semesterId);
  await c.env.DB.prepare(
    `INSERT INTO tuition_accounts (student_id, semester_id, fee, manual_clearance, note, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (student_id, semester_id) DO UPDATE SET fee = excluded.fee, manual_clearance = excluded.manual_clearance,
       note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
  )
    .bind(studentId, semester.id, body.fee, body.manualClearance ? 1 : 0, body.note || null, admin.id, nowIso())
    .run();
  await audit(c.env.DB, admin.id, 'tuition.update', { type: 'user', id: studentId }, { semesterId: semester.id, ...body });
  return c.json(await getClearance(c.env.DB, studentId, semester.id));
});
