import { ChevronDown, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

// Shared form styling, matching the prototype's inputs and crimson buttons.
export const inputClass =
  'w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#9E0B1E] dark:focus:ring-rose-400 disabled:opacity-60';
export const labelClass = 'block text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1';
export const primaryButton =
  'inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-xl bg-[#9E0B1E] hover:bg-[#7F0918] text-white disabled:opacity-50 transition-colors';
export const secondaryButton =
  'inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors';
export const smallButton =
  'inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800';

export function Dialog({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  // Escape closes the dialog, and so does clicking the dimmed space around it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 bg-slate-950/50 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-2xl my-8`}
      >
        {/* The header stays in view while the dialog scrolls, so the close button is always reachable. */}
        <div className="sticky top-0 z-10 -mx-6 -mt-6 mb-4 px-6 pt-6 pb-3 flex items-center justify-between gap-3 rounded-t-2xl bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="shrink-0 p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function FormError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-xs text-red-700 dark:text-red-300">
      {message}
    </p>
  );
}

/**
 * A panel that shows only its title until it is clicked. Used to keep long pages
 * calm: the content is not drawn at all while the panel is closed.
 */
export function Collapsible({
  title,
  hint,
  count,
  defaultOpen = false,
  alwaysOpen = false,
  children,
}: {
  title: string;
  /** A short line under the title that is always visible, e.g. "Last 12 weeks". */
  hint?: string;
  /** Shown as a small badge next to the title. */
  count?: number;
  defaultOpen?: boolean;
  /** Always shown, with no arrow to close it. */
  alwaysOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (alwaysOpen) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
        <div className="px-4 py-3">
          <span className="flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-900 dark:text-white">{title}</span>
            {count !== undefined && (
              <span className="px-1.5 py-0.5 rounded-full text-[11px] font-inter tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">{count}</span>
            )}
          </span>
          {hint && <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">{hint}</span>}
        </div>
        <div className="px-4 pb-4 pt-1 border-t border-slate-100 dark:border-slate-800">{children}</div>
      </div>
    );
  }
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9E0B1E] dark:focus-visible:ring-rose-400"
      >
        <span className="min-w-0">
          <span className="flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-900 dark:text-white">{title}</span>
            {count !== undefined && (
              <span className="px-1.5 py-0.5 rounded-full text-[11px] font-inter tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                {count}
              </span>
            )}
          </span>
          {hint && <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">{hint}</span>}
        </span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-slate-400 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="px-4 pb-4 pt-1 border-t border-slate-100 dark:border-slate-800">{children}</div>}
    </div>
  );
}
