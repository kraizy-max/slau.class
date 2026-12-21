import { Avatar } from './Avatar';
import { Bell, CheckCheck, KeyRound, LogOut, Menu, Moon, Sun, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useLive } from '../context/LiveContext';
import { useSignedIn } from '../context/SessionContext';
import { useTheme } from '../context/ThemeContext';
import { ChangePasswordDialog } from './ChangePasswordDialog';

/** Shorter names for the phone's bottom bar, where each item has only about 65px. */
const BOTTOM_BAR_LABELS: Record<string, string> = {
  'Course Units': 'Units',
  'Fees by programme': 'Fees',
  'Lecturer attendance': 'Attendance',
};

export interface NavItem {
  id: string;
  label: string;
  icon: ReactNode;
  badge?: number;
}

const ROLE_LABEL = { student: 'Student', lecturer: 'Lecturer', admin: 'University Admin', bursar: 'Bursar' } as const;
const AREA_LABEL = { student: 'Student Portal', lecturer: 'Lecturer Portal', admin: 'Administration', bursar: 'Bursar’s Office' } as const;

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

export function PortalShell({
  navItems,
  activeTab,
  onTabChange,
  children,
}: {
  navItems: NavItem[];
  activeTab: string;
  onTabChange: (id: string) => void;
  children: ReactNode;
}) {
  const { user, signOut } = useSignedIn();
  const { theme, toggleTheme } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const live = useLive();

  // Escape closes the sidebar.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const activeLabel = navItems.find((n) => n.id === activeTab)?.label ?? 'Dashboard';
  const subtitle =
    user.role === 'student' ? `${ROLE_LABEL.student} · ${user.regNumber ?? ''}` : (user.email ?? ROLE_LABEL[user.role]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-16 sm:pb-0">
      <header className="sticky top-0 z-40 h-16 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0 relative">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Open navigation menu"
            aria-expanded={menuOpen}
            className="p-2 -ml-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            <Menu className="w-5 h-5 text-[#9E0B1E] dark:text-rose-400" />
          </button>

          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 shrink-0 flex items-center">
              <img
                src="/slau-logo.png"
                alt="St. Lawrence University"
                className="h-full w-auto max-w-[150px] object-contain dark:brightness-110"
              />
            </div>
            <div className="hidden sm:flex items-center gap-2 text-sm pl-2 border-l border-slate-200 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400 font-medium">{AREA_LABEL[user.role]}</span>
              <span className="text-slate-300 dark:text-slate-700">/</span>
              <span className="font-semibold text-slate-900 dark:text-white">{activeLabel}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <Avatar initials={initials(user.displayName)} />
          <span className="hidden lg:block text-xs font-semibold text-slate-900 dark:text-white max-w-[160px] truncate">{user.displayName}</span>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle dark mode"
            className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setBellOpen((o) => !o)}
              aria-label={`Notifications${live.unread ? ` (${live.unread} unread)` : ''}`}
              aria-expanded={bellOpen}
              className="relative p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Bell className="w-4 h-4" />
              {live.unread > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#9E0B1E] text-white text-[10px] font-inter font-bold flex items-center justify-center">
                  {live.unread > 99 ? '99+' : live.unread}
                </span>
              )}
            </button>
            {bellOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setBellOpen(false)} />
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/60">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">Notifications ({live.unread} unread)</span>
                    {live.unread > 0 && (
                      <button type="button" onClick={() => void live.markAllRead()} className="inline-flex items-center gap-1 text-xs text-[#9E0B1E] dark:text-rose-400 font-medium hover:underline">
                        <CheckCheck className="w-3.5 h-3.5" /> Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {live.notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">No notifications yet.</div>
                    ) : (
                      live.notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            void live.markRead([n.id]);
                            if (n.linkTab && navItems.some((i) => i.id === n.linkTab)) onTabChange(n.linkTab);
                            setBellOpen(false);
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 ${n.read ? 'opacity-70' : 'bg-rose-50/40 dark:bg-rose-950/20'}`}
                        >
                          <div className="text-xs font-semibold text-slate-900 dark:text-white">{n.title}</div>
                          <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{n.body}</div>
                          <div className="text-[10px] text-slate-400 mt-1 font-inter">
                            {new Date(n.createdAt).toLocaleString('en-UG', { dateStyle: 'medium', timeStyle: 'short', hour12: true })}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* The sidebar: frosted glass that slides in from the left over a softly blurred page. */}
      <div
        aria-hidden="true"
        onClick={() => setMenuOpen(false)}
        className={`fixed inset-0 z-[45] bg-slate-900/25 dark:bg-black/45 backdrop-blur-[3px] transition-opacity duration-300 ${
          menuOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />
      <aside
        aria-label="Navigation menu"
        aria-hidden={!menuOpen}
        className={`fixed inset-y-0 left-0 z-50 w-[19rem] max-w-[86vw] flex flex-col overflow-hidden rounded-r-3xl border-r border-t border-b border-white/60 dark:border-white/10 bg-white/50 dark:bg-slate-900/45 backdrop-blur-2xl backdrop-saturate-150 shadow-[0_10px_50px_rgba(15,23,42,0.28)] transition-[transform,visibility] duration-300 ease-out ${
          menuOpen ? 'translate-x-0 visible' : '-translate-x-full invisible'
        }`}
      >
        {/* glass sheen and a hint of the university crimson */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/70 via-white/10 to-[#9E0B1E]/10 dark:from-white/10 dark:via-transparent dark:to-[#9E0B1E]/25" />
        <div aria-hidden="true" className="pointer-events-none absolute -top-24 -left-16 w-64 h-64 rounded-full bg-[#9E0B1E]/15 dark:bg-[#9E0B1E]/30 blur-3xl" />

        <div className="relative flex items-center justify-between gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3">
          <div className="min-w-0">
            <img src="/slau-logo.png" alt="St. Lawrence University" className="h-8 w-auto max-w-[170px] object-contain dark:brightness-110" />
            <div className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-600 dark:text-slate-300">{AREA_LABEL[user.role]}</div>
          </div>
          <button
            type="button"
            onClick={() => setMenuOpen(false)}
            aria-label="Close menu"
            className="shrink-0 grid place-items-center w-9 h-9 rounded-full bg-white/60 dark:bg-white/10 border border-white/70 dark:border-white/10 text-slate-600 dark:text-slate-200 hover:bg-white/90 dark:hover:bg-white/20 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="relative flex-1 overflow-y-auto p-2 px-3 space-y-1">
          {navItems.map((item) => {
            const active = item.id === activeTab;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onTabChange(item.id);
                  setMenuOpen(false);
                }}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-2xl text-[13px] font-medium transition-all ${
                  active
                    ? 'bg-[#9E0B1E]/90 text-white shadow-lg shadow-[#9E0B1E]/30 ring-1 ring-white/30'
                    : 'text-slate-800 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-white/10 hover:shadow-sm'
                }`}
              >
                <span className="flex items-center gap-3 truncate">
                  <span className="shrink-0">{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="text-[10px] font-inter px-1.5 py-0.5 rounded-full bg-white text-[#9E0B1E] font-bold">{item.badge}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="relative m-3 mt-2 p-3 rounded-2xl bg-white/45 dark:bg-white/5 border border-white/60 dark:border-white/10 space-y-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 shrink-0 rounded-full bg-[#9E0B1E] text-white text-xs font-bold flex items-center justify-center ring-2 ring-white/60 dark:ring-white/10">
              {initials(user.displayName)}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{user.displayName}</div>
              <div className="text-[10px] text-slate-600 dark:text-slate-400 truncate">{subtitle}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setPasswordOpen(true);
              }}
              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 text-[11px] font-semibold rounded-xl border border-white/70 dark:border-white/10 bg-white/60 dark:bg-white/10 text-slate-800 dark:text-slate-100 hover:bg-white/90 dark:hover:bg-white/20 transition-colors"
            >
              <KeyRound className="w-3 h-3" />
              <span>{user.hasPassword ? 'Change password' : 'Set a password'}</span>
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-2 text-[11px] font-semibold rounded-xl border border-red-300/60 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/40 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/60 transition-colors"
            >
              <LogOut className="w-3 h-3" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">{children}</main>

      <nav
        aria-label="Main navigation"
        className="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-2 py-1.5 flex items-center justify-around safe-bottom"
      >
        {navItems.slice(0, 5).map((item) => {
          const active = item.id === activeTab;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center py-1.5 px-0.5 rounded-xl transition-colors min-w-0 flex-1 ${
                active
                  ? 'text-[#9E0B1E] dark:text-rose-400 font-semibold bg-rose-50/60 dark:bg-rose-950/30'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <span className="shrink-0 mb-0.5">{item.icon}</span>
              <span className="text-[10px] truncate max-w-full tracking-tight">{BOTTOM_BAR_LABELS[item.label] ?? item.label}</span>
            </button>
          );
        })}
      </nav>

      <footer className="bg-slau-gradient text-white mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="font-semibold">Kawempe, Kampala, Uganda (Next to Kabaka&apos;s Lake)</div>
          <div className="text-white/90 font-inter tabular-nums">
            +256 756 949 551 · +256 751 820 151 · info@slau.ac.ug · www.slau.ac.ug
          </div>
        </div>
      </footer>

      {passwordOpen && <ChangePasswordDialog onClose={() => setPasswordOpen(false)} />}
    </div>
  );
}
