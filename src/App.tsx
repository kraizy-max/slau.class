import { WifiOff } from 'lucide-react';
import { useEffect } from 'react';
import { SessionProvider, useSession } from './context/SessionContext';
import { ThemeProvider } from './context/ThemeContext';
import { LiveProvider } from './context/LiveContext';
import { ToastProvider } from './context/ToastContext';
import { AdminHome, BursarHome, LecturerHome, StudentHome } from './components/Dashboards';
import { FirstPasswordPage } from './components/FirstPasswordPage';
import { SetPasswordPage } from './components/SetPasswordPage';
import { SignInPage } from './components/SignInPage';
import { dismissSplash } from './lib/splash';

function Router() {
  const { state, refresh } = useSession();
  const onSetPassword = window.location.pathname === '/set-password';

  // The logo-drawing loading screen (in index.html) stays until the app knows what to show.
  useEffect(() => {
    if (state.status !== 'loading' || onSetPassword) dismissSplash();
  }, [state.status, onSetPassword]);

  if (onSetPassword && state.status !== 'signed-in') {
    return <SetPasswordPage />;
  }

  switch (state.status) {
    case 'loading':
      // No words: the logo drawing itself (index.html) is the loading screen.
      return <div className="min-h-screen" />;
    case 'offline':
      return (
        <div className="min-h-screen flex flex-col items-center justify-center gap-3 p-6 text-center">
          <WifiOff className="w-8 h-8 text-[#9E0B1E]" />
          <h1 className="text-lg font-bold">You're offline</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-sm">
            The portal needs a connection to load your account. It will reconnect automatically when you're back online.
          </p>
          <button
            type="button"
            onClick={() => void refresh()}
            className="px-4 py-2 text-sm font-semibold rounded-xl bg-[#9E0B1E] hover:bg-[#7F0918] text-white"
          >
            Try again
          </button>
        </div>
      );
    case 'signed-out':
      return <SignInPage config={state.config} />;
    case 'signed-in':
      if (window.location.pathname !== '/') window.history.replaceState(null, '', '/');
      if (state.user.mustChangePassword) return <FirstPasswordPage />;
      return (
        <LiveProvider key={state.user.id}>
          {state.user.role === 'admin' ? (
            <AdminHome />
          ) : state.user.role === 'bursar' ? (
            <BursarHome />
          ) : state.user.role === 'lecturer' ? (
            <LecturerHome />
          ) : (
            <StudentHome />
          )}
        </LiveProvider>
      );
  }
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <SessionProvider>
          <Router />
        </SessionProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
