import { CalendarPlus, CheckCircle2, Pencil, Star, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { Semester } from '../../../shared/types';
import { useSignedIn } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { useApiData } from '../../lib/useApiData';
import { Dialog, FormError, inputClass, labelClass, primaryButton, secondaryButton, smallButton } from '../ui';

const STATUS_TEXT: Record<Semester['status'], string> = {
  open: 'Open',
  upcoming: 'Not started',
  closed: 'Ended',
  unscheduled: 'No dates (open)',
};

export function SemestersPanel() {
  const { refresh } = useSignedIn();
  const toast = useToast();
  const { data, error, reload } = useApiData<{ semesters: Semester[] }>('/semesters');
  const [editing, setEditing] = useState<Semester | 'new' | null>(null);

  async function activate(s: Semester) {
    if (!window.confirm(`Make "${s.name}" the active semester? Its name will show across the portal.`)) return;
    try {
      await api.post(`/semesters/${s.id}/activate`);
      toast({ title: 'Active semester changed', message: s.name, tone: 'success' });
      await Promise.all([reload(), refresh()]);
    } catch (err) {
      toast({ title: 'Could not change the active semester', message: errorMessage(err), tone: 'warning' });
    }
  }

  async function remove(s: Semester) {
    if (!window.confirm(`Delete "${s.name}"?`)) return;
    try {
      await api.delete(`/semesters/${s.id}`);
      toast({ title: 'Semester deleted', message: s.name, tone: 'info' });
      await reload();
    } catch (err) {
      toast({ title: 'Could not delete', message: errorMessage(err), tone: 'warning' });
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Semesters</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Students can register for modules only between a semester’s start and end dates. The active semester’s name appears on the
            sign-in page, dashboards and documents.
          </p>
        </div>
        <button type="button" onClick={() => setEditing('new')} className={primaryButton}>
          <CalendarPlus className="w-4 h-4" /> Add semester
        </button>
      </div>

      {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <th className="px-4 py-3 font-semibold">Semester</th>
              <th className="px-4 py-3 font-semibold">Dates</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold">Units</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {(data?.semesters ?? []).map((s) => (
              <tr key={s.id}>
                <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                  {s.name}
                  {s.isActive && (
                    <span className="ml-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#9E0B1E] dark:text-rose-400">
                      <CheckCircle2 className="w-3 h-3" /> Active
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 font-inter text-xs">{s.startDate ? `${s.startDate} → ${s.endDate}` : '—'}</td>
                <td className="px-4 py-3 text-xs">{STATUS_TEXT[s.status]}</td>
                <td className="px-4 py-3 font-inter text-xs">{s.unitCount}</td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1.5">
                    <button type="button" onClick={() => setEditing(s)} className={smallButton}>
                      <Pencil className="w-3 h-3" /> Edit
                    </button>
                    {!s.isActive && (
                      <button type="button" onClick={() => void activate(s)} className={smallButton}>
                        <Star className="w-3 h-3" /> Make active
                      </button>
                    )}
                    {!s.isActive && s.unitCount === 0 && (
                      <button type="button" onClick={() => void remove(s)} className={`${smallButton} text-red-600 dark:text-red-400`}>
                        <Trash2 className="w-3 h-3" /> Delete
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <SemesterDialog
          semester={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await Promise.all([reload(), refresh()]);
          }}
        />
      )}
    </section>
  );
}

function SemesterDialog({ semester, onClose, onSaved }: { semester: Semester | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(semester?.name ?? '');
  const [startDate, setStartDate] = useState(semester?.startDate ?? '');
  const [endDate, setEndDate] = useState(semester?.endDate ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    const body = { name, startDate: startDate || null, endDate: endDate || null };
    try {
      if (semester) await api.patch(`/semesters/${semester.id}`, body);
      else await api.post('/semesters', body);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog title={semester ? `Edit ${semester.name}` : 'Add a semester'} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="space-y-3">
        <div>
          <label className={labelClass} htmlFor="sem-name">Name</label>
          <input id="sem-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Semester Two, 2026/2027" className={inputClass} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="sem-start">Starts</label>
            <input id="sem-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass} htmlFor="sem-end">Ends</label>
            <input id="sem-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputClass} />
          </div>
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Leave both dates empty to keep registration open until dates are set. Lecture weeks in attendance count from the start date.
        </p>
        <FormError message={error} />
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryButton}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Dialog>
  );
}
