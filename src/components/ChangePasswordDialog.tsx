import { X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSignedIn } from '../context/SessionContext';
import { useToast } from '../context/ToastContext';
import { api, errorMessage } from '../lib/api';

export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const { user, refresh } = useSignedIn();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (next.length < 8) return setError('Use at least 8 characters.');
    if (next !== confirm) return setError('The two new passwords do not match.');
    setSaving(true);
    try {
      await api.post('/me/password', { currentPassword: current || undefined, newPassword: next });
      toast({ title: 'Password updated', message: 'You have been signed out on your other devices.', tone: 'success' });
      await refresh();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  const inputClass =
    'w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#9E0B1E] dark:focus:ring-rose-400';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50" role="dialog" aria-modal="true" aria-labelledby="pw-title">
      <form
        onSubmit={handleSubmit}
        noValidate
        className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 id="pw-title" className="text-base font-bold text-slate-900 dark:text-white">
            {user.hasPassword ? 'Change password' : 'Set a password'}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>
        {!user.hasPassword && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            You sign in with Google. A password lets you sign in without it too.
          </p>
        )}
        {user.hasPassword && (
          <div>
            <label htmlFor="current-pw" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Current password
            </label>
            <input id="current-pw" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={inputClass} />
          </div>
        )}
        <div>
          <label htmlFor="new-pw" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
            New password
          </label>
          <input id="new-pw" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor="confirm-pw" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
            Type the new password again
          </label>
          <input id="confirm-pw" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass} />
        </div>
        {error && (
          <p role="alert" className="text-xs text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="px-4 py-2 text-sm font-semibold rounded-xl bg-[#9E0B1E] hover:bg-[#7F0918] text-white disabled:opacity-50">
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
}
