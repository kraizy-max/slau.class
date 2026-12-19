import { Database, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { AdminUserRow } from '../../../shared/types';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { useApiData } from '../../lib/useApiData';
import { FormError, inputClass, labelClass, primaryButton, secondaryButton } from '../ui';

const LABEL: Record<string, string> = {
  course_units: 'Course units',
  enrollments: 'Registrations',
  class_sessions: 'Classes held',
  attendance: 'Attendance records',
  missed_class_summaries: 'Missed-class summaries',
  assessments: 'Assessments',
  grades: 'Marks',
  materials: 'Lecture-note files',
  payments: 'Payments',
  tuition_accounts: 'Fees',
};

/** Issue 6: load and remove tagged demonstration data. Administrators only (enforced by the API). */
export function DemoDataPanel() {
  const toast = useToast();
  const status = useApiData<{ loaded: boolean; counts: Record<string, number> }>('/admin/demo');
  const lecturers = useApiData<{ users: AdminUserRow[] }>('/admin/users?role=lecturer');
  const [regNumber, setRegNumber] = useState('');
  const [lecturerId, setLecturerId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api.post('/admin/demo', { studentRegNumber: regNumber, lecturerId });
      toast({ title: 'Demo data loaded', message: 'Sign in as the student to see it.', tone: 'success' });
      await status.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm('Remove all demo data? Only records created by "Load demo data" are deleted.')) return;
    setBusy(true);
    try {
      const res = await api.delete<{ keptUnits: number }>('/admin/demo');
      toast({
        title: 'Demo data removed',
        message: res.keptUnits ? `${res.keptUnits} demo unit(s) were kept because real records were added to them.` : 'Accounts are back to how they were.',
        tone: 'success',
      });
      await status.reload();
    } catch (err) {
      toast({ title: 'Could not remove demo data', message: errorMessage(err), tone: 'warning' });
    } finally {
      setBusy(false);
    }
  }

  const activeLecturers = (lecturers.data?.users ?? []).filter((l) => l.status !== 'disabled');

  return (
    <section className="space-y-4 max-w-3xl">
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">Demo data</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Fills a test student’s account so every screen has something to show: 4 BAIT units with Google Meet links, 6 weeks of attendance (some weeks
          high, some low), 2 marked coursework items, 1 upcoming exam, 3 lecture-note PDFs, and 2 verified payments plus 1 pending. Everything is
          tagged, so “Remove demo data” deletes only these records. No accounts are created or changed.
        </p>
      </div>

      {status.data?.loaded && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Demo data is loaded</h3>
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
            {Object.entries(status.data.counts)
              .filter(([k, n]) => n > 0 && LABEL[k])
              .map(([k, n]) => (
                <div key={k} className="rounded-lg bg-slate-50 dark:bg-slate-950/60 px-3 py-2">
                  <dt className="text-slate-500">{LABEL[k]}</dt>
                  <dd className="font-inter font-semibold text-slate-900 dark:text-white">{n}</dd>
                </div>
              ))}
          </dl>
          <button type="button" onClick={() => void remove()} disabled={busy} className={`${secondaryButton} text-red-600 dark:text-red-400 border-red-200 dark:border-red-900`}>
            <Trash2 className="w-4 h-4" /> Remove demo data
          </button>
        </div>
      )}

      <form onSubmit={load} noValidate className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{status.data?.loaded ? 'Load again (no duplicates are created)' : 'Load demo data'}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="demo-reg">Test student’s registration number</label>
            <input id="demo-reg" value={regNumber} onChange={(e) => setRegNumber(e.target.value)} placeholder="BAIT/2025/001" className={`${inputClass} font-inter`} />
          </div>
          <div>
            <label className={labelClass} htmlFor="demo-lecturer">Lecturer for the demo units</label>
            <select id="demo-lecturer" value={lecturerId} onChange={(e) => setLecturerId(e.target.value)} className={inputClass}>
              <option value="">Choose…</option>
              {activeLecturers.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.displayName}
                  {l.units.length ? ` (teaches ${l.units.join(', ')})` : ''}
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="text-[11px] text-slate-500">
          Uses the active semester. The demo units are assigned to this lecturer, who can then set their Google Meet links.
        </p>
        <FormError message={error} />
        <button type="submit" disabled={busy || !regNumber.trim() || !lecturerId} className={primaryButton}>
          <Database className="w-4 h-4" /> {busy ? 'Working…' : 'Load demo data'}
        </button>
      </form>
    </section>
  );
}
