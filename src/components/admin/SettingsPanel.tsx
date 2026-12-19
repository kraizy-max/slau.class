import { Save } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { PortalSettings } from '../../../shared/types';
import { useSignedIn } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';

const input =
  'w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#9E0B1E] dark:focus:ring-rose-400';
const label = 'block text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1';

/** University-wide settings. Only administrators can open this; the server enforces it too. */
export function SettingsPanel() {
  const { settings, setSettings } = useSignedIn();
  const toast = useToast();
  const [form, setForm] = useState({
    brandName: settings.brandName,
    courseworkClearancePercent: String(settings.courseworkClearancePercent),
    examClearancePercent: String(settings.examClearancePercent),
    meetMinAttendancePercent: String(settings.meetMinAttendancePercent),
    defaultTuitionFee: settings.defaultTuitionFee ? settings.defaultTuitionFee.toLocaleString('en-UG') : '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const res = await api.put<{ settings: PortalSettings }>('/admin/settings', {
        brandName: form.brandName,
        courseworkClearancePercent: Number(form.courseworkClearancePercent),
        examClearancePercent: Number(form.examClearancePercent),
        meetMinAttendancePercent: Number(form.meetMinAttendancePercent),
        defaultTuitionFee: Number(form.defaultTuitionFee.replace(/[^\d]/g, '') || 0),
      });
      setSettings(res.settings);
      toast({ title: 'Settings saved', message: 'Everyone sees the new values the next time their page loads.', tone: 'success' });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4 max-w-2xl">
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">University settings</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          These apply across the whole portal. Lecturers cannot change them.
        </p>
      </div>
      <form onSubmit={handleSubmit} noValidate className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={label} htmlFor="s-brand">Portal name</label>
            <input id="s-brand" value={form.brandName} onChange={(e) => set('brandName', e.target.value)} className={input} />
          </div>
          <div>
            <span className={label}>Active semester</span>
            <div className="px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
              {settings.activeSemester}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">Change it under Semesters → Make active.</p>
          </div>
        </div>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-slate-900 dark:text-white">Tuition clearance</legend>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            The share of tuition a student must have paid (verified payments only) before they can open each kind of assessment.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={label} htmlFor="s-cw">Coursework, quizzes &amp; projects (%)</label>
              <input id="s-cw" inputMode="numeric" value={form.courseworkClearancePercent} onChange={(e) => set('courseworkClearancePercent', e.target.value)} className={`${input} font-inter`} />
            </div>
            <div>
              <label className={label} htmlFor="s-exam">Examinations (%)</label>
              <input id="s-exam" inputMode="numeric" value={form.examClearancePercent} onChange={(e) => set('examClearancePercent', e.target.value)} className={`${input} font-inter`} />
            </div>
            <div className="sm:col-span-2 sm:w-1/2">
              <label className={label} htmlFor="s-fee">Default semester tuition fee (UGX)</label>
              <input
                id="s-fee"
                inputMode="numeric"
                value={form.defaultTuitionFee}
                onChange={(e) => {
                  const digits = e.target.value.replace(/[^\d]/g, '');
                  set('defaultTuitionFee', digits ? Number(digits).toLocaleString('en-UG') : '');
                }}
                placeholder="Leave empty if fees are set per student"
                className={`${input} font-inter`}
              />
              <p className="text-[11px] text-slate-500 mt-1">Used for students without their own fee (Payments → Student accounts).</p>
            </div>
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-slate-900 dark:text-white">Online attendance</legend>
          <div className="sm:w-1/2">
            <label className={label} htmlFor="s-meet">Minimum time in a Google Meet class to count as present (% of the session)</label>
            <input id="s-meet" inputMode="numeric" value={form.meetMinAttendancePercent} onChange={(e) => set('meetMinAttendancePercent', e.target.value)} className={`${input} font-inter`} />
          </div>
        </fieldset>

        <div className="text-xs text-slate-500 dark:text-slate-400">
          Maximum upload size: <span className="font-inter font-semibold">{settings.maxUploadMb} MB</span> per file.
        </div>

        {error && <p role="alert" className="text-xs text-red-700 dark:text-red-300">{error}</p>}
        <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-xl bg-[#9E0B1E] hover:bg-[#7F0918] text-white disabled:opacity-50">
          <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save settings'}
        </button>
      </form>
    </section>
  );
}
