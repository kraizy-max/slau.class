import { CheckCircle2, Eye, EyeOff, KeyRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSignedIn } from '../context/SessionContext';
import { useToast } from '../context/ToastContext';
import { api, errorMessage } from '../lib/api';

/**
 * Shown after signing in with the default password. The server refuses every
 * other request until a new password is saved, so this is not just a screen.
 */
export function FirstPasswordPage() {
  const { user, refresh, signOut } = useSignedIn();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (next.length < 8) return setError('Use at least 8 characters.');
    if (next !== confirm) return setError('The two new passwords do not match.');
    setSaving(true);
    try {
      await api.post('/me/password', { currentPassword: current, newPassword: next });
      toast({ title: 'Password saved', message: 'Use your new password from now on.', tone: 'success' });
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  const inputClass =
    'w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#9E0B1E] dark:focus:ring-rose-400';
  const labelClass = 'block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5';

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-slate-50 dark:bg-slate-950">
      <img src="/slau-logo.png" alt="St. Lawrence University" className="h-11 w-auto mb-6 dark:brightness-110" />
      <form
        onSubmit={handleSubmit}
        noValidate
        className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-4"
      >
        <div className="flex items-center gap-2 text-[#9E0B1E] dark:text-rose-400">
          <KeyRound className="w-5 h-5" />
          <span className="text-[11px] font-semibold uppercase tracking-wider">Choose your own password</span>
        </div>
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Welcome, {user.displayName}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            You signed in with the default password given by the university. Before you continue, replace it with a
            password only you know.
          </p>
        </div>
        {/* Lets password managers save the new password against the right username. */}
        <input type="text" name="username" autoComplete="username" value={user.regNumber ?? user.email ?? ''} readOnly hidden />
        <div>
          <label htmlFor="fp-current" className={labelClass}>
            Default password
          </label>
          <input
            id="fp-current"
            type={show ? 'text' : 'password'}
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="fp-new" className={labelClass}>
            New password
          </label>
          <div className="relative">
            <input
              id="fp-new"
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              className={`${inputClass} pr-10`}
            />
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              aria-label={show ? 'Hide passwords' : 'Show passwords'}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">At least 8 characters, not the default password.</p>
        </div>
        <div>
          <label htmlFor="fp-confirm" className={labelClass}>
            Type the new password again
          </label>
          <input
            id="fp-confirm"
            type={show ? 'text' : 'password'}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={inputClass}
          />
        </div>
        {error && (
          <p role="alert" className="text-xs text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={saving}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold rounded-xl bg-[#9E0B1E] hover:bg-[#7F0918] text-white disabled:opacity-50 transition-colors"
        >
          <CheckCircle2 className="w-4 h-4" />
          {saving ? 'Saving…' : 'Save and continue'}
        </button>
        <button
          type="button"
          onClick={() => void signOut()}
          className="w-full text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
        >
          Sign out
        </button>
      </form>
    </div>
  );
}
