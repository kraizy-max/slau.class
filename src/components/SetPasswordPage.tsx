import { CheckCircle2, Eye, EyeOff, KeyRound } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useSession } from '../context/SessionContext';
import { api, errorMessage } from '../lib/api';

interface LinkInfo {
  displayName: string;
  signInWith: string;
  hasPassword: boolean;
}

/** Opened from a set-password link: /set-password#token=… */
export function SetPasswordPage() {
  const { refresh } = useSession();
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '');
  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [linkError, setLinkError] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // Remove the token from the address bar and history once it has been read.
    window.history.replaceState(null, '', '/set-password');
    if (!token) {
      setLinkError('This link is incomplete. Open the full link you were given, or ask the administration for a new one.');
      return;
    }
    api
      .post<LinkInfo>('/auth/setup-link/check', { token })
      .then(setInfo)
      .catch((err) => setLinkError(errorMessage(err)));
  }, [token]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 8) return setError('Use at least 8 characters.');
    if (password !== confirm) return setError('The two passwords do not match.');
    setSaving(true);
    try {
      await api.post('/auth/setup-link/use', { token, password });
      window.history.replaceState(null, '', '/');
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  const inputClass =
    'w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#9E0B1E] dark:focus:ring-rose-400';

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-slate-50 dark:bg-slate-950">
      <img src="/slau-logo.png" alt="St. Lawrence University" className="h-11 w-auto mb-6 dark:brightness-110" />
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8">
        <div className="flex items-center gap-2 text-[#9E0B1E] dark:text-rose-400 mb-3">
          <KeyRound className="w-5 h-5" />
          <span className="text-[11px] font-semibold uppercase tracking-wider">Set your password</span>
        </div>

        {linkError ? (
          <div className="space-y-4">
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              {linkError}
            </p>
            <a href="/" className="inline-block text-sm font-semibold text-[#9E0B1E] dark:text-rose-400 hover:underline">
              Go to sign in
            </a>
          </div>
        ) : !info ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Checking your link…</p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">Welcome, {info.displayName}</h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                {info.hasPassword ? 'Choose a new password.' : 'Choose a password for your portal account.'} You will
                sign in with <span className="font-inter font-semibold text-slate-800 dark:text-slate-200">{info.signInWith}</span>.
              </p>
            </div>
            {/* Lets password managers save the right username. */}
            <input type="text" name="username" autoComplete="username" value={info.signInWith} readOnly hidden />
            <div>
              <label htmlFor="new-password" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                New password
              </label>
              <div className="relative">
                <input
                  id="new-password"
                  type={show ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${inputClass} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  aria-label={show ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">At least 8 characters.</p>
            </div>
            <div>
              <label htmlFor="confirm-password" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Type it again
              </label>
              <input
                id="confirm-password"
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
              {saving ? 'Saving…' : 'Save password and sign in'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
