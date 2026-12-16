import { computeClearance, type Clearance } from '../../shared/tuition';
import type { PaymentRecord } from '../../shared/types';
import { getSettings } from './settings';

interface AccountRow {
  fee: number | null;
  manual_clearance: number;
  note: string | null;
}

/**
 * A student's clearance for a semester, computed from verified payments only.
 * This is the single place clearance is worked out; assessment access (stage 4)
 * calls it on the server.
 */
export async function getClearance(
  db: D1Database,
  studentId: string,
  semesterId: string
): Promise<{ clearance: Clearance; usesDefaultFee: boolean; note: string | null }> {
  const [settings, account, sums] = await Promise.all([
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
  ]);
  const usesDefaultFee = account?.fee === null || account?.fee === undefined;
  const fee = usesDefaultFee ? settings.defaultTuitionFee : account!.fee;
  return {
    clearance: computeClearance(fee, sums?.paid ?? 0, sums?.pending ?? 0, Boolean(account?.manual_clearance), settings),
    usesDefaultFee,
    note: account?.note ?? null,
  };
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
