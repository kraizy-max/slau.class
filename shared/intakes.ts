// Student intakes: the month and year a cohort started. Stored as "YYYY-MM", e.g. 2026-08.

export const INTAKE_MONTHS: Array<{ value: string; label: string }> = [
  { value: '01', label: 'January' },
  { value: '05', label: 'May' },
  { value: '08', label: 'August' },
  { value: '09', label: 'September' },
];

export const INTAKE_PATTERN = /^\d{4}-(01|05|08|09)$/;

/** "2026-08" becomes "August 2026". */
export function formatIntake(intake: string | null | undefined): string {
  if (!intake) return 'No intake set';
  const [year, month] = intake.split('-');
  const label = INTAKE_MONTHS.find((m) => m.value === month)?.label;
  return label ? `${label} ${year}` : intake;
}

/** Intake options to choose from: a few years either side of the given year, newest first. */
export function intakeOptions(currentYear: number): Array<{ value: string; label: string }> {
  const options: Array<{ value: string; label: string }> = [];
  for (let year = currentYear + 1; year >= currentYear - 6; year--) {
    for (const m of [...INTAKE_MONTHS].reverse()) options.push({ value: `${year}-${m.value}`, label: `${m.label} ${year}` });
  }
  return options;
}
