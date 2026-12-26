import { Plus, Search, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { BursaryRecord } from '../../../shared/types';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { useApiData } from '../../lib/useApiData';
import { Dialog, FormError, inputClass, labelClass, primaryButton, secondaryButton, smallButton } from '../ui';
import { UserAvatar } from '../UserAvatar';

export function BursariesPanel() {
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  const { data, error, loading, reload } = useApiData<{ semesterName: string; bursaries: BursaryRecord[] }>(`/finance/bursaries?${params}`);
  const list = data?.bursaries ?? [];

  async function remove(b: BursaryRecord) {
    if (!window.confirm(`Remove the ${b.percent}% bursary from ${b.sponsorName} for ${b.studentName}? Their balance goes back up.`)) return;
    try {
      await api.delete(`/finance/bursaries/${b.id}`);
      toast({ title: 'Bursary removed', message: `${b.studentName} has been told.`, tone: 'info' });
      await reload();
    } catch (err) {
      toast({ title: 'Could not remove it', message: errorMessage(err), tone: 'warning' });
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Bursaries · {data?.semesterName ?? ''}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            A sponsor covers a percentage of a student’s tuition. That share counts towards the student’s clearance as if it had been paid, and comes off
            their balance.
          </p>
        </div>
        <button type="button" onClick={() => setAdding(true)} className={primaryButton}>
          <Plus className="w-4 h-4" /> Add a bursary
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search student, registration number or sponsor" aria-label="Search bursaries" className={`${inputClass} pl-9`} />
      </div>

      {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <th className="px-4 py-3 font-semibold">Student</th>
              <th className="px-4 py-3 font-semibold">Sponsor</th>
              <th className="px-4 py-3 font-semibold text-right">Covers</th>
              <th className="px-4 py-3 font-semibold text-right">Amount</th>
              <th className="px-4 py-3 font-semibold">Added by</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading && !data ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">Loading…</td>
              </tr>
            ) : list.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                  {query.trim() ? 'No bursaries match.' : 'No bursaries recorded for this semester.'}
                </td>
              </tr>
            ) : (
              list.map((b) => (
                <tr key={b.id} className="align-top">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <UserAvatar userId={b.studentId} name={b.studentName} size="md" />
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 dark:text-white">{b.studentName}</div>
                        <div className="text-[11px] font-inter text-slate-500 dark:text-slate-400">{b.regNumber}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div className="font-medium text-slate-900 dark:text-white">{b.sponsorName}</div>
                    {b.note && <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{b.note}</div>}
                  </td>
                  <td className="px-4 py-3 text-right font-inter tabular-nums font-semibold whitespace-nowrap">{b.percent}%</td>
                  <td className="px-4 py-3 text-right font-inter tabular-nums text-xs whitespace-nowrap">
                    {b.amount === null ? <span className="text-slate-400">No fee set</span> : b.amount.toLocaleString('en-UG')}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{b.createdByName ?? '—'}</td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" onClick={() => void remove(b)} className={`${smallButton} text-red-600 dark:text-red-400`}>
                      <Trash2 className="w-3 h-3" /> Remove
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {adding && (
        <AddBursaryDialog
          onClose={() => setAdding(false)}
          onSaved={async () => {
            setAdding(false);
            await reload();
          }}
        />
      )}
    </section>
  );
}

function AddBursaryDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [regNumber, setRegNumber] = useState('');
  const [sponsorName, setSponsorName] = useState('');
  const [percent, setPercent] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    const value = Number(percent.replace(/[^\d]/g, ''));
    if (!value) return setError('Enter the percentage the sponsor covers, like 50.');
    setSaving(true);
    try {
      await api.post('/finance/bursaries', { regNumber, sponsorName, percent: value, note: note.trim() || undefined });
      toast({ title: 'Bursary recorded', message: `${sponsorName} covers ${value}%. The student has been told.`, tone: 'success' });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog title="Add a bursary" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="space-y-3">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Applies to the current semester. A student can have more than one sponsor, as long as they add up to 100% or less.
        </p>
        <div>
          <label className={labelClass} htmlFor="bur-reg">Student registration number</label>
          <input id="bur-reg" value={regNumber} onChange={(e) => setRegNumber(e.target.value)} placeholder="BAIT/2025/001" className={`${inputClass} font-inter`} />
        </div>
        <div>
          <label className={labelClass} htmlFor="bur-sponsor">Sponsor name</label>
          <input id="bur-sponsor" value={sponsorName} onChange={(e) => setSponsorName(e.target.value)} maxLength={100} placeholder="e.g. Ministry of Education, Rotary Club" className={inputClass} />
        </div>
        <div>
          <label className={labelClass} htmlFor="bur-percent">Share of tuition covered (%)</label>
          <input id="bur-percent" inputMode="numeric" value={percent} onChange={(e) => setPercent(e.target.value.replace(/[^\d]/g, '').slice(0, 3))} placeholder="50" className={`${inputClass} font-inter max-w-[140px]`} />
        </div>
        <div>
          <label className={labelClass} htmlFor="bur-note">Note (optional)</label>
          <input id="bur-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. Award letter ref. MOE/2026/114" className={inputClass} />
        </div>
        <FormError message={error} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryButton}>{saving ? 'Saving…' : 'Add bursary'}</button>
        </div>
      </form>
    </Dialog>
  );
}
