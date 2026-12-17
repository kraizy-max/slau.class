import { Check, Search, X } from 'lucide-react';
import { Fragment, useState } from 'react';
import { formatUgx } from '../../../shared/tuition';
import type { ProgrammeFeeRow } from '../../../shared/types';
import { useSignedIn } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { useApiData } from '../../lib/useApiData';
import { inputClass, smallButton } from '../ui';

function digitsOf(text: string): number {
  return Number(text.replace(/[^\d]/g, ''));
}

function format(text: string): string {
  const digits = text.replace(/[^\d]/g, '');
  return digits ? Number(digits).toLocaleString('en-UG') : '';
}

export function ProgrammeFeesPanel() {
  const { settings } = useSignedIn();
  const toast = useToast();
  const { data, error, loading, reload } = useApiData<{ semesterName: string; rows: ProgrammeFeeRow[] }>('/finance/programme-fees');
  const [query, setQuery] = useState('');
  // What has been typed in each programme's box but not saved yet.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');

  const q = query.trim().toLowerCase();
  const rows = (data?.rows ?? []).filter(
    (r) => !q || r.programmeCode.toLowerCase().includes(q) || r.programmeName.toLowerCase().includes(q) || r.faculty.toLowerCase().includes(q)
  );

  async function save(row: ProgrammeFeeRow, fee: number | null) {
    setBusy(row.programmeCode);
    try {
      await api.put(`/finance/programme-fees/${row.programmeCode}`, { fee });
      toast({
        title: fee === null ? 'Programme fee cleared' : 'Programme fee saved',
        message: fee === null ? `${row.programmeCode} now uses the university default.` : `${row.programmeCode}: ${formatUgx(fee)} per semester.`,
        tone: 'success',
      });
      setDrafts(({ [row.programmeCode]: _dropped, ...rest }) => rest);
      await reload();
    } catch (err) {
      toast({ title: 'Could not save the fee', message: errorMessage(err), tone: 'warning' });
    } finally {
      setBusy('');
    }
  }

  let lastFaculty = '';
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">Fees by programme · {data?.semesterName ?? ''}</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          The tuition every student of a programme pays for the semester. A fee set for one student (under Payments → Student accounts) overrides it.
          Students whose programme has no fee use the university default
          {settings.defaultTuitionFee > 0 ? ` of ${formatUgx(settings.defaultTuitionFee)}` : ' (not set yet)'}.
        </p>
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search programme or faculty" aria-label="Search programmes" className={`${inputClass} pl-9`} />
      </div>

      {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <th className="px-4 py-3 font-semibold">Programme</th>
              <th className="px-4 py-3 font-semibold text-right">Students</th>
              <th className="px-4 py-3 font-semibold">Fee per semester (UGX)</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading && !data ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-500">Loading…</td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-500">No programmes match.</td>
              </tr>
            ) : (
              rows.map((r) => {
                const header = r.faculty !== lastFaculty;
                lastFaculty = r.faculty;
                const draft = drafts[r.programmeCode];
                const shown = draft ?? (r.fee !== null ? r.fee.toLocaleString('en-UG') : '');
                const changed = draft !== undefined && digitsOf(draft) !== (r.fee ?? 0);
                return (
                  <Fragment key={r.programmeCode}>
                    {header && (
                      <tr className="bg-slate-50 dark:bg-slate-950/60">
                        <td colSpan={4} className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          {r.faculty}
                        </td>
                      </tr>
                    )}
                    <tr>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-white font-inter">{r.programmeCode}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{r.programmeName}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-inter tabular-nums text-xs">{r.students}</td>
                      <td className="px-4 py-3">
                        <input
                          inputMode="numeric"
                          aria-label={`Fee for ${r.programmeCode}`}
                          value={shown}
                          placeholder={settings.defaultTuitionFee > 0 ? `Default ${settings.defaultTuitionFee.toLocaleString('en-UG')}` : 'Not set'}
                          onChange={(e) => setDrafts((d) => ({ ...d, [r.programmeCode]: format(e.target.value) }))}
                          className={`${inputClass} font-inter max-w-[220px]`}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1.5">
                          {changed && (
                            <button
                              type="button"
                              disabled={busy === r.programmeCode || digitsOf(draft!) === 0}
                              onClick={() => void save(r, digitsOf(draft!))}
                              className={`${smallButton} text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900`}
                            >
                              <Check className="w-3 h-3" /> Save
                            </button>
                          )}
                          {r.fee !== null && !changed && (
                            <button
                              type="button"
                              disabled={busy === r.programmeCode}
                              onClick={() => {
                                if (window.confirm(`Remove the ${r.programmeCode} fee? Its students will use the university default.`)) void save(r, null);
                              }}
                              className={`${smallButton} text-red-600 dark:text-red-400`}
                            >
                              <X className="w-3 h-3" /> Clear
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
