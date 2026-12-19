import { to12h } from '../../../shared/time';
import { BookOpen, CheckCircle2, ChevronDown, ChevronRight, Lock, MessageSquare, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { findProgramme } from '../../../shared/programmes';
import { dateThisWeek, lectureStatus, semesterAcceptsChanges } from '../../../shared/schedule';
import type { CourseUnit, MaterialView, Semester } from '../../../shared/types';
import { useSignedIn } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { useApiData } from '../../lib/useApiData';
import { UnitDocumentsList } from '../documents/Documents';
import { ModuleCard } from './ModuleCard';

const STATUS_LABEL: Record<Semester['status'], string> = {
  open: 'Open for registration',
  unscheduled: 'Open for registration',
  upcoming: 'Opens soon',
  closed: 'Ended',
};

/** Overview: this week's lectures for the modules registered in the active semester. */
export function StudentOverview({ onOpenModules, onOpenDocuments }: { onOpenModules: () => void; onOpenDocuments: () => void }) {
  const { user, settings } = useSignedIn();
  const { data, error, loading } = useApiData<{ units: CourseUnit[] }>('/course-units');
  const materials = useApiData<{ materials: MaterialView[] }>('/materials');
  const programme = findProgramme(user.programmeCode);

  const thisSemester = useMemo(
    () =>
      (data?.units ?? [])
        .filter((u) => u.enrolled && u.semesterId === settings.activeSemesterId)
        .sort((a, b) => a.scheduleDay.localeCompare(b.scheduleDay) || a.startTime.localeCompare(b.startTime)),
    [data, settings.activeSemesterId]
  );
  const credits = thisSemester.reduce((sum, u) => sum + u.credits, 0);

  // Only lectures still to come (or on now) are shown. Ended ones disappear, and the
  // list refills by itself when the new week starts on Monday (Kampala time).
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const upcoming = useMemo(
    () => thisSemester.filter((u) => lectureStatus(u.scheduleDay, u.startTime, u.endTime, now).label !== 'Expired'),
    [thisSemester, now]
  );
  const nextWeekStart = useMemo(() => new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000), [now]);

  return (
    <div className="space-y-5">
      <div className="rounded-2xl overflow-hidden bg-slau-gradient text-white px-5 py-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="text-xs text-amber-200 font-medium">{settings.activeSemester}</div>
          <h1 className="text-lg sm:text-xl font-bold mt-0.5">Welcome, {user.displayName}</h1>
          <div className="text-xs text-white/85 mt-0.5">
            <span className="font-inter">{user.regNumber}</span> · {programme?.name ?? '—'}
            {user.yearOfStudy ? ` · ${user.yearOfStudy}` : ''}
          </div>
        </div>
        <div className="flex gap-2">
          <div className="rounded-xl bg-white/15 px-3.5 py-2 text-center min-w-[84px]">
            <div className="text-lg font-bold font-inter tabular-nums leading-none">{thisSemester.length}</div>
            <div className="text-[11px] text-white/85 mt-1">Modules</div>
          </div>
          <div className="rounded-xl bg-white/15 px-3.5 py-2 text-center min-w-[84px]">
            <div className="text-lg font-bold font-inter tabular-nums leading-none">{credits}</div>
            <div className="text-[11px] text-white/85 mt-1">Credit units</div>
          </div>
        </div>
      </div>

      <section>
        <div className="mb-2.5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">This week’s lectures</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">Join Zoom unlocks at the scheduled time (Kampala time).</p>
        </div>
        {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        {loading && !data ? (
          <p className="text-sm text-slate-500">Loading your modules…</p>
        ) : thisSemester.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center">
            <BookOpen className="w-6 h-6 mx-auto text-slate-400 mb-2" />
            <p className="text-sm text-slate-600 dark:text-slate-300">You have not registered any modules for {settings.activeSemester} yet.</p>
            <button
              type="button"
              onClick={onOpenModules}
              className="mt-3 px-4 py-2 text-sm font-semibold rounded-xl bg-[#9E0B1E] hover:bg-[#7F0918] text-white"
            >
              Register modules
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {upcoming.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                {upcoming.map((unit) => (
                  <ModuleCard
                    key={unit.id}
                    unit={unit}
                    footer={
                      <UnitDocumentsList
                        materials={(materials.data?.materials ?? []).filter((m) => m.courseUnitId === unit.id)}
                        onOpenAll={onOpenDocuments}
                      />
                    }
                  />
                ))}
              </div>
            ) : (
              <>
                <p className="text-sm text-slate-500 dark:text-slate-400 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-4 py-5 text-center">
                  That’s all the lectures for this week. Next week’s lectures are below and open on their day.
                </p>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">Next week</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                    {thisSemester.map((unit) => (
                      <article key={unit.id} aria-label={`${unit.code} ${unit.title}`} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
                        <div className="text-[11px] font-inter tabular-nums text-slate-500 dark:text-slate-400">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">{unit.code}</span> · {unit.credits} Cr
                        </div>
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-white leading-snug mt-0.5">{unit.title}</h4>
                        <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-inter tabular-nums">
                            {unit.scheduleDay.slice(0, 3)} {dateThisWeek(unit.scheduleDay, nextWeekStart)} · {to12h(unit.startTime)}–{to12h(unit.endTime)}
                          </span>
                          {unit.room ? ` · ${unit.room}` : ''}
                          <div className="truncate">{unit.lecturerName}</div>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

/** Modules: register and drop modules of the student's programme, grouped by semester. */
export function StudentModules({ onRequestChange }: { onRequestChange: (draft: string) => void }) {
  const { user } = useSignedIn();
  const toast = useToast();
  const units = useApiData<{ units: CourseUnit[] }>('/course-units');
  const semesters = useApiData<{ semesters: Semester[] }>('/semesters');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const programme = findProgramme(user.programmeCode);

  const groups = useMemo(() => {
    const bySemester = new Map<string, CourseUnit[]>();
    for (const unit of units.data?.units ?? []) {
      const list = bySemester.get(unit.semesterId) ?? [];
      list.push(unit);
      bySemester.set(unit.semesterId, list);
    }
    // Every semester with modules, plus the active one even if it has none yet; active first.
    return (semesters.data?.semesters ?? [])
      .filter((s) => bySemester.has(s.id) || s.isActive)
      .sort((a, b) => Number(b.isActive) - Number(a.isActive))
      .map((s) => ({ semester: s, units: (bySemester.get(s.id) ?? []).sort((a, b) => a.code.localeCompare(b.code)) }));
  }, [units.data, semesters.data]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function register(ids: string[]) {
    setBusy(true);
    try {
      await api.post('/enrollments', { courseUnitIds: ids });
      toast({ title: 'Modules registered', message: `${ids.length} module(s) added to your semester.`, tone: 'success' });
      setSelected(new Set());
      await units.reload();
    } catch (err) {
      toast({ title: 'Could not register', message: errorMessage(err), tone: 'warning' });
    } finally {
      setBusy(false);
    }
  }

  async function drop(unit: CourseUnit) {
    if (!window.confirm(`Drop ${unit.code} — ${unit.title}?`)) return;
    try {
      await api.delete(`/enrollments/${unit.id}`);
      toast({ title: 'Module dropped', message: `${unit.code} removed from your semester.`, tone: 'info' });
      await units.reload();
    } catch (err) {
      toast({ title: 'Could not drop', message: errorMessage(err), tone: 'warning' });
    }
  }

  const loading = (units.loading && !units.data) || (semesters.loading && !semesters.data);

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">Semester modules</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Your account is linked to <span className="font-semibold">{programme ? `${programme.code} — ${programme.name}` : 'your programme'}</span>. Open
          semesters allow registering and dropping modules; ended semesters stay visible as your record.
        </p>
        <button
          type="button"
          onClick={() =>
            onRequestChange(
              `Hello Administration,\n\nMy portal account (${user.regNumber ?? ''}) is assigned to ${programme ? `${programme.code} — ${programme.name}` : 'my current programme'}. I would like to request a change of programme to: `
            )
          }
          className="mt-3 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#9E0B1E]/30 bg-rose-50/70 dark:bg-rose-950/30 text-[#9E0B1E] dark:text-rose-300 hover:bg-rose-100/70"
        >
          <MessageSquare className="w-3.5 h-3.5" /> Request programme change
        </button>
      </div>

      {(units.error || semesters.error) && <p className="text-sm text-red-700 dark:text-red-300">{units.error || semesters.error}</p>}
      {loading && <p className="text-sm text-slate-500">Loading modules…</p>}

      {groups.map(({ semester, units: list }) => {
        const open = semesterAcceptsChanges(semester.status);
        const isCollapsed = collapsed.has(semester.id);
        const unregistered = list.filter((u) => !u.enrolled);
        const chosen = unregistered.filter((u) => selected.has(u.id));
        return (
          <section
            key={semester.id}
            className={`border rounded-2xl overflow-hidden ${
              open ? 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900' : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40'
            }`}
          >
            <button
              type="button"
              onClick={() =>
                setCollapsed((prev) => {
                  const next = new Set(prev);
                  if (next.has(semester.id)) next.delete(semester.id);
                  else next.add(semester.id);
                  return next;
                })
              }
              aria-expanded={!isCollapsed}
              className="w-full px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40"
            >
              <div className="flex items-center gap-2.5">
                {isCollapsed ? <ChevronRight className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">{semester.name}</span>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-medium ${
                        open ? 'text-emerald-700 dark:text-emerald-400' : semester.status === 'upcoming' ? 'text-blue-700 dark:text-blue-400' : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {!open && <Lock className="w-3 h-3" />}
                      {STATUS_LABEL[semester.status]}
                    </span>
                  </div>
                  {semester.startDate && (
                    <div className="text-[11px] font-inter text-slate-500 dark:text-slate-400 mt-0.5">
                      {semester.startDate} to {semester.endDate}
                    </div>
                  )}
                </div>
              </div>
              <div className="text-xs font-inter tabular-nums text-slate-500 dark:text-slate-400">
                {list.length} modules · {list.filter((u) => u.enrolled).length} registered
              </div>
            </button>

            {!isCollapsed && (
              <div className="px-4 pb-4 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
                {semester.status === 'closed' && (
                  <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-lg px-3 py-2">
                    This semester ended on {semester.endDate}. Registration is closed; its modules stay visible for your record.
                  </p>
                )}
                {semester.status === 'upcoming' && (
                  <p className="text-xs text-blue-800 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 rounded-lg px-3 py-2">
                    This semester opens on {semester.startDate}. You can preview its modules; registration unlocks on the start date.
                  </p>
                )}

                {open && unregistered.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
                    <div className="flex items-center gap-3 text-xs">
                      <span className="text-slate-600 dark:text-slate-300">{chosen.length} selected</span>
                      <button
                        type="button"
                        onClick={() =>
                          setSelected((prev) => {
                            const next = new Set(prev);
                            const all = unregistered.every((u) => next.has(u.id));
                            for (const u of unregistered) {
                              if (all) next.delete(u.id);
                              else next.add(u.id);
                            }
                            return next;
                          })
                        }
                        className="font-medium text-[#9E0B1E] dark:text-rose-300 hover:underline"
                      >
                        {unregistered.every((u) => selected.has(u.id)) ? 'Clear selection' : 'Select all'}
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={chosen.length === 0 || busy}
                      onClick={() => void register(chosen.map((u) => u.id))}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#9E0B1E] hover:bg-[#7F0918] text-white disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {busy ? 'Registering…' : `Register selected (${chosen.length})`}
                    </button>
                  </div>
                )}

                {list.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                    No modules have been published for {programme?.code ?? 'your programme'} in {semester.name} yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {list.map((unit) => (
                      <li key={unit.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <label className={`flex items-start gap-3 min-w-0 ${open && !unit.enrolled ? 'cursor-pointer' : ''}`}>
                          {open && !unit.enrolled ? (
                            <input
                              type="checkbox"
                              checked={selected.has(unit.id)}
                              onChange={() => toggle(unit.id)}
                              className="mt-1 w-4 h-4 accent-[#9E0B1E]"
                            />
                          ) : unit.enrolled ? (
                            <CheckCircle2 className="mt-0.5 w-4 h-4 text-emerald-600 shrink-0" />
                          ) : (
                            <Lock className="mt-0.5 w-4 h-4 text-slate-400 shrink-0" />
                          )}
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-slate-900 dark:text-white">
                              <span className="font-inter">{unit.code}</span> · {unit.title}
                            </span>
                            <span className="block text-xs text-slate-500 dark:text-slate-400">
                              {unit.credits} credits · {unit.scheduleDay} <span className="font-inter">{to12h(unit.startTime)}–{to12h(unit.endTime)}</span>
                              {unit.room ? ` · ${unit.room}` : ''} · {unit.lecturerName}
                            </span>
                          </span>
                        </label>
                        {unit.enrolled && (
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Registered</span>
                            {open && (
                              <button
                                type="button"
                                onClick={() => void drop(unit)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="w-3 h-3" /> Drop
                              </button>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
