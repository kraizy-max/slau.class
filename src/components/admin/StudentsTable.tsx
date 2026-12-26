import { ChevronLeft, ChevronRight, Eye, Pencil, Search, UserCheck, UserX } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatIntake } from '../../../shared/intakes';
import { findProgramme } from '../../../shared/programmes';
import type { AdminUserRow } from '../../../shared/types';
import { UserAvatar } from '../UserAvatar';

const PAGE_SIZES = [10, 25, 50, 100];

export const STUDENT_STATUS = {
  active: { label: 'Active', style: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' },
  invited: { label: 'Default password', style: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300' },
  disabled: { label: 'Disabled', style: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300' },
} as const;

export function studentStatus(u: AdminUserRow) {
  if (u.status === 'active' && u.mustChangePassword) return STUDENT_STATUS.invited;
  return STUDENT_STATUS[u.status];
}

const classOf = (u: AdminUserRow) => [u.programmeCode, u.yearOfStudy].filter(Boolean).join(' · ') || '—';

/** Page numbers to show: the first, the last and the ones around the current page, with "…" between. */
function pageNumbers(current: number, total: number): Array<number | '…'> {
  const wanted = [...new Set([1, total, current - 1, current, current + 1])].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  const out: Array<number | '…'> = [];
  wanted.forEach((n, i) => {
    if (i > 0 && n - wanted[i - 1]! > 1) out.push('…');
    out.push(n);
  });
  return out;
}

const actionBase = 'inline-flex items-center justify-center w-9 h-9 rounded-lg transition-colors';

function Actions({ u, onView, onEdit, onToggle }: { u: AdminUserRow; onView: () => void; onEdit: () => void; onToggle: () => void }) {
  const disabled = u.status === 'disabled';
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={onView} aria-label={`View ${u.displayName}`} title="View" className={`${actionBase} bg-sky-50 text-sky-600 hover:bg-sky-100 dark:bg-sky-950/50 dark:text-sky-300 dark:hover:bg-sky-900/60`}>
        <Eye className="w-4 h-4" />
      </button>
      <button type="button" onClick={onEdit} aria-label={`Edit ${u.displayName}`} title="Edit" className={`${actionBase} bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/60`}>
        <Pencil className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={onToggle}
        aria-label={disabled ? `Enable ${u.displayName}` : `Disable ${u.displayName}`}
        title={disabled ? 'Enable account' : 'Disable account'}
        className={`${actionBase} ${
          disabled
            ? 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/60'
            : 'bg-rose-50 text-rose-600 hover:bg-rose-100 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/60'
        }`}
      >
        {disabled ? <UserCheck className="w-4 h-4" /> : <UserX className="w-4 h-4" />}
      </button>
    </div>
  );
}

/**
 * The students as a table: number, photo, name, registration number, class, intake, status
 * and the view / edit / disable buttons, with "show N entries", a search box and page numbers.
 * On phones each student is a card instead, so nothing scrolls sideways.
 */
export function StudentsTable({
  students,
  query,
  onQuery,
  intakes,
  intake,
  onIntake,
  loading,
  onView,
  onEdit,
  onToggle,
}: {
  students: AdminUserRow[];
  query: string;
  onQuery: (value: string) => void;
  intakes: string[];
  intake: string;
  onIntake: (value: string) => void;
  loading: boolean;
  onView: (u: AdminUserRow) => void;
  onEdit: (u: AdminUserRow) => void;
  onToggle: (u: AdminUserRow) => void;
}) {
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(students.length / pageSize));
  const current = Math.min(page, pages);
  const start = (current - 1) * pageSize;
  const visible = useMemo(() => students.slice(start, start + pageSize), [students, start, pageSize]);
  const from = students.length === 0 ? 0 : start + 1;
  const to = start + visible.length;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-700 dark:text-slate-300">
          <label className="inline-flex items-center gap-2">
            Show
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              aria-label="Entries per page"
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-sm"
            >
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
            entries
          </label>
          {intakes.length > 0 && (
            <select
              value={intake}
              onChange={(e) => {
                onIntake(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by intake"
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-sm"
            >
              <option value="">All intakes</option>
              {intakes.map((i) => (
                <option key={i || 'none'} value={i}>{formatIntake(i || null)}</option>
              ))}
            </select>
          )}
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={query}
            onChange={(e) => {
              onQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search student..."
            aria-label="Search students"
            className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#9E0B1E] dark:focus:ring-rose-400"
          />
        </div>
      </div>

      {loading && students.length === 0 ? (
        <p className="text-center text-xs text-slate-500 py-10">Loading…</p>
      ) : students.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 py-10 text-center text-sm text-slate-500">
          No students match. Use “Add person” to create accounts.
        </p>
      ) : (
        <>
          {/* Tablets and larger: the table */}
          <div className="hidden md:block overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
            <table data-no-stack className="w-full text-sm">
              <thead>
                <tr className="bg-[#9E0B1E] text-white text-left">
                  <th className="px-4 py-3 text-center font-semibold w-12">#</th>
                  <th className="px-3 py-3 font-semibold">Photo</th>
                  <th className="px-3 py-3 font-semibold">Name</th>
                  <th className="px-3 py-3 font-semibold">Reg. number</th>
                  <th className="px-3 py-3 font-semibold">Class</th>
                  <th className="px-3 py-3 font-semibold hidden xl:table-cell">Intake</th>
                  <th className="px-3 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {visible.map((u, i) => {
                  const status = studentStatus(u);
                  return (
                    <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 text-center font-inter tabular-nums text-slate-600 dark:text-slate-300">{start + i + 1}</td>
                      <td className="px-3 py-2.5">
                        <UserAvatar userId={u.id} name={u.displayName} size="lg" />
                      </td>
                      <td className="px-3 py-3 font-medium text-slate-900 dark:text-white">{u.displayName}</td>
                      <td className="px-3 py-3 font-inter text-xs text-slate-700 dark:text-slate-300">{u.regNumber ?? '—'}</td>
                      <td className="px-3 py-3 text-slate-700 dark:text-slate-300" title={findProgramme(u.programmeCode ?? '')?.name}>{classOf(u)}</td>
                      <td className="px-3 py-3 text-xs text-slate-600 dark:text-slate-400 hidden xl:table-cell">{formatIntake(u.intake)}</td>
                      <td className="px-3 py-3">
                        <span className={`inline-block px-3 py-1 rounded-full text-xs font-semibold ${status.style}`}>{status.label}</span>
                      </td>
                      <td className="px-4 py-2.5">
                        <Actions u={u} onView={() => onView(u)} onEdit={() => onEdit(u)} onToggle={() => onToggle(u)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Phones: one card per student */}
          <ul className="md:hidden space-y-2.5">
            {visible.map((u) => {
              const status = studentStatus(u);
              return (
                <li key={u.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                  <div className="flex items-center gap-3">
                    <UserAvatar userId={u.id} name={u.displayName} size="lg" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">{u.displayName}</div>
                      <div className="truncate text-[11px] font-inter text-slate-500">{u.regNumber ?? '—'}</div>
                      <div className="truncate text-[11px] text-slate-500">{classOf(u)}</div>
                    </div>
                  </div>
                  <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <Actions u={u} onView={() => onView(u)} onEdit={() => onEdit(u)} onToggle={() => onToggle(u)} />
                    <span className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold ${status.style}`}>{status.label}</span>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Showing <span className="font-inter font-semibold">{from}</span> to <span className="font-inter font-semibold">{to}</span> of{' '}
              <span className="font-inter font-semibold">{students.length}</span> students
            </p>
            <nav aria-label="Pages" className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPage(current - 1)}
                disabled={current === 1}
                aria-label="Previous page"
                className="grid place-items-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              {pageNumbers(current, pages).map((n, i) =>
                n === '…' ? (
                  <span key={`gap${i}`} className="w-6 text-center text-slate-400">…</span>
                ) : (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setPage(n)}
                    aria-current={n === current ? 'page' : undefined}
                    className={`w-9 h-9 rounded-lg text-sm font-semibold font-inter ${
                      n === current ? 'bg-[#9E0B1E] text-white shadow-sm' : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {n}
                  </button>
                )
              )}
              <button
                type="button"
                onClick={() => setPage(current + 1)}
                disabled={current === pages}
                aria-label="Next page"
                className="grid place-items-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </nav>
          </div>
        </>
      )}
    </div>
  );
}
