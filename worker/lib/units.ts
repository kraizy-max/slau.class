import type { SessionUser } from '../../shared/types';
import { ApiError } from './http';

export interface StaffUnit {
  id: string;
  code: string;
  title: string;
  schedule_day: string;
  start_time: string;
  end_time: string;
  lecturer_id: string;
  semester_id: string;
  semester_start: string | null;
  semester_end: string | null;
}

/** A course unit the viewer teaches (or any unit, for an admin); 403/404 otherwise. */
export async function staffUnit(db: D1Database, viewer: SessionUser, unitId: string): Promise<StaffUnit> {
  const unit = await db
    .prepare(
      `SELECT u.id, u.code, u.title, u.schedule_day, u.start_time, u.end_time, u.lecturer_id, u.semester_id,
              s.start_date AS semester_start, s.end_date AS semester_end
       FROM course_units u JOIN semesters s ON s.id = u.semester_id WHERE u.id = ?`
    )
    .bind(unitId)
    .first<StaffUnit>();
  if (!unit) throw new ApiError(404, 'No such course unit.', 'not_found');
  if (viewer.role !== 'admin' && unit.lecturer_id !== viewer.id) {
    throw new ApiError(403, 'Only this unit’s lecturer or an administrator can do that.', 'forbidden');
  }
  return unit;
}

export function kampalaIsoDate(now = new Date()): string {
  return new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10);
}
