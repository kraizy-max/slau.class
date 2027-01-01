import { ArrowDown, ArrowUpRight, BadgeCheck, BookOpenCheck, CalendarCheck, Eye, EyeOff, HelpCircle, Lock, Moon, Phone, PhoneCall, Sun, Wallet, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import '@fontsource-variable/playfair-display/wght-italic.css';
import { FACULTIES } from '../../shared/programmes';
import type { PublicConfig } from '../../shared/types';
import { useSession } from '../context/SessionContext';
import { useTheme } from '../context/ThemeContext';
import { api, errorMessage } from '../lib/api';
import { Logo } from './Logo';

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


const SERIF = "'Playfair Display Variable', Georgia, 'Times New Roman', serif";
const NAV = [
  { href: '#home', label: 'Home' },
  { href: '#about', label: 'About' },
  { href: '#programmes', label: 'Programmes' },
  { href: '#contact', label: 'Contact' },
];

/** The sign-in form: registration number or email, password, and Google when it is set up. */
function SignInForm({ config }: { config: PublicConfig }) {
  const { refresh } = useSession();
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
              autoFocus={!identifier}
            autoCapitalize="characters"
            spellCheck={false}
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="BAIT/2025/001 or name@slau.ac.ug"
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
      <div className="mt-6 pt-4 border-t border-slate-200/80 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <a href="tel:+256756949551" className="inline-flex items-center gap-1.5 hover:text-[#9E0B1E] dark:hover:text-rose-300 transition-colors">
          <PhoneCall className="w-3.5 h-3.5" />
          <span className="font-inter">+256 756 949 551</span>
        </a>
        <span>Admissions &amp; Support</span>
      </div>
    </div>
  );
}

const pill =
  'inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-[#f6ece7] text-slate-900 font-semibold shadow-lg shadow-black/20 hover:bg-white transition-colors';

/**
 * The landing page: a full-screen picture of the university with the sign-in one tap away
 * (a frosted window over the page), then short sections about the university, its programmes
 * and how to reach it.
 */
export function SignInPage({ config }: { config: PublicConfig }) {
  const { theme, toggleTheme } = useTheme();
  const [signInOpen, setSignInOpen] = useState(
    () => new URLSearchParams(window.location.search).has('auth_error') || window.location.hash === '#sign-in'
  );

  useEffect(() => {
    if (!signInOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSignInOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [signInOpen]);

  return (
    <div className="min-h-screen bg-[#f7ede8] dark:bg-[#15100e] text-slate-900 dark:text-slate-100">
      {/* Phones: a small, clear photo, then the words on a plain page (nothing laid over the picture). */}
      <div id="home-phone" className="sm:hidden px-4 pt-4 pb-10">
        <header className="flex items-center justify-between gap-3">
          <Logo className="h-8 w-auto max-w-[58vw] object-contain" />
          <button
            type="button"
            onClick={() => setSignInOpen(true)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#9E0B1E] px-4 py-2 text-[13px] font-semibold text-white shadow-md shadow-[#9E0B1E]/25 hover:bg-[#7F0918] transition-colors"
          >
            Sign in <ArrowUpRight className="w-4 h-4" />
          </button>
        </header>

        <div className="mt-5 rounded-[1.6rem] p-[2px] bg-gradient-to-br from-[#e6b08a] via-[#8c5a3c] to-[#d9a07a] shadow-lg shadow-[#8c5a3c]/25">
          <img
            src="/slau-procession.jpg"
            alt="St. Lawrence University graduands and staff in their gowns"
            className="block w-full aspect-[16/11] rounded-[calc(1.6rem-2px)] object-cover object-[46%_38%]"
          />
        </div>

        <p className="mt-6 text-[11px] font-semibold uppercase tracking-[0.3em] text-[#9E0B1E] dark:text-rose-300">Kampala · Since 2006</p>
        <h1 className="mt-2 font-display font-extrabold tracking-tight leading-[1.05] text-[2.4rem] text-slate-900 dark:text-white">
          Light Your Candle.
          <br />
          <span className="italic font-medium text-[#9E0B1E] dark:text-[#f3dcc8]" style={{ fontFamily: SERIF }}>Go Further.</span>
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">Your classes, grades, attendance and fees, all in one place.</p>
        <div className="mt-6 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSignInOpen(true)}
            className="inline-flex flex-1 min-w-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#9E0B1E] px-4 py-4 text-[15px] font-semibold text-white shadow-lg shadow-[#9E0B1E]/25 hover:bg-[#7F0918] transition-colors"
          >
            Sign in to the portal <ArrowUpRight className="w-4 h-4" />
          </button>
          <a
            href="tel:+256756949551"
            className="grid shrink-0 place-items-center w-[3.25rem] h-[3.25rem] rounded-full border border-[#9E0B1E]/40 dark:border-white/30 text-[#9E0B1E] dark:text-white hover:bg-[#9E0B1E]/10 dark:hover:bg-white/10 transition-colors"
          >
            <Phone className="w-5 h-5" />
            <span className="sr-only">Call admissions</span>
          </a>
        </div>
      </div>

      <div className="hidden sm:block p-5">
        {/* a thin copper edge around the picture, like a polished frame */}
        <div className="rounded-[1.9rem] sm:rounded-[2.25rem] p-[2px] bg-gradient-to-br from-[#e6b08a] via-[#8c5a3c] to-[#d9a07a] shadow-[0_30px_80px_-30px_rgba(120,60,30,0.55)]">
          <section
            id="home"
            className="relative isolate overflow-hidden rounded-[calc(1.9rem-2px)] sm:rounded-[calc(2.25rem-2px)] min-h-[600px] h-[calc(100svh-1.5rem)] sm:h-[calc(100svh-2.75rem)] max-h-[900px] flex flex-col text-white"
          >
            <img src="/slau-procession.jpg" alt="" className="absolute inset-x-0 top-0 -z-20 w-full h-full object-cover object-[50%_50%] sm:object-[62%_18%] max-sm:-top-[17%] max-sm:h-[117%]" />
            {/* phones: clear picture on top, fading to dark behind the words at the bottom */}
            <div aria-hidden="true" className="absolute inset-0 -z-10 sm:hidden bg-[linear-gradient(180deg,rgba(11,6,5,0.62)_0%,rgba(11,6,5,0.08)_26%,rgba(11,6,5,0.12)_42%,rgba(11,6,5,0.78)_66%,rgba(11,6,5,0.96)_100%)]" />
            <div aria-hidden="true" className="absolute inset-0 -z-10 hidden sm:block bg-[linear-gradient(90deg,rgba(11,6,5,0.9)_0%,rgba(11,6,5,0.68)_36%,rgba(11,6,5,0.12)_72%),linear-gradient(0deg,rgba(11,6,5,0.55)_0%,transparent_38%)]" />

            <header className="relative z-10 flex items-center justify-between gap-2 sm:gap-3 px-4 sm:px-10 lg:px-14 pt-4 sm:pt-7">
              <a href="#home" aria-label="St. Lawrence University" className="inline-flex items-center drop-shadow-[0_2px_8px_rgba(0,0,0,0.5)]">
                <Logo tone="light" className="h-8 sm:h-10 w-auto max-w-[52vw] sm:max-w-[230px] object-contain" />
              </a>
              <nav aria-label="Sections" className="hidden lg:flex items-center gap-9 text-sm text-white/85">
                {NAV.map((item, i) => (
                  <a
                    key={item.href}
                    href={item.href}
                    className={`pb-1.5 transition-colors hover:text-white ${i === 0 ? 'text-white border-b-2 border-white' : 'border-b-2 border-transparent'}`}
                  >
                    {item.label}
                  </a>
                ))}
              </nav>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label="Toggle dark mode"
                  className="hidden sm:grid place-items-center w-10 h-10 rounded-full border border-white/30 bg-white/10 backdrop-blur text-white hover:bg-white/20 transition-colors"
                >
                  {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>
                <button type="button" onClick={() => setSignInOpen(true)} className={`${pill} px-4 sm:px-5 py-2 sm:py-2.5 text-[13px] sm:text-sm`}>
                  Sign in <ArrowUpRight className="w-4 h-4" />
                </button>
              </div>
            </header>

            <div className="relative z-10 flex-1 flex flex-col justify-end sm:justify-center px-5 sm:px-10 lg:px-14 pb-6 sm:pb-24">
              <p className="text-[11px] sm:text-sm tracking-[0.3em] sm:tracking-[0.34em] uppercase text-white/75">
                <span className="sm:hidden">Kampala · Since 2006</span>
                <span className="hidden sm:inline">St. Lawrence University</span>
              </p>
              <h1 className="mt-3 sm:mt-6 font-display font-extrabold tracking-tight leading-[1.04] text-[2.3rem] min-[360px]:text-[2.55rem] sm:text-6xl lg:text-7xl xl:text-[5.4rem]">
                Light Your Candle.
                <br />
                <span className="italic font-medium text-[#f3dcc8]" style={{ fontFamily: SERIF }}>Go Further.</span>
              </h1>
              <p className="mt-3 sm:mt-6 text-[15px] sm:text-lg leading-relaxed text-white/80 sm:text-white/85 max-w-lg">
                Your classes, grades, attendance and fees, all in one place.
              </p>
              <div className="mt-5 sm:mt-10 flex items-center gap-3 sm:gap-6">
                <button type="button" onClick={() => setSignInOpen(true)} className={`${pill} flex-1 min-w-0 sm:flex-none justify-center px-4 min-[360px]:pl-7 min-[360px]:pr-6 sm:pl-7 sm:pr-6 py-4 sm:py-3.5 text-[14px] min-[360px]:text-[15px] sm:text-base`}>
                  Sign in to the portal <ArrowUpRight className="w-4 h-4" />
                </button>
                <a href="tel:+256756949551" className="group inline-flex shrink-0 items-center gap-3 text-sm text-white/90 hover:text-white">
                  <span className="grid place-items-center w-12 h-12 min-[360px]:w-[3.25rem] min-[360px]:h-[3.25rem] sm:w-12 sm:h-12 rounded-full border border-white/50 sm:border-white/70 bg-white/10 sm:bg-white/5 backdrop-blur group-hover:bg-white/20 transition-colors">
                    <Phone className="w-5 h-5" />
                  </span>
                  <span className="sr-only sm:not-sr-only">Call admissions</span>
                </a>
              </div>
            </div>

            <a href="#about" className="hidden sm:inline-flex absolute z-10 bottom-8 left-10 lg:left-14 items-center gap-3 text-sm text-white/85 hover:text-white">
              <span className="h-9 w-px bg-white/70" aria-hidden="true" />
              Scroll Down <ArrowDown className="w-4 h-4" />
            </a>
          </section>
        </div>
      </div>

      <section id="about" className="scroll-mt-4 max-w-7xl mx-auto px-5 sm:px-8 py-12 sm:py-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
          <div className="lg:col-span-5">
            <p className="text-[11px] tracking-[0.3em] uppercase font-semibold text-[#9E0B1E] dark:text-rose-400">About</p>
            <h2 className="mt-3 text-3xl sm:text-4xl font-display font-bold leading-tight tracking-tight">
              Higher education that is{' '}
              <span className="italic font-medium text-[#9E0B1E] dark:text-rose-300" style={{ fontFamily: SERIF }}>affordable</span>, quality and transformative.
            </h2>
            <p className="mt-4 text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
              Since 2006, St. Lawrence University has taught students from its Kampala campus in Kawempe. The portal brings your studies together, so you can spend your time learning.
            </p>
          </div>
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              { Icon: BookOpenCheck, title: 'Modules & coursework', text: 'Register for the semester, read lecture notes and submit your work online.' },
              { Icon: CalendarCheck, title: 'Attendance & grades', text: 'Follow your weekly attendance and see your marks as soon as they are in.' },
              { Icon: Wallet, title: 'Fees & messages', text: 'Track your tuition, send payments for checking and message your lecturers.' },
            ].map(({ Icon, title, text }) => (
              <div key={title} className="flex sm:block items-start gap-4 rounded-2xl border border-[#c58a6a]/30 dark:border-white/10 bg-white/70 dark:bg-white/5 p-4 sm:p-5 backdrop-blur">
                <span className="grid shrink-0 place-items-center w-10 h-10 rounded-xl bg-[#9E0B1E] text-white">
                  <Icon className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="sm:mt-4 text-sm font-semibold">{title}</h3>
                  <p className="mt-1 sm:mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">{text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="programmes" className="scroll-mt-4 max-w-7xl mx-auto px-5 sm:px-8 pb-12 sm:pb-24">
        <p className="text-[11px] tracking-[0.3em] uppercase font-semibold text-[#9E0B1E] dark:text-rose-400">Programmes</p>
        <h2 className="mt-3 text-3xl sm:text-4xl font-display font-bold tracking-tight">
          Find your{' '}
          <span className="italic font-medium text-[#9E0B1E] dark:text-rose-300" style={{ fontFamily: SERIF }}>faculty</span>
        </h2>
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {FACULTIES.map((faculty) => (
            <article key={faculty.name} className="rounded-2xl border border-[#c58a6a]/30 dark:border-white/10 bg-white/70 dark:bg-white/5 p-5 backdrop-blur">
              <h3 className="text-sm font-bold leading-snug">{faculty.name}</h3>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{faculty.programmes.length} programmes</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {faculty.programmes.map((programme) => (
                  <span
                    key={programme.code}
                    title={programme.name}
                    className="rounded-full bg-[#9E0B1E]/10 dark:bg-rose-400/15 px-2.5 py-1 text-[11px] font-inter font-semibold text-[#9E0B1E] dark:text-rose-200"
                  >
                    {programme.code}
                  </span>
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>

      <footer id="contact" className="scroll-mt-4 bg-slau-gradient text-white">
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

      {signInOpen && (
        <div
          className="fixed inset-0 z-[60] grid place-items-center overflow-y-auto p-4 bg-black/45 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-label="Sign in"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSignInOpen(false);
          }}
        >
          <div className="relative my-8 w-full max-w-md rounded-3xl border border-white/50 dark:border-white/10 bg-white/85 dark:bg-slate-900/80 backdrop-blur-2xl shadow-2xl shadow-black/30 p-6 sm:p-8">
            <button
              type="button"
              onClick={() => setSignInOpen(false)}
              aria-label="Close"
              className="absolute top-4 right-4 grid place-items-center w-9 h-9 rounded-full bg-white/70 dark:bg-white/10 text-slate-600 dark:text-slate-200 hover:bg-white dark:hover:bg-white/20 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
            <SignInForm config={config} />
          </div>
        </div>
      )}
    </div>
  );
}
