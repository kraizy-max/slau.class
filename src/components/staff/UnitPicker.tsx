import { useEffect } from 'react';
import type { CourseUnit } from '../../../shared/types';
import { useSignedIn } from '../../context/SessionContext';
import { useApiData } from '../../lib/useApiData';
import { inputClass } from '../ui';

/** Lecturers see their own units; admins see every unit. Active semester only. */
export function useStaffUnits() {
  const { settings } = useSignedIn();
  return useApiData<{ units: CourseUnit[] }>(settings.activeSemesterId ? `/course-units?semesterId=${settings.activeSemesterId}` : '/course-units');
}

export function UnitPicker({
  units,
  value,
  onChange,
}: {
  units: CourseUnit[];
  value: string;
  onChange: (id: string) => void;
}) {
  useEffect(() => {
    if (!value && units.length) onChange(units[0].id);
  }, [units, value, onChange]);

  if (!units.length) {
    return <p className="text-sm text-slate-500 dark:text-slate-400">No course units in the active semester yet. Add them under Course Units.</p>;
  }
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Course unit" className={`${inputClass} w-auto max-w-full`}>
      {units.map((u) => (
        <option key={u.id} value={u.id}>
          {u.code} — {u.title} ({u.enrolledCount} students)
        </option>
      ))}
    </select>
  );
}
