// Tuition payments (issues 1 and 5).
//
// Students submit payments; each starts "pending" and counts for nothing until an
// administrator verifies it. Only administrators can verify, reject, record a
// payment directly, set fees or grant manual clearance. Those finance routes
// (mounted at /api/finance) are open to administrators and to the bursar, and to
// nobody else: they sit behind requireRole('admin', 'bursar') on the server.

import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { normaliseRegNumber } from '../../shared/programmes';
import { ADMIN_PAYMENT_METHODS, normaliseReference, PAYMENT_METHODS } from '../../shared/tuition';
import type { BursaryRecord, FinanceSummary, FinanceSummaryRow, ProgrammeFeeRow, StudentTuition } from '../../shared/types';
import type { AppEnv } from '../env';
import { ApiError, nowIso, readJson } from '../lib/http';
import { requireRole, signedInUser } from '../lib/session';
import { notify } from '../lib/notify';
import { getSettings } from '../lib/settings';
import { getClearance, loadTuitionRows, PAYMENT_SELECT, resolveFee, toPayment, type PaymentRow } from '../lib/tuition';
import { audit } from '../lib/users';

export const payments = new Hono<AppEnv>();
/** Fees, payments, programme fees and bursaries: administrators and the bursar. */
export const finance = new Hono<AppEnv>();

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
  const [{ clearance, usesDefaultFee, feeSource, bursaries, note }, { results }] = await Promise.all([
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
    feeSource,
    bursaries,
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

// ------------------------------------------------------------------ administrators and the bursar

finance.use(requireRole('admin', 'bursar'));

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

finance.get('/payments', async (c) => {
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

finance.post('/payments/:id/approve', async (c) => {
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

finance.post('/payments/:id/reject', async (c) => {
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
finance.post('/payments', async (c) => {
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

/** Every student's fee, verified total, bursary share and clearance for a semester. */
finance.get('/tuition', async (c) => {
  const semester = await semesterOrActive(c.env.DB, c.req.query('semesterId'));
  const settings = await getSettings(c.env.DB);
  const rows = await loadTuitionRows(c.env.DB, semester.id, settings, { q: (c.req.query('q') ?? '').trim() });
  return c.json({ semesterId: semester.id, semesterName: semester.name, rows });
});

/** Set a student's own fee (null = use the default) and manual clearance for a semester. */
finance.put('/tuition/:studentId', async (c) => {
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

// ------------------------------------------------------------------ overview

/** Totals for the bursar's overview: money expected and collected, clearance, and a line per programme. */
finance.get('/summary', async (c) => {
  const db = c.env.DB;
  const semester = await semesterOrActive(db, c.req.query('semesterId'));
  const settings = await getSettings(db);
  const [rows, pending, { results: programmes }] = await Promise.all([
    loadTuitionRows(db, semester.id, settings, { limit: 20000 }),
    db
      .prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS total FROM payments WHERE semester_id = ? AND status = 'pending'`
      )
      .bind(semester.id)
      .first<{ n: number; total: number }>(),
    db.prepare('SELECT code, name FROM programmes').all<{ code: string; name: string }>(),
  ]);
  const names = new Map(programmes.map((p) => [p.code, p.name]));
  const lines = new Map<string, FinanceSummaryRow>();
  const total = { expected: 0, collected: 0, bursary: 0, outstanding: 0, clearedCoursework: 0, clearedExam: 0, withBursary: 0, withoutFee: 0 };
  for (const r of rows) {
    const key = r.programmeCode ?? '—';
    const line = lines.get(key) ?? {
      key,
      label: r.programmeCode ? (names.get(r.programmeCode) ?? r.programmeCode) : 'No programme',
      students: 0,
      expected: 0,
      collected: 0,
      bursary: 0,
      outstanding: 0,
      clearedCoursework: 0,
      clearedExam: 0,
    };
    const cl = r.clearance;
    line.students += 1;
    line.expected += cl.fee ?? 0;
    line.collected += cl.paid;
    line.bursary += cl.bursary;
    line.outstanding += cl.balance ?? 0;
    if (cl.coursework) line.clearedCoursework += 1;
    if (cl.exam) line.clearedExam += 1;
    lines.set(key, line);

    total.expected += cl.fee ?? 0;
    total.collected += cl.paid;
    total.bursary += cl.bursary;
    total.outstanding += cl.balance ?? 0;
    if (cl.coursework) total.clearedCoursework += 1;
    if (cl.exam) total.clearedExam += 1;
    if (cl.bursaryPercent > 0) total.withBursary += 1;
    if (cl.fee === null) total.withoutFee += 1;
  }
  const body: FinanceSummary = {
    semesterId: semester.id,
    semesterName: semester.name,
    students: rows.length,
    ...total,
    pendingCount: pending?.n ?? 0,
    pendingAmount: pending?.total ?? 0,
    byProgramme: [...lines.values()].sort((a, b) => a.key.localeCompare(b.key)),
  };
  return c.json(body);
});

// ------------------------------------------------------------------ tuition per programme

/** Every programme with the fee set for it this semester (null = none) and how many students it has. */
finance.get('/programme-fees', async (c) => {
  const semester = await semesterOrActive(c.env.DB, c.req.query('semesterId'));
  const { results } = await c.env.DB.prepare(
    `SELECT p.code, p.name, p.faculty, pf.fee,
            (SELECT COUNT(*) FROM users u WHERE u.programme_code = p.code AND u.role = 'student' AND u.status != 'disabled') AS students
     FROM programmes p
     LEFT JOIN programme_fees pf ON pf.programme_code = p.code AND pf.semester_id = ?
     ORDER BY p.faculty, p.code`
  )
    .bind(semester.id)
    .all<{ code: string; name: string; faculty: string; fee: number | null; students: number }>();
  const rows: ProgrammeFeeRow[] = results.map((r) => ({
    programmeCode: r.code,
    programmeName: r.name,
    faculty: r.faculty,
    fee: r.fee,
    students: r.students,
  }));
  return c.json({ semesterId: semester.id, semesterName: semester.name, rows });
});

/** Set a programme's fee for a semester, or clear it with fee = null. A fee set for one student still wins. */
finance.put('/programme-fees/:code', async (c) => {
  const actor = signedInUser(c);
  const body = await readJson(
    c,
    z.object({
      semesterId: z.string().max(64).optional(),
      fee: z
        .number({ message: 'Enter the fee in shillings.' })
        .int('Enter a whole number of shillings.')
        .min(1000, 'The smallest fee is UGX 1,000.')
        .max(100_000_000, 'That fee is too large.')
        .nullable(),
    })
  );
  const code = c.req.param('code').toUpperCase();
  const programme = await c.env.DB.prepare('SELECT 1 FROM programmes WHERE code = ?').bind(code).first();
  if (!programme) throw new ApiError(404, 'No such programme.', 'not_found');
  const semester = await semesterOrActive(c.env.DB, body.semesterId);
  const before = await c.env.DB.prepare('SELECT fee FROM programme_fees WHERE programme_code = ? AND semester_id = ?')
    .bind(code, semester.id)
    .first<{ fee: number }>();
  if (body.fee === null) {
    await c.env.DB.prepare('DELETE FROM programme_fees WHERE programme_code = ? AND semester_id = ?').bind(code, semester.id).run();
  } else {
    await c.env.DB.prepare(
      `INSERT INTO programme_fees (programme_code, semester_id, fee, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (programme_code, semester_id) DO UPDATE SET fee = excluded.fee, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
    )
      .bind(code, semester.id, body.fee, actor.id, nowIso())
      .run();
  }
  await audit(c.env.DB, actor.id, 'programme_fee.set', { type: 'programme', id: code }, { semesterId: semester.id, from: before?.fee ?? null, to: body.fee });
  return c.json({ ok: true, programmeCode: code, fee: body.fee });
});

// ------------------------------------------------------------------ bursaries

const SPONSOR = z.string().trim().min(2, 'Enter the sponsor’s name.').max(100, 'That name is too long.');

finance.get('/bursaries', async (c) => {
  const semester = await semesterOrActive(c.env.DB, c.req.query('semesterId'));
  const settings = await getSettings(c.env.DB);
  const q = (c.req.query('q') ?? '').trim();
  const args: unknown[] = [semester.id];
  let filter = '';
  if (q) {
    filter = 'AND (st.display_name LIKE ? OR st.reg_number LIKE ? OR b.sponsor_name LIKE ?)';
    const like = `%${q.replace(/[%_]/g, '')}%`;
    args.push(like, like, like);
  }
  const { results } = await c.env.DB.prepare(
    `SELECT b.id, b.student_id, b.semester_id, b.percent, b.sponsor_name, b.note, b.created_at,
            st.display_name AS student_name, st.reg_number, st.programme_code, sem.name AS semester_name,
            cr.display_name AS created_by_name, a.fee AS own_fee, pf.fee AS programme_fee
     FROM bursaries b
     JOIN users st ON st.id = b.student_id
     JOIN semesters sem ON sem.id = b.semester_id
     LEFT JOIN users cr ON cr.id = b.created_by
     LEFT JOIN tuition_accounts a ON a.student_id = b.student_id AND a.semester_id = b.semester_id
     LEFT JOIN programme_fees pf ON pf.programme_code = st.programme_code AND pf.semester_id = b.semester_id
     WHERE b.semester_id = ? ${filter}
     ORDER BY st.display_name, b.created_at LIMIT 1000`
  )
    .bind(...args)
    .all<{
      id: string;
      student_id: string;
      semester_id: string;
      percent: number;
      sponsor_name: string;
      note: string | null;
      created_at: string;
      student_name: string;
      reg_number: string | null;
      programme_code: string | null;
      semester_name: string;
      created_by_name: string | null;
      own_fee: number | null;
      programme_fee: number | null;
    }>();
  const bursaries: BursaryRecord[] = results.map((r) => {
    const { fee } = resolveFee(r.own_fee, r.programme_fee, settings.defaultTuitionFee);
    return {
      id: r.id,
      studentId: r.student_id,
      studentName: r.student_name,
      regNumber: r.reg_number,
      programmeCode: r.programme_code,
      semesterId: r.semester_id,
      semesterName: r.semester_name,
      percent: r.percent,
      amount: fee > 0 ? Math.round((fee * r.percent) / 100) : null,
      sponsorName: r.sponsor_name,
      note: r.note,
      createdByName: r.created_by_name,
      createdAt: r.created_at,
    };
  });
  return c.json({ semesterId: semester.id, semesterName: semester.name, bursaries });
});

/** Record that a sponsor covers a percentage of a student's tuition. A student's bursaries add up to at most 100%. */
finance.post('/bursaries', async (c) => {
  const actor = signedInUser(c);
  const body = await readJson(
    c,
    z.object({
      regNumber: z.string().trim().min(2).max(48),
      semesterId: z.string().max(64).optional(),
      sponsorName: SPONSOR,
      percent: z
        .number({ message: 'Enter the percentage the sponsor covers.' })
        .int('Use a whole number, like 50.')
        .min(1, 'The percentage must be at least 1.')
        .max(100, 'The percentage cannot be more than 100.'),
      note: z.string().trim().max(300).optional(),
    })
  );
  const student = await c.env.DB.prepare(`SELECT id FROM users WHERE reg_number = ? AND role = 'student'`)
    .bind(normaliseRegNumber(body.regNumber))
    .first<{ id: string }>();
  if (!student) throw new ApiError(404, 'No student has that registration number.', 'not_found');
  const semester = await semesterOrActive(c.env.DB, body.semesterId);
  const id = crypto.randomUUID();
  // One statement checks and inserts, so two bursars saving at once cannot push a student past 100%.
  const result = await c.env.DB.prepare(
    `INSERT INTO bursaries (id, student_id, semester_id, percent, sponsor_name, note, created_by, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?
     WHERE (SELECT COALESCE(SUM(percent), 0) FROM bursaries WHERE student_id = ? AND semester_id = ?) + ? <= 100`
  )
    .bind(id, student.id, semester.id, body.percent, body.sponsorName, body.note || null, actor.id, nowIso(), student.id, semester.id, body.percent)
    .run();
  if (!result.meta.changes) {
    const row = await c.env.DB.prepare('SELECT COALESCE(SUM(percent), 0) AS used FROM bursaries WHERE student_id = ? AND semester_id = ?')
      .bind(student.id, semester.id)
      .first<{ used: number }>();
    const used = row?.used ?? 0;
    throw new ApiError(
      409,
      `This student’s bursaries already cover ${used}% of the fee, so the most you can add is ${100 - used}%.`,
      'bursary_over_100'
    );
  }
  await audit(c.env.DB, actor.id, 'bursary.add', { type: 'bursary', id }, { studentId: student.id, semesterId: semester.id, sponsor: body.sponsorName, percent: body.percent });
  await notify(c, [
    {
      userId: student.id,
      type: 'payment',
      title: 'Bursary recorded',
      body: `${body.sponsorName} now covers ${body.percent}% of your tuition for ${semester.name}.`,
      linkTab: 'payments',
    },
  ]);
  return c.json({ ok: true, id }, 201);
});

finance.delete('/bursaries/:id', async (c) => {
  const actor = signedInUser(c);
  const id = c.req.param('id');
  const row = await c.env.DB.prepare(
    `SELECT b.student_id, b.percent, b.sponsor_name, sem.name AS semester_name
     FROM bursaries b JOIN semesters sem ON sem.id = b.semester_id WHERE b.id = ?`
  )
    .bind(id)
    .first<{ student_id: string; percent: number; sponsor_name: string; semester_name: string }>();
  if (!row) throw new ApiError(404, 'That bursary no longer exists. Refresh the list.', 'not_found');
  await c.env.DB.prepare('DELETE FROM bursaries WHERE id = ?').bind(id).run();
  await audit(c.env.DB, actor.id, 'bursary.remove', { type: 'bursary', id }, { studentId: row.student_id, sponsor: row.sponsor_name, percent: row.percent });
  await notify(c, [
    {
      userId: row.student_id,
      type: 'payment',
      title: 'Bursary removed',
      body: `The ${row.percent}% bursary from ${row.sponsor_name} for ${row.semester_name} was removed. Check your balance.`,
      linkTab: 'payments',
    },
  ]);
  return c.json({ ok: true });
});
