import { ArrowRight, BadgeCheck, Banknote, Landmark, Wallet } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatUgx } from '../../../shared/tuition';
import type { FinanceSummary } from '../../../shared/types';
import { useSignedIn } from '../../context/SessionContext';
import { useApiData } from '../../lib/useApiData';
import { primaryButton } from '../ui';

const card = 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5';

function Stat({ label, value, hint, icon, tone = '' }: { label: string; value: string; hint?: string; icon: ReactNode; tone?: string }) {
  return (
    <div className={card}>
      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span>{label}</span>
        <span className="text-slate-400">{icon}</span>
      </div>
      <div className={`text-lg sm:text-xl font-bold font-inter tabular-nums mt-1 ${tone || 'text-slate-900 dark:text-white'}`}>{value}</div>
      {hint && <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{hint}</div>}
    </div>
  );
}

function Bar({ label, done, total }: { label: string; done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div>
      <div className="flex items-center justify-between text-xs mb-1.5">
        <span className="font-semibold text-slate-900 dark:text-white">{label}</span>
        <span className="font-inter tabular-nums text-slate-600 dark:text-slate-300">
          {done} of {total} students · {pct}%
        </span>
      </div>
      <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
        <div className="h-full bg-slau-gradient transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function BursarOverview({ onOpenPayments }: { onOpenPayments: () => void }) {
  const { settings } = useSignedIn();
  const { data, error, loading } = useApiData<FinanceSummary>('/finance/summary');

  if (loading && !data) return <p className="text-sm text-slate-500">Loading the fees overview…</p>;
  if (error && !data) return <p className="text-sm text-red-700 dark:text-red-300">{error}</p>;
  if (!data) return null;

  // What students themselves owe: the fee less the sponsors' share.
  const owed = data.expected - data.bursary;
  const collectedPct = owed > 0 ? Math.min(100, Math.round((data.collected / owed) * 100)) : 0;

  return (
    <section className="space-y-6">
      <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{data.semesterName}</div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-0.5">Fees overview</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          {data.students.toLocaleString('en-UG')} active students. Only verified payments are counted as collected.
        </p>
      </div>

      {data.pendingCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 px-4 py-3">
          <p className="text-sm text-amber-900 dark:text-amber-200">
            <strong>{data.pendingCount}</strong> payment{data.pendingCount === 1 ? '' : 's'} ({formatUgx(data.pendingAmount)}) waiting for you to verify.
          </p>
          <button type="button" onClick={onOpenPayments} className={primaryButton}>
            Review payments <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {data.withoutFee > 0 && (
        <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-xl px-4 py-3">
          {data.withoutFee} student{data.withoutFee === 1 ? ' has' : 's have'} no fee set, so they cannot be cleared by payment. Set a fee for their programme
          under “Fees by programme”{settings.defaultTuitionFee > 0 ? '' : ', or ask the administrator to set a university default fee in Settings'}.
        </p>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="Fees expected" value={formatUgx(data.expected)} hint="Total of every student's fee" icon={<Landmark className="w-4 h-4" />} />
        <Stat
          label="Collected (verified)"
          value={formatUgx(data.collected)}
          hint={`${collectedPct}% of what students owe`}
          icon={<Banknote className="w-4 h-4" />}
          tone="text-emerald-700 dark:text-emerald-400"
        />
        <Stat
          label="Covered by bursaries"
          value={formatUgx(data.bursary)}
          hint={`${data.withBursary} student${data.withBursary === 1 ? '' : 's'} on a bursary`}
          icon={<BadgeCheck className="w-4 h-4" />}
        />
        <Stat label="Still outstanding" value={formatUgx(data.outstanding)} hint="After payments and bursaries" icon={<Wallet className="w-4 h-4" />} />
      </div>

      <div className={`${card} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Clearance</h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Coursework at {settings.courseworkClearancePercent}% · Exams at {settings.examClearancePercent}% of the fee
          </span>
        </div>
        <Bar label="Cleared for coursework" done={data.clearedCoursework} total={data.students} />
        <Bar label="Cleared for exams" done={data.clearedExam} total={data.students} />
      </div>

      <div>
        <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-2">By programme</h2>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <th className="px-4 py-3 font-semibold">Programme</th>
                <th className="px-4 py-3 font-semibold text-right">Students</th>
                <th className="px-4 py-3 font-semibold text-right">Expected</th>
                <th className="px-4 py-3 font-semibold text-right">Collected</th>
                <th className="px-4 py-3 font-semibold text-right">Bursaries</th>
                <th className="px-4 py-3 font-semibold text-right">Outstanding</th>
                <th className="px-4 py-3 font-semibold text-right">Exam cleared</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.byProgramme.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">No students yet.</td>
                </tr>
              ) : (
                data.byProgramme.map((r) => (
                  <tr key={r.key}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-white">{r.key}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{r.label}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-inter tabular-nums text-xs">{r.students}</td>
                    <td className="px-4 py-3 text-right font-inter tabular-nums text-xs whitespace-nowrap">{r.expected.toLocaleString('en-UG')}</td>
                    <td className="px-4 py-3 text-right font-inter tabular-nums text-xs whitespace-nowrap text-emerald-700 dark:text-emerald-400">
                      {r.collected.toLocaleString('en-UG')}
                    </td>
                    <td className="px-4 py-3 text-right font-inter tabular-nums text-xs whitespace-nowrap">{r.bursary ? r.bursary.toLocaleString('en-UG') : '—'}</td>
                    <td className="px-4 py-3 text-right font-inter tabular-nums text-xs whitespace-nowrap">{r.outstanding.toLocaleString('en-UG')}</td>
                    <td className="px-4 py-3 text-right font-inter tabular-nums text-xs whitespace-nowrap">
                      {r.clearedExam} of {r.students}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
