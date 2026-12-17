import { computeClearance, type Clearance, type FeeSource } from '../../shared/tuition';
import type { AdminTuitionRow, BursaryShare, PaymentRecord, PortalSettings } from '../../shared/types';
import { getSettings } from './settings';

interface AccountRow {
  fee: number | null;
  manual_clearance: number;
  note: string | null;
}

/**
 * The fee that applies to one student: a fee set for the student wins, then the
 * fee set for their programme this semester, then the university default.
 */
export function resolveFee(
  ownFee: number | null | undefined,
  programmeFee: number | null | undefined,
  defaultFee: number
): { fee: number; source: FeeSource } {
  if (ownFee !== null && ownFee !== undefined) return { fee: ownFee, source: 'student' };
  if (programmeFee !== null && programmeFee !== undefined) return { fee: programmeFee, source: 'programme' };
  return { fee: defaultFee, source: 'default' };
}

/**
 * A student's clearance for a semester, computed from verified payments only
 * plus any bursary share. This is the single place clearance is worked out for
 * one student; assessment access (stage 4) calls it on the server.
 */
export async function getClearance(
  db: D1Database,
  studentId: string,
  semesterId: string
): Promise<{
  clearance: Clearance;
  usesDefaultFee: boolean;
  feeSource: FeeSource;
  bursaries: BursaryShare[];
  note: string | null;
}> {
  const [settings, account, sums, programmeFee, bursaryRows] = await Promise.all([
    getSettings(db),
    db
      .prepare('SELECT fee, manual_clearance, note FROM tuition_accounts WHERE student_id = ? AND semester_id = ?')
      .bind(studentId, semesterId)
      .first<AccountRow>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN status = 'verified' THEN amount END), 0) AS paid,
                COALESCE(SUM(CASE WHEN status = 'pending' THEN amount END), 0) AS pending
         FROM payments WHERE student_id = ? AND semester_id = ?`
      )
      .bind(studentId, semesterId)
      .first<{ paid: number; pending: number }>(),
    db
      .prepare(
        `SELECT pf.fee FROM users u JOIN programme_fees pf ON pf.programme_code = u.programme_code AND pf.semester_id = ?
         WHERE u.id = ?`
      )
      .bind(semesterId, studentId)
      .first<{ fee: number }>(),
    db
      .prepare('SELECT sponsor_name, percent FROM bursaries WHERE student_id = ? AND semester_id = ? ORDER BY created_at')
      .bind(studentId, semesterId)
      .all<{ sponsor_name: string; percent: number }>(),
  ]);
  const { fee, source } = resolveFee(account?.fee, programmeFee?.fee, settings.defaultTuitionFee);
  const bursaries = bursaryRows.results.map((b) => ({ sponsorName: b.sponsor_name, percent: b.percent }));
  const bursaryPercent = bursaries.reduce((sum, b) => sum + b.percent, 0);
  return {
    clearance: computeClearance(fee, sums?.paid ?? 0, sums?.pending ?? 0, Boolean(account?.manual_clearance), settings, bursaryPercent),
    usesDefaultFee: source !== 'student',
    feeSource: source,
    bursaries,
    note: account?.note ?? null,
  };
}

/**
 * Every active student's fee, verified payments and bursary share for a
 * semester, with clearance worked out the same way as getClearance. Used by the
 * bursar's screens, so a student's row here always matches what they see.
 */
export async function loadTuitionRows(
  db: D1Database,
  semesterId: string,
  settings: PortalSettings,
  opts: { q?: string; limit?: number } = {}
): Promise<AdminTuitionRow[]> {
  const args: unknown[] = [semesterId, semesterId, semesterId, semesterId, semesterId];
  let filter = '';
  if (opts.q) {
    filter = 'AND (u.display_name LIKE ? OR u.reg_number LIKE ?)';
    const like = `%${opts.q.replace(/[%_]/g, '')}%`;
    args.push(like, like);
  }
  const { results } = await db
    .prepare(
      `SELECT u.id, u.display_name, u.reg_number, u.programme_code, a.fee, a.manual_clearance, a.note,
              pf.fee AS programme_fee,
              COALESCE((SELECT SUM(amount) FROM payments p WHERE p.student_id = u.id AND p.semester_id = ? AND p.status = 'verified'), 0) AS paid,
              COALESCE((SELECT SUM(amount) FROM payments p WHERE p.student_id = u.id AND p.semester_id = ? AND p.status = 'pending'), 0) AS pending,
              COALESCE((SELECT SUM(percent) FROM bursaries b WHERE b.student_id = u.id AND b.semester_id = ?), 0) AS bursary_percent
       FROM users u
       LEFT JOIN tuition_accounts a ON a.student_id = u.id AND a.semester_id = ?
       LEFT JOIN programme_fees pf ON pf.programme_code = u.programme_code AND pf.semester_id = ?
       WHERE u.role = 'student' AND u.status != 'disabled' ${filter}
       ORDER BY u.display_name LIMIT ${Math.min(opts.limit ?? 1000, 20000)}`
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
      programme_fee: number | null;
      paid: number;
      pending: number;
      bursary_percent: number;
    }>();
  return results.map((r) => {
    const { fee, source } = resolveFee(r.fee, r.programme_fee, settings.defaultTuitionFee);
    return {
      studentId: r.id,
      studentName: r.display_name,
      regNumber: r.reg_number,
      programmeCode: r.programme_code,
      ownFee: r.fee,
      usesDefaultFee: r.fee === null,
      feeSource: source,
      note: r.note,
      clearance: computeClearance(fee, r.paid, r.pending, Boolean(r.manual_clearance), settings, r.bursary_percent),
    };
  });
}

export interface PaymentRow {
  id: string;
  student_id: string;
  student_name: string;
  reg_number: string | null;
  semester_id: string;
  semester_name: string;
  amount: number;
  method: PaymentRecord['method'];
  reference: string;
  paid_on: string;
  status: PaymentRecord['status'];
  rejection_reason: string | null;
  submitted_at: string;
  submitted_by: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
}

export const PAYMENT_SELECT = `
  SELECT p.*, st.display_name AS student_name, st.reg_number, s.name AS semester_name,
         rv.display_name AS reviewed_by_name
  FROM payments p
  JOIN users st ON st.id = p.student_id
  JOIN semesters s ON s.id = p.semester_id
  LEFT JOIN users rv ON rv.id = p.reviewed_by`;

export function toPayment(row: PaymentRow): PaymentRecord {
  return {
    id: row.id,
    studentId: row.student_id,
    studentName: row.student_name,
    regNumber: row.reg_number,
    semesterId: row.semester_id,
    semesterName: row.semester_name,
    amount: row.amount,
    method: row.method,
    reference: row.reference,
    paidOn: row.paid_on,
    status: row.status,
    rejectionReason: row.rejection_reason,
    submittedAt: row.submitted_at,
    recordedByAdmin: row.submitted_by !== row.student_id,
    reviewedByName: row.reviewed_by_name,
    reviewedAt: row.reviewed_at,
  };
}
