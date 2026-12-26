import { Check, Pencil, Plus, Search, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  ADMIN_PAYMENT_METHODS,
  formatUgx,
  PAYMENT_METHOD_LABEL,
  PAYMENT_STATUS_LABEL,
  type PaymentMethod,
} from '../../../shared/tuition';
import type { AdminTuitionRow, PaymentRecord } from '../../../shared/types';
import { useSignedIn } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { useApiData } from '../../lib/useApiData';
import { Dialog, FormError, inputClass, labelClass, primaryButton, secondaryButton, smallButton } from '../ui';
import { UserAvatar } from '../UserAvatar';

type View = 'pending' | 'all' | 'accounts';

const STATUS_STYLE = {
  pending: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  verified: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  rejected: 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300',
} as const;

export function PaymentsPanel() {
  const { settings } = useSignedIn();
  const [view, setView] = useState<View>('pending');
  const [query, setQuery] = useState('');
  const [recording, setRecording] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const tabs: Array<{ id: View; label: string }> = [
    { id: 'pending', label: 'Pending verification' },
    { id: 'all', label: 'All payments' },
    { id: 'accounts', label: 'Student accounts' },
  ];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Tuition &amp; payments · {settings.activeSemester}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Student-reported payments count only after you verify them. Total paid is always the sum of verified payments.
          </p>
        </div>
        <button type="button" onClick={() => setRecording(true)} className={primaryButton}>
          <Plus className="w-4 h-4" /> Record a payment
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setView(t.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                view === t.id ? 'bg-[#9E0B1E] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, registration number or reference" aria-label="Search" className={`${inputClass} pl-9`} />
        </div>
      </div>

      {view === 'accounts' ? (
        <AccountsTable key={`a${refreshKey}`} query={query} />
      ) : (
        <PaymentsTable key={`${view}${refreshKey}`} status={view === 'pending' ? 'pending' : ''} query={query} />
      )}

      {recording && (
        <RecordPaymentDialog
          onClose={() => setRecording(false)}
          onSaved={() => {
            setRecording(false);
            setRefreshKey((k) => k + 1);
          }}
        />
      )}
    </section>
  );
}

function PaymentsTable({ status, query }: { status: 'pending' | ''; query: string }) {
  const toast = useToast();
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (query.trim()) params.set('q', query.trim());
  const { data, error, loading, reload } = useApiData<{ payments: PaymentRecord[] }>(`/finance/payments?${params}`);
  const [rejecting, setRejecting] = useState<PaymentRecord | null>(null);
  const [busyId, setBusyId] = useState('');

  async function approve(p: PaymentRecord) {
    if (!window.confirm(`Verify ${formatUgx(p.amount)} from ${p.studentName} (ref ${p.reference})? It will count towards their clearance.`)) return;
    setBusyId(p.id);
    try {
      await api.post(`/finance/payments/${p.id}/approve`);
      toast({ title: 'Payment verified', message: `${p.studentName}: ${formatUgx(p.amount)}`, tone: 'success' });
      await reload();
    } catch (err) {
      toast({ title: 'Could not verify', message: errorMessage(err), tone: 'warning' });
    } finally {
      setBusyId('');
    }
  }

  const list = data?.payments ?? [];

  return (
    <>
      {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <th className="px-4 py-3 font-semibold">Student</th>
              <th className="px-4 py-3 font-semibold text-right">Amount</th>
              <th className="px-4 py-3 font-semibold">Method</th>
              <th className="px-4 py-3 font-semibold">Reference</th>
              <th className="px-4 py-3 font-semibold">Paid on</th>
              <th className="px-4 py-3 font-semibold">{status === 'pending' ? 'Submitted' : 'Status'}</th>
              {status === 'pending' && <th className="px-4 py-3" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading && !data ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">Loading…</td>
              </tr>
            ) : list.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">
                  {status === 'pending' ? 'No payments are waiting for verification.' : 'No payments found.'}
                </td>
              </tr>
            ) : (
              list.map((p) => (
                <tr key={p.id} className="align-top">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <UserAvatar userId={p.studentId} name={p.studentName} size="md" />
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 dark:text-white">{p.studentName}</div>
                        <div className="text-[11px] font-inter text-slate-500 dark:text-slate-400">{p.regNumber}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-inter tabular-nums font-semibold whitespace-nowrap">{formatUgx(p.amount)}</td>
                  <td className="px-4 py-3 text-xs">{PAYMENT_METHOD_LABEL[p.method]}</td>
                  <td className="px-4 py-3 text-xs font-inter">{p.reference}</td>
                  <td className="px-4 py-3 text-xs font-inter whitespace-nowrap">{p.paidOn}</td>
                  <td className="px-4 py-3 text-xs">
                    {status === 'pending' ? (
                      <span className="font-inter whitespace-nowrap">{new Date(p.submittedAt).toLocaleString('en-UG', { dateStyle: 'medium', timeStyle: 'short', hour12: true })}</span>
                    ) : (
                      <>
                        <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${STATUS_STYLE[p.status]}`}>{PAYMENT_STATUS_LABEL[p.status]}</span>
                        {p.reviewedByName && (
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {p.recordedByAdmin ? 'Recorded' : 'Reviewed'} by {p.reviewedByName}
                          </div>
                        )}
                        {p.rejectionReason && <div className="text-[11px] text-slate-500 mt-0.5">Reason: {p.rejectionReason}</div>}
                      </>
                    )}
                  </td>
                  {status === 'pending' && (
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => void approve(p)}
                          className={`${smallButton} text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900`}
                        >
                          <Check className="w-3 h-3" /> Approve
                        </button>
                        <button type="button" onClick={() => setRejecting(p)} className={`${smallButton} text-red-600 dark:text-red-400`}>
                          <X className="w-3 h-3" /> Reject
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {rejecting && (
        <RejectDialog
          payment={rejecting}
          onClose={() => setRejecting(null)}
          onDone={async () => {
            setRejecting(null);
            await reload();
          }}
        />
      )}
    </>
  );
}

function RejectDialog({ payment, onClose, onDone }: { payment: PaymentRecord; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post(`/finance/payments/${payment.id}/reject`, { reason });
      toast({ title: 'Payment rejected', message: `${payment.studentName} will see your reason.`, tone: 'info' });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog title={`Reject ${formatUgx(payment.amount)} from ${payment.studentName}`} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="space-y-3">
        <div>
          <label className={labelClass} htmlFor="reject-reason">Reason (the student sees this)</label>
          <textarea
            id="reject-reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. No matching transaction found for this reference."
            className={inputClass}
          />
        </div>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryButton}>{saving ? 'Rejecting…' : 'Reject payment'}</button>
        </div>
      </form>
    </Dialog>
  );
}

function RecordPaymentDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [regNumber, setRegNumber] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(() => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await api.post('/finance/payments', { regNumber, amount: Number(amount.replace(/[^\d]/g, '')), method, reference, paidOn });
      toast({ title: 'Payment recorded', message: 'It is verified and counts towards the student’s clearance now.', tone: 'success' });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog title="Record a payment" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="space-y-3">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          For payments the bursar’s office has already confirmed, such as cash, a bank slip, or an opening balance from the old system. They are
          recorded as verified, under your name.
        </p>
        <div>
          <label className={labelClass} htmlFor="rec-reg">Student registration number</label>
          <input id="rec-reg" value={regNumber} onChange={(e) => setRegNumber(e.target.value)} placeholder="BAIT/2025/001" className={`${inputClass} font-inter`} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="rec-amount">Amount (UGX)</label>
            <input
              id="rec-amount"
              inputMode="numeric"
              value={amount}
              onChange={(e) => {
                const digits = e.target.value.replace(/[^\d]/g, '');
                setAmount(digits ? Number(digits).toLocaleString('en-UG') : '');
              }}
              className={`${inputClass} font-inter`}
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="rec-method">Method</label>
            <select id="rec-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} className={inputClass}>
              {ADMIN_PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABEL[m]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="rec-ref">Receipt / reference</label>
            <input id="rec-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="RCPT-00123" className={`${inputClass} font-inter uppercase`} />
          </div>
          <div>
            <label className={labelClass} htmlFor="rec-date">Date paid</label>
            <input id="rec-date" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={inputClass} />
          </div>
        </div>
        <FormError message={error} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryButton}>{saving ? 'Recording…' : 'Record as verified'}</button>
        </div>
      </form>
    </Dialog>
  );
}

function AccountsTable({ query }: { query: string }) {
  const { settings } = useSignedIn();
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  const { data, error, loading, reload } = useApiData<{ semesterName: string; rows: AdminTuitionRow[] }>(`/finance/tuition?${params}`);
  const [editing, setEditing] = useState<AdminTuitionRow | null>(null);
  const rows = data?.rows ?? [];

  return (
    <>
      {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Default fee: {settings.defaultTuitionFee > 0 ? formatUgx(settings.defaultTuitionFee) : 'not set (the administrator sets it in Settings)'} · Programme fees are under Fees by programme · Clearance at{' '}
        {settings.courseworkClearancePercent}% for coursework and {settings.examClearancePercent}% for exams.
      </p>
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <th className="px-4 py-3 font-semibold">Student</th>
              <th className="px-4 py-3 font-semibold text-right">Fee</th>
              <th className="px-4 py-3 font-semibold text-right">Paid (verified)</th>
              <th className="px-4 py-3 font-semibold text-right">Bursary</th>
              <th className="px-4 py-3 font-semibold text-right">Pending</th>
              <th className="px-4 py-3 font-semibold text-right">%</th>
              <th className="px-4 py-3 font-semibold">Clearance</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading && !data ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-xs text-slate-500">Loading…</td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-xs text-slate-500">No students found.</td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.studentId}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <UserAvatar userId={r.studentId} name={r.studentName} size="md" />
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 dark:text-white">{r.studentName}</div>
                        <div className="text-[11px] font-inter text-slate-500 dark:text-slate-400">{r.regNumber}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-inter tabular-nums text-xs whitespace-nowrap">
                    {r.clearance.fee === null ? '—' : r.clearance.fee.toLocaleString('en-UG')}
                    {r.feeSource !== 'student' && r.clearance.fee !== null && (
                      <div className="text-[10px] text-slate-400">{r.feeSource === 'programme' ? 'programme fee' : 'default'}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-inter tabular-nums text-xs">{r.clearance.paid.toLocaleString('en-UG')}</td>
                  <td className="px-4 py-3 text-right font-inter tabular-nums text-xs whitespace-nowrap">
                    {r.clearance.bursaryPercent ? (
                      <>
                        {r.clearance.bursaryPercent}%
                        <div className="text-[10px] text-slate-400">{r.clearance.bursary.toLocaleString('en-UG')}</div>
                      </>
                    ) : (
                      ''
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-inter tabular-nums text-xs text-amber-700 dark:text-amber-400">
                    {r.clearance.pending ? r.clearance.pending.toLocaleString('en-UG') : ''}
                  </td>
                  <td className="px-4 py-3 text-right font-inter tabular-nums text-xs font-semibold">{r.clearance.percent}%</td>
                  <td className="px-4 py-3 text-xs">
                    {r.clearance.manualClearance ? (
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400" title={r.note ?? ''}>Manual clearance</span>
                    ) : (
                      <span className="whitespace-nowrap">
                        <span className={r.clearance.coursework ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'}>Coursework</span>
                        {' · '}
                        <span className={r.clearance.exam ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'}>Exams</span>
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" onClick={() => setEditing(r)} className={smallButton}>
                      <Pencil className="w-3 h-3" /> Fee &amp; clearance
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {editing && (
        <AccountDialog
          row={editing}
          semesterName={data?.semesterName ?? ''}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await reload();
          }}
        />
      )}
    </>
  );
}

function AccountDialog({ row, semesterName, onClose, onSaved }: { row: AdminTuitionRow; semesterName: string; onClose: () => void; onSaved: () => void }) {
  const [useDefault, setUseDefault] = useState(row.usesDefaultFee);
  const [fee, setFee] = useState(row.ownFee !== null ? row.ownFee.toLocaleString('en-UG') : '');
  const [manual, setManual] = useState(row.clearance.manualClearance);
  const [note, setNote] = useState(row.note ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await api.put(`/finance/tuition/${row.studentId}`, {
        fee: useDefault ? null : Number(fee.replace(/[^\d]/g, '')),
        manualClearance: manual,
        note: note.trim() || undefined,
      });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog title={`${row.studentName} · ${semesterName}`} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="space-y-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={useDefault} onChange={(e) => setUseDefault(e.target.checked)} className="accent-[#9E0B1E]" />
          Use the programme fee (or the university default)
        </label>
        {!useDefault && (
          <div>
            <label className={labelClass} htmlFor="acct-fee">This student’s fee for the semester (UGX)</label>
            <input
              id="acct-fee"
              inputMode="numeric"
              value={fee}
              onChange={(e) => {
                const digits = e.target.value.replace(/[^\d]/g, '');
                setFee(digits ? Number(digits).toLocaleString('en-UG') : '');
              }}
              className={`${inputClass} font-inter`}
            />
          </div>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} className="accent-[#9E0B1E]" />
          Grant manual clearance for coursework and exams (e.g. sponsored student)
        </label>
        <div>
          <label className={labelClass} htmlFor="acct-note">Note {manual ? '(required: why clearance is granted)' : '(optional)'}</label>
          <input id="acct-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className={inputClass} />
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          To change what the student has paid, record or verify a payment. Totals are never typed in directly.
        </p>
        <FormError message={error} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryButton}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Dialog>
  );
}
