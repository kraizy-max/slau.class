import { CheckCircle2, Clock, CreditCard, Receipt, ShieldAlert, XCircle } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { formatUgx, PAYMENT_METHOD_LABEL, PAYMENT_METHODS, PAYMENT_STATUS_LABEL, type PaymentMethod } from '../../../shared/tuition';
import type { StudentTuition } from '../../../shared/types';
import { useSignedIn } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { useApiData } from '../../lib/useApiData';
import { FormError, inputClass, labelClass, primaryButton } from '../ui';

const STATUS_STYLE = {
  pending: 'text-amber-700 dark:text-amber-400',
  verified: 'text-emerald-700 dark:text-emerald-400',
  rejected: 'text-red-600 dark:text-red-400',
} as const;

function todayKampala() {
  return new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
}

export function StudentPayments() {
  const { user, settings } = useSignedIn();
  const toast = useToast();
  const { data, error, loading, reload } = useApiData<StudentTuition>('/payments/me');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('mobile_money');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(todayKampala);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    const value = Number(amount.replace(/[^\d]/g, ''));
    if (!value) return setFormError('Enter the amount you paid, in shillings.');
    setSubmitting(true);
    try {
      await api.post('/payments', { amount: value, method, reference, paidOn });
      toast({
        title: 'Payment submitted',
        message: 'It will count towards your clearance once the bursar’s office verifies it.',
        tone: 'success',
      });
      setAmount('');
      setReference('');
      await reload();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading && !data) return <p className="text-sm text-slate-500">Loading your tuition…</p>;
  if (error && !data) return <p className="text-sm text-red-700 dark:text-red-300">{error}</p>;
  if (!data) return null;

  const { clearance } = data;
  const card = 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="font-inter">{user.regNumber}</span> · {data.semesterName}
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-0.5">Tuition &amp; Payments</h1>
        </div>
        <div className="text-xs font-inter tabular-nums text-slate-600 dark:text-slate-300">
          Tuition coverage: <strong className="text-slate-900 dark:text-white">{clearance.percent}%</strong>
          {clearance.manualClearance ? ' · Cleared by administration' : ''}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={card}>
          <div className="text-xs text-slate-500 dark:text-slate-400">Semester tuition fee</div>
          <div className="text-xl sm:text-2xl font-bold font-inter tabular-nums text-slate-900 dark:text-white mt-1">
            {clearance.fee === null ? 'Not set' : clearance.fee.toLocaleString('en-UG')}
          </div>
        </div>
        <div className={card}>
          <div className="text-xs text-slate-500 dark:text-slate-400">Total paid (verified)</div>
          <div className="text-xl sm:text-2xl font-bold font-inter tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {clearance.paid.toLocaleString('en-UG')}
          </div>
          {clearance.pending > 0 && (
            <div className="text-[11px] text-amber-700 dark:text-amber-400 mt-1 font-inter">
              + {clearance.pending.toLocaleString('en-UG')} awaiting verification
            </div>
          )}
        </div>
        <div className={card}>
          <div className="text-xs text-slate-500 dark:text-slate-400">Outstanding balance</div>
          <div className="text-xl sm:text-2xl font-bold font-inter tabular-nums text-slate-900 dark:text-white mt-1">
            {clearance.balance === null ? '—' : clearance.balance.toLocaleString('en-UG')}
          </div>
        </div>
        <div className={card}>
          <div className="text-xs text-slate-500 dark:text-slate-400">Tuition progress</div>
          <div className="text-xl sm:text-2xl font-bold font-inter tabular-nums text-slate-900 dark:text-white mt-1">{clearance.percent}%</div>
        </div>
      </div>
      {data.bursaries.length > 0 && (
        <p className="text-xs text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 rounded-xl px-4 py-3">
          Bursary: {data.bursaries.map((b) => `${b.sponsorName} (${b.percent}%)`).join(', ')} covers{' '}
          <span className="font-inter font-semibold">UGX {clearance.bursary.toLocaleString('en-UG')}</span> of your fee. It counts towards your tuition
          progress and is already taken off your balance.
        </p>
      )}
      {clearance.fee === null && (
        <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-xl px-4 py-3">
          Your tuition fee for this semester has not been set yet. You can still submit payments; the bursar’s office will set your fee.
        </p>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Assessment clearance</h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">Set by the university administration; only verified payments count</span>
        </div>
        <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
          <div className="h-full bg-slau-gradient transition-all" style={{ width: `${clearance.percent}%` }} />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          {[
            { label: 'Coursework clearance', ok: clearance.coursework, threshold: settings.courseworkClearancePercent, note: 'coursework, quizzes and projects' },
            { label: 'Examination clearance', ok: clearance.exam, threshold: settings.examClearancePercent, note: 'examinations' },
          ].map((item) => (
            <div key={item.label} className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-start gap-3">
              {item.ok ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  {item.label} · {item.ok ? 'Approved' : 'Not approved'}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Needs <span className="font-inter">{item.threshold}%</span> of tuition paid for {item.note} (you:{' '}
                  <span className="font-inter">{clearance.percent}%</span>)
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleSubmit} noValidate className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-slate-600 dark:text-slate-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Report a tuition payment</h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            After paying through the bank or mobile money, enter the details here. The bursar’s office checks each payment before it counts
            towards your clearance.
          </p>
          <div>
            <label className={labelClass} htmlFor="pay-amount">Amount paid (UGX)</label>
            <input
              id="pay-amount"
              inputMode="numeric"
              value={amount}
              onChange={(e) => {
                const digits = e.target.value.replace(/[^\d]/g, '');
                setAmount(digits ? Number(digits).toLocaleString('en-UG') : '');
              }}
              placeholder="500,000"
              className={`${inputClass} font-inter`}
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="pay-method">How you paid</label>
            <select id="pay-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} className={inputClass}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABEL[m]}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelClass} htmlFor="pay-ref">Transaction / receipt reference</label>
              <input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={64} placeholder="TXN-2026-88412" className={`${inputClass} font-inter uppercase`} />
            </div>
            <div>
              <label className={labelClass} htmlFor="pay-date">Date paid</label>
              <input id="pay-date" type="date" max={todayKampala()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={inputClass} />
            </div>
          </div>
          <FormError message={formError} />
          <button type="submit" disabled={submitting} className={`${primaryButton} w-full`}>
            {submitting ? 'Submitting…' : 'Submit for verification'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <Receipt className="w-4 h-4 text-slate-600 dark:text-slate-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Tuition payment history ({data.payments.length})</h2>
          </div>
          {data.payments.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              No tuition payments recorded for this semester yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-4 font-medium">Reference</th>
                    <th className="py-2.5 pr-4 font-medium">Method</th>
                    <th className="py-2.5 pr-4 font-medium">Paid on</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.payments.map((p) => (
                    <tr key={p.id} className="align-top">
                      <td className="py-3 pr-4 font-inter text-xs font-semibold text-slate-900 dark:text-white">{p.reference}</td>
                      <td className="py-3 pr-4 text-xs text-slate-600 dark:text-slate-300">{PAYMENT_METHOD_LABEL[p.method]}</td>
                      <td className="py-3 pr-4 text-xs font-inter text-slate-500 dark:text-slate-400 whitespace-nowrap">{p.paidOn}</td>
                      <td className={`py-3 pr-4 text-xs font-semibold ${STATUS_STYLE[p.status]}`}>
                        <span className="inline-flex items-center gap-1">
                          {p.status === 'pending' ? <Clock className="w-3.5 h-3.5" /> : p.status === 'verified' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                          {PAYMENT_STATUS_LABEL[p.status]}
                        </span>
                        {p.rejectionReason && <div className="font-normal text-slate-600 dark:text-slate-400 mt-0.5">Reason: {p.rejectionReason}</div>}
                      </td>
                      <td className="py-3 text-right font-inter tabular-nums text-xs font-semibold">{formatUgx(p.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
