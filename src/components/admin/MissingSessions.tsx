import { AlertTriangle } from 'lucide-react';
import type { MissingSession } from '../../../shared/types';
import { useApiData } from '../../lib/useApiData';

/** Scheduled classes (with registered students) that have no attendance register saved. */
export function MissingSessions() {
  const { data, error, loading } = useApiData<{ missing: MissingSession[]; from: string; to: string }>('/admin/attendance/missing');
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
        <AlertTriangle className="w-4 h-4 text-amber-600" /> Scheduled classes with no attendance submitted
      </h3>
      {data?.from && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Active semester, <span className="font-inter">{data.from}</span> to <span className="font-inter">{data.to}</span> (up to the last 8 weeks).
        </p>
      )}
      {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      {loading && !data ? (
        <p className="text-xs text-slate-500">Checking…</p>
      ) : (data?.missing.length ?? 0) === 0 ? (
        <p className="text-xs text-emerald-700 dark:text-emerald-400">Every scheduled class in this period has a register.</p>
      ) : (
        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 pr-3 font-medium">Date</th>
                <th className="py-2 pr-3 font-medium">Unit</th>
                <th className="py-2 font-medium">Lecturer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data!.missing.map((m) => (
                <tr key={`${m.courseUnitId}-${m.date}`}>
                  <td className="py-1.5 pr-3 font-inter">{m.date}</td>
                  <td className="py-1.5 pr-3"><span className="font-inter">{m.unitCode}</span> · {m.unitTitle}</td>
                  <td className="py-1.5">{m.lecturerName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
