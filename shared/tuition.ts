// Tuition clearance, shared by the API (which enforces it) and the screens.
//
// Total paid is always the sum of VERIFIED payments (issue 5). Pending and
// rejected payments never count. Clearance uses the two university-wide
// thresholds set by administrators (issue 4).

export const PAYMENT_METHODS = ['mobile_money', 'bank_transfer', 'card', 'bursar_voucher'] as const;
/** Extra methods only an administrator can record. */
export const ADMIN_PAYMENT_METHODS = [...PAYMENT_METHODS, 'cash', 'opening_balance'] as const;
export type PaymentMethod = (typeof ADMIN_PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  mobile_money: 'Mobile Money',
  bank_transfer: 'Bank Transfer',
  card: 'Debit / Credit Card',
  bursar_voucher: 'Bursar / Scholarship Voucher',
  cash: 'Cash at the Bursar',
  opening_balance: 'Opening balance',
};

export type PaymentStatus = 'pending' | 'verified' | 'rejected';
export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: 'Pending verification',
  verified: 'Verified',
  rejected: 'Rejected',
};

export interface ClearanceThresholds {
  courseworkClearancePercent: number;
  examClearancePercent: number;
}

export interface Clearance {
  /** Null when no fee has been set for the student this semester. */
  fee: number | null;
  /** Verified payments only. Bursary cover is counted separately, below. */
  paid: number;
  /** Share of the fee covered by sponsors (0 to 100). */
  bursaryPercent: number;
  /** The fee covered by sponsors, in UGX (the fee times bursaryPercent). */
  bursary: number;
  pending: number;
  /** What the student still owes after payments and bursary cover. */
  balance: number | null;
  percent: number;
  manualClearance: boolean;
  coursework: boolean;
  exam: boolean;
}

/**
 * Clearance from the fee, the verified payments and any bursary share.
 *
 * A sponsor's share of the fee counts towards clearance as if it had been paid:
 * a student on a 50% bursary is at 50% before paying anything, and clears exams
 * (80%) after paying a further 30% of the fee themselves.
 */
export function computeClearance(
  fee: number | null,
  paid: number,
  pending: number,
  manualClearance: boolean,
  thresholds: ClearanceThresholds,
  bursaryPercent = 0
): Clearance {
  const hasFee = fee !== null && fee > 0;
  const share = Math.max(0, Math.min(100, Math.round(bursaryPercent)));
  const bursary = hasFee ? Math.round((fee * share) / 100) : 0;
  const covered = paid + bursary;
  // Rounded down, so 79.9% never shows as (or passes for) 80%.
  const percent = hasFee ? Math.min(100, Math.floor((covered / fee) * 100)) : 0;
  return {
    fee: hasFee ? fee : null,
    paid,
    bursaryPercent: share,
    bursary,
    pending,
    balance: hasFee ? Math.max(0, fee - covered) : null,
    percent,
    manualClearance,
    coursework: manualClearance || (hasFee && percent >= thresholds.courseworkClearancePercent),
    exam: manualClearance || (hasFee && percent >= thresholds.examClearancePercent),
  };
}

/** Payment references are compared case- and space-insensitively. */
export function normaliseReference(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function formatUgx(amount: number): string {
  return `UGX ${Math.round(amount).toLocaleString('en-UG')}`;
}

/** Where a student's fee for the semester came from. */
export type FeeSource = 'student' | 'programme' | 'default';
export const FEE_SOURCE_LABEL: Record<FeeSource, string> = {
  student: 'set for this student',
  programme: 'programme fee',
  default: 'university default',
};
