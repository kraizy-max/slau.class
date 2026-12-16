import type { PortalSettings } from '../../shared/types';

// Defaults used if a row is ever missing. Migration 0001 inserts the real values.
// The active semester comes from the semesters table (migration 0004).
const DEFAULTS: PortalSettings = {
  brandName: 'St. Lawrence University Portal',
  activeSemester: 'Semester One, 2026/2027',
  activeSemesterId: null,
  courseworkClearancePercent: 50,
  examClearancePercent: 80,
  zoomMinAttendancePercent: 50,
  maxUploadMb: 20,
  defaultTuitionFee: 0,
};

const KEY_TO_FIELD: Record<string, keyof PortalSettings> = {
  brand_name: 'brandName',
  coursework_clearance_percent: 'courseworkClearancePercent',
  exam_clearance_percent: 'examClearancePercent',
  zoom_min_attendance_percent: 'zoomMinAttendancePercent',
  max_upload_mb: 'maxUploadMb',
  default_tuition_fee: 'defaultTuitionFee',
};

export const FIELD_TO_KEY = Object.fromEntries(
  Object.entries(KEY_TO_FIELD).map(([k, v]) => [v, k])
) as Record<string, string>;

export async function getSettings(db: D1Database): Promise<PortalSettings> {
  const [{ results }, active] = await Promise.all([
    db.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>(),
    db.prepare('SELECT id, name FROM semesters WHERE is_active = 1').first<{ id: string; name: string }>(),
  ]);
  const settings: PortalSettings = { ...DEFAULTS };
  if (active) {
    settings.activeSemester = active.name;
    settings.activeSemesterId = active.id;
  }
  for (const { key, value } of results) {
    const field = KEY_TO_FIELD[key];
    if (!field) continue;
    if (typeof DEFAULTS[field] === 'number') {
      const n = Number(value);
      if (Number.isFinite(n)) (settings[field] as number) = n;
    } else {
      (settings[field] as string) = value;
    }
  }
  return settings;
}
