import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { PortalSettings, PublicConfig, SessionUser } from '../../shared/types';
import { api, ApiRequestError, NetworkError } from '../lib/api';

type State =
  | { status: 'loading' }
  | { status: 'offline' }
  | { status: 'signed-out'; config: PublicConfig }
  | { status: 'signed-in'; user: SessionUser; settings: PortalSettings };

interface SessionValue {
  state: State;
  /** Re-reads the session from the server (after sign-in, profile changes, etc.). */
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
  setSettings: (settings: PortalSettings) => void;
}

const SessionContext = createContext<SessionValue | null>(null);

const FALLBACK_CONFIG: PublicConfig = {
  brandName: 'St. Lawrence University Portal',
  activeSemester: '',
  googleSignInEnabled: false,
};

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' });

  const refresh = useCallback(async () => {
    try {
      const me = await api.get<{ user: SessionUser; settings: PortalSettings }>('/me');
      setState({ status: 'signed-in', user: me.user, settings: me.settings });
    } catch (err) {
      if (err instanceof NetworkError) {
        setState({ status: 'offline' });
        return;
      }
      if (err instanceof ApiRequestError && err.status === 401) {
        const config = await api.get<PublicConfig>('/public/config').catch(() => FALLBACK_CONFIG);
        setState({ status: 'signed-out', config });
        return;
      }
      throw err;
    }
  }, []);

  const signOut = useCallback(async () => {
    await api.post('/auth/logout').catch(() => undefined);
    await refresh();
  }, [refresh]);

  const setSettings = useCallback((settings: PortalSettings) => {
    setState((s) => (s.status === 'signed-in' ? { ...s, settings } : s));
  }, []);

  useEffect(() => {
    void refresh();
    // Come back to life when the connection returns.
    const onOnline = () => void refresh();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [refresh]);

  useEffect(() => {
    if (state.status === 'signed-in') document.title = state.settings.brandName;
    if (state.status === 'signed-out') document.title = state.config.brandName;
  }, [state]);

  return (
    <SessionContext.Provider value={{ state, refresh, signOut, setSettings }}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}

/** For screens that only render when signed in. */
export function useSignedIn() {
  const { state, ...rest } = useSession();
  if (state.status !== 'signed-in') throw new Error('useSignedIn used while signed out');
  return { user: state.user, settings: state.settings, ...rest };
}
