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
  paid: number;
  pending: number;
  balance: number | null;
  percent: number;
  manualClearance: boolean;
  coursework: boolean;
  exam: boolean;
}

export function computeClearance(
  fee: number | null,
  paid: number,
  pending: number,
  manualClearance: boolean,
  thresholds: ClearanceThresholds
): Clearance {
  const hasFee = fee !== null && fee > 0;
  // Rounded down, so 79.9% never shows as (or passes for) 80%.
  const percent = hasFee ? Math.min(100, Math.floor((paid / fee) * 100)) : 0;
  return {
    fee: hasFee ? fee : null,
    paid,
    pending,
    balance: hasFee ? Math.max(0, fee - paid) : null,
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
