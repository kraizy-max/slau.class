import { BadgeCheck, Eye, EyeOff, HelpCircle, Lock, Moon, PhoneCall, Sun } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { PublicConfig } from '../../shared/types';
import { useSession } from '../context/SessionContext';
import { useTheme } from '../context/ThemeContext';
import { api, errorMessage } from '../lib/api';

const GOOGLE_ERRORS: Record<string, string> = {
  no_account:
    'That Google account is not linked to the portal. Sign in with the email your administration registered, or use your registration number and password.',
  disabled: 'This account has been disabled. Please contact the university administration.',
  google_cancelled: 'Google sign-in was cancelled.',
  google_expired: 'The Google sign-in took too long or was interrupted. Please try again.',
  google_failed: 'Google sign-in could not be completed. Please try again.',
  google_unverified: 'Your Google email address is not verified with Google.',
  google_mismatch: 'This portal account is already linked to a different Google account.',
  google_not_configured: 'Google sign-in has not been set up yet. Use your registration number or email and password.',
};

const REMEMBER_KEY = 'slau_remember_identifier';

export function SignInPage({ config }: { config: PublicConfig }) {
  const { refresh } = useSession();
  const { theme, toggleTheme } = useTheme();

  const [identifier, setIdentifier] = useState(() => localStorage.getItem(REMEMBER_KEY) ?? '');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(() => Boolean(localStorage.getItem(REMEMBER_KEY)));
  const [showPassword, setShowPassword] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Errors sent back from the Google sign-in redirect.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('auth_error');
    if (code) {
      setError(GOOGLE_ERRORS[code] ?? 'Sign-in failed. Please try again.');
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await api.post('/auth/login', { identifier, password, remember });
      try {
        if (remember) localStorage.setItem(REMEMBER_KEY, identifier.trim());
        else localStorage.removeItem(REMEMBER_KEY);
      } catch {
        // Ignore storage restrictions.
      }
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
      setSubmitting(false);
    }
  }

  const googleHref = `/api/auth/google/start${remember ? '?remember=1' : ''}`;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="h-1 w-full bg-[#9E0B1E]" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="h-10 sm:h-11 shrink-0 flex items-center">
            <img
              src="/slau-logo.png"
              alt="St. Lawrence University"
              className="h-full w-auto max-w-[200px] sm:max-w-[250px] object-contain dark:brightness-110"
            />
          </div>
          <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#sign-in" className="hover:text-[#9E0B1E] dark:hover:text-rose-300 transition-colors">
              Sign In
            </a>
            <a href="#capabilities" className="hover:text-[#9E0B1E] dark:hover:text-rose-300 transition-colors">
              Features
            </a>
            <a href="#contact" className="hover:text-[#9E0B1E] dark:hover:text-rose-300 transition-colors">
              Contact
            </a>
          </nav>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle dark mode"
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </header>

      <main id="sign-in" className="flex-1 max-w-7xl w-full mx-auto px-0 sm:px-6 lg:px-8 sm:py-10 lg:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 lg:gap-8 items-stretch">
          <div className="lg:hidden relative h-48 sm:h-60 w-full overflow-hidden bg-slate-900">
            <img src="/slau-procession.jpg" alt="" className="w-full h-full object-cover object-top" />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-slate-950/20 to-transparent" />
          </div>

          <div className="lg:col-span-5 -mt-6 lg:mt-0 relative z-10 flex flex-col justify-between bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl p-6 sm:p-8">
            <div>
              <div className="mb-6">
                {config.activeSemester && (
                  <div className="text-[11px] font-semibold tracking-wider uppercase text-[#9E0B1E] dark:text-rose-400 mb-1.5">
                    {config.activeSemester}
                  </div>
                )}
                <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
                  Welcome back
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Students sign in with their registration number. Staff sign in with their university email.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <div>
                  <label
                    htmlFor="identifier"
                    className="block text-[11px] font-semibold tracking-wider uppercase text-slate-600 dark:text-slate-300 mb-1.5"
                  >
                    Registration Number or Email
                  </label>
                  <div className="relative">
                    <BadgeCheck className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="identifier"
                      type="text"
                      required
                      autoComplete="username"
                      autoCapitalize="characters"
                      spellCheck={false}
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="e.g. BAIT/2025/001 or name@slau.ac.ug"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm font-inter rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#9E0B1E] dark:focus:ring-rose-400"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="password"
                    className="block text-[11px] font-semibold tracking-wider uppercase text-slate-600 dark:text-slate-300 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#9E0B1E] dark:focus:ring-rose-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={remember}
                      onChange={(e) => setRemember(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 accent-[#9E0B1E]"
                    />
                    <span>Remember me</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setHelpOpen((o) => !o)}
                    className="text-xs font-semibold text-[#9E0B1E] dark:text-rose-400 hover:underline whitespace-nowrap"
                  >
                    Forgot password?
                  </button>
                </div>

                {helpOpen && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                    <div className="font-semibold flex items-center gap-1.5 text-slate-900 dark:text-white">
                      <HelpCircle className="w-3.5 h-3.5 text-[#9E0B1E] dark:text-rose-400" />
                      <span>Password help</span>
                    </div>
                    <p>
                      Ask the university administration for a new password link, or email{' '}
                      <a href="mailto:info@slau.ac.ug" className="font-semibold underline text-[#9E0B1E] dark:text-rose-300">
                        info@slau.ac.ug
                      </a>
                      . If your account has a registered email, you can also use Continue with Google.
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl bg-[#9E0B1E] hover:bg-[#7F0918] text-white disabled:opacity-50 transition-colors"
                >
                  {submitting ? 'Signing in...' : 'Sign In'}
                </button>
              </form>

              {error && (
                <div
                  role="alert"
                  className="mt-4 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-xl p-3.5"
                >
                  {error}
                </div>
              )}

              {config.googleSignInEnabled && (
                <>
                  <div className="my-5 flex items-center gap-3">
                    <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                    <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">or</span>
                    <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                  </div>
                  <a
                    href={googleHref}
                    className="w-full py-2.5 px-4 text-sm font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center justify-center gap-2"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
                      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z" />
                      <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z" />
                      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z" />
                    </svg>
                    <span>Continue with Google</span>
                  </a>
                </>
              )}
            </div>

            <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <a
                href="tel:+256756949551"
                className="inline-flex items-center gap-1.5 hover:text-[#9E0B1E] dark:hover:text-rose-300 transition-colors"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                <span className="font-inter">+256 756 949 551</span>
              </a>
              <span>Admissions &amp; Support</span>
            </div>
          </div>

          <div className="hidden lg:flex lg:col-span-7 relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 min-h-[580px] bg-slate-900">
            <img
              src="/slau-procession.jpg"
              alt="St. Lawrence University academic procession in Kampala"
              className="w-full h-full object-cover object-top"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/25 to-transparent flex flex-col justify-end p-8 lg:p-10 text-white">
              <div className="text-[11px] font-semibold uppercase tracking-widest text-amber-300 mb-2">
                Kampala, Uganda · Academic Portal
              </div>
              <h2 className="text-3xl font-bold tracking-tight text-balance max-w-xl leading-tight mb-2.5">
                Course Registration, Attendance &amp; Academic Records
              </h2>
              <p className="text-sm text-slate-200 max-w-lg leading-relaxed">
                Light Your Candle · For ICT and Entrepreneurship — Committed to affordable, quality and transformative
                higher education since 2006.
              </p>
            </div>
          </div>
        </div>

        <section
          id="capabilities"
          className="mt-12 px-6 sm:px-0 pt-8 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-8"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-1.5">Semester Modules &amp; Coursework</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Select programme modules for the active semester, access lecture notes, and submit coursework or
              examination answer sheets online.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-1.5">Attendance &amp; Grade Records</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Review weekly lecture attendance trends, continuous assessment marks, and downloadable academic
              transcripts.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-1.5">Tuition Clearance &amp; Messaging</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Track semester tuition balances, submit payments for verification, and message course lecturers directly.
            </p>
          </div>
        </section>
      </main>

      <footer id="contact" className="bg-slau-gradient text-white mt-14">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            <div className="md:col-span-5 space-y-2">
              <div className="text-base font-display font-bold tracking-tight">Kampala Main Campus · Est. 2006</div>
              <p className="text-xs sm:text-sm text-white/90 leading-relaxed max-w-md">
                Committed to affordable, quality, and transformative higher education in the heart of Kampala.
              </p>
            </div>
            <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs sm:text-sm text-white/95">
              <div className="space-y-1">
                <div className="font-semibold text-white">Location</div>
                <div>Kawempe, Kampala, Uganda</div>
                <div>Next to Kabaka&apos;s Lake</div>
                <div>P.O. Box 24930, Kampala</div>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-white">Admissions &amp; Enquiries</div>
                <div className="font-inter tabular-nums">+256 756 949 551</div>
                <div className="font-inter tabular-nums">+256 751 820 151</div>
                <div>
                  <a href="mailto:info@slau.ac.ug" className="underline hover:text-amber-200">
                    info@slau.ac.ug
                  </a>
                  {' · '}
                  <a href="https://www.slau.ac.ug" target="_blank" rel="noreferrer" className="underline hover:text-amber-200">
                    www.slau.ac.ug
                  </a>
                </div>
              </div>
            </div>
          </div>
          <div className="mt-6 pt-5 border-t border-white/20 flex flex-wrap items-center justify-between gap-2 text-xs text-white/85">
            <span>
              © {new Date().getFullYear()} {config.brandName}. All rights reserved.
            </span>
            <span>Light Your Candle · For ICT and Entrepreneurship</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
