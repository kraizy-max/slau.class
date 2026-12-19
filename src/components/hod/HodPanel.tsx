import { BookOpen, Building2, CheckCircle2, ChevronLeft, GraduationCap, Lock, Plus, Search, UserMinus, Users } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatIntake } from '../../../shared/intakes';
import { to12h } from '../../../shared/time';
import type { HodStudent, HodStudentModule } from '../../../shared/types';
import { useSignedIn } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { useApiData } from '../../lib/useApiData';

const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');

/** Head of department: find a student of the department and add or drop their modules. */
export function HodPanel() {
  const { user } = useSignedIn();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [selected, setSelected] = useState<HodStudent | null>(null);
  const students = useApiData<{ students: HodStudent[] }>(`/hod/students?q=${encodeURIComponent(debounced)}`);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(t);
  }, [query]);

  const list = students.data?.students ?? [];

  return (
    <section className="space-y-5">
      <div className="rounded-3xl bg-gradient-to-br from-[#9E0B1E] via-[#7F0918] to-[#4A050F] text-white p-5 sm:p-6 shadow-lg shadow-rose-900/10">
        <div className="flex items-center gap-3">
          <span className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center">
            <Building2 className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <p className="text-xs text-rose-100/90">Head of Department</p>
            <h2 className="text-lg sm:text-xl font-bold tracking-tight truncate">{user.hodFaculty}</h2>
          </div>
        </div>
        <p className="mt-3 text-xs sm:text-sm text-rose-100/90 max-w-2xl">
          Students come to you to drop or change a module. Pick a student, then add or drop their modules. They are told by notification when you change something.
        </p>
        <div className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm">
          <Users className="w-4 h-4" />
          <span className="font-bold tabular-nums">{list.length}</span>
          <span className="text-rose-100/90">{debounced ? 'students match' : 'students in your department'}</span>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className={`${selected ? 'hidden lg:block' : ''} space-y-3`}>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or registration number"
              aria-label="Search students"
              className="w-full pl-10 pr-3 py-2.5 text-sm rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#9E0B1E]"
            />
          </div>
          {students.error && <p className="text-sm text-red-700 dark:text-red-300">{students.error}</p>}
          {students.loading && !students.data ? (
            <p className="text-xs text-slate-500 py-6 text-center">Loading…</p>
          ) : list.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 py-8 text-center text-sm text-slate-500">No students found.</p>
          ) : (
            <ul className="space-y-2 lg:max-h-[34rem] lg:overflow-y-auto lg:pr-1">
              {list.map((s) => {
                const active = selected?.id === s.id;
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => setSelected(s)}
                      aria-current={active}
                      className={`w-full text-left flex items-center gap-3 rounded-2xl border p-3 transition ${
                        active
                          ? 'border-[#9E0B1E] bg-rose-50/70 dark:bg-rose-950/30 shadow-sm'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#9E0B1E]/40 hover:shadow-sm'
                      }`}
                    >
                      <span className="w-10 h-10 shrink-0 rounded-2xl bg-gradient-to-br from-[#9E0B1E] to-[#5C0712] text-white text-sm font-bold flex items-center justify-center">
                        {initialsOf(s.displayName)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">{s.displayName}</span>
                        <span className="block truncate text-[11px] font-inter text-slate-500">{s.regNumber}</span>
                        <span className="mt-1 flex flex-wrap gap-1 text-[10px]">
                          {s.programmeCode && <span className="rounded-full bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 px-1.5 py-0.5 font-semibold">{s.programmeCode}</span>}
                          {s.yearOfStudy && <span className="rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-1.5 py-0.5">{s.yearOfStudy}</span>}
                          {s.intake && <span className="rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-1.5 py-0.5">{formatIntake(s.intake)}</span>}
                        </span>
                      </span>
                      <span className="shrink-0 text-center">
                        <span className="block text-base font-bold tabular-nums text-slate-900 dark:text-white leading-none">{s.registeredCount}</span>
                        <span className="text-[10px] text-slate-500">modules</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className={selected ? '' : 'hidden lg:block'}>
          {selected ? (
            <StudentModules
              key={selected.id}
              student={selected}
              onBack={() => setSelected(null)}
              onChanged={() => {
                void students.reload();
              }}
              toast={toast}
            />
          ) : (
            <div className="hidden lg:flex flex-col items-center justify-center rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 py-20 text-center text-slate-500">
              <GraduationCap className="w-8 h-8 mb-2 text-slate-400" />
              <p className="text-sm">Choose a student to see their modules.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function StudentModules({
  student,
  onBack,
  onChanged,
  toast,
}: {
  student: HodStudent;
  onBack: () => void;
  onChanged: () => void;
  toast: ReturnType<typeof useToast>;
}) {
  const [modules, setModules] = useState<HodStudentModule[] | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get<{ modules: HodStudentModule[] }>(`/hod/students/${student.id}/modules`);
      setModules(res.modules);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [student.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const bySemester = useMemo(() => {
    const map = new Map<string, HodStudentModule[]>();
    for (const m of modules ?? []) map.set(m.semesterName, [...(map.get(m.semesterName) ?? []), m]);
    return [...map.entries()];
  }, [modules]);

  async function change(m: HodStudentModule) {
    const verb = m.enrolled ? 'Drop' : 'Add';
    if (m.enrolled && !window.confirm(`Drop ${m.code} — ${m.title} for ${student.displayName}?`)) return;
    setBusyId(m.id);
    try {
      if (m.enrolled) await api.delete(`/hod/students/${student.id}/modules/${m.id}`);
      else await api.post(`/hod/students/${student.id}/modules`, { courseUnitId: m.id });
      toast({ title: m.enrolled ? 'Module dropped' : 'Module added', message: `${m.code} · ${student.displayName}`, tone: m.enrolled ? 'info' : 'success' });
      await load();
      onChanged();
    } catch (err) {
      toast({ title: `Could not ${verb.toLowerCase()} the module`, message: errorMessage(err), tone: 'warning' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
      <div className="flex items-center gap-3 p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40">
        <button type="button" onClick={onBack} aria-label="Back to students" className="lg:hidden p-1.5 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800">
          <ChevronLeft className="w-5 h-5" />
        </button>
        <span className="w-11 h-11 shrink-0 rounded-2xl bg-gradient-to-br from-[#9E0B1E] to-[#5C0712] text-white font-bold flex items-center justify-center">
          {initialsOf(student.displayName)}
        </span>
        <div className="min-w-0">
          <h3 className="truncate text-base font-bold text-slate-900 dark:text-white">{student.displayName}</h3>
          <p className="truncate text-xs font-inter text-slate-500">
            {student.regNumber} · {student.programmeCode}
            {student.yearOfStudy ? ` · ${student.yearOfStudy}` : ''}
          </p>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-5">
        {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        {!modules && !error && <p className="text-xs text-slate-500 text-center py-6">Loading modules…</p>}
        {modules && modules.length === 0 && (
          <p className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 py-8 text-center text-sm text-slate-500">No modules are published for this programme yet.</p>
        )}
        {bySemester.map(([semester, list]) => (
          <div key={semester} className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <BookOpen className="w-4 h-4 text-[#9E0B1E] dark:text-rose-400" />
              {semester}
              <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 tabular-nums text-slate-500">{list.filter((m) => m.enrolled).length}/{list.length}</span>
              <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            </div>
            <ul className="space-y-2">
              {list.map((m) => (
                <li
                  key={m.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3 ${
                    m.enrolled ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20' : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="min-w-0 flex items-start gap-2.5">
                    {m.enrolled ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" /> : <span className="w-4 h-4 mt-0.5 shrink-0 rounded-full border-2 border-slate-300 dark:border-slate-600" />}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        <span className="font-inter">{m.code}</span> · {m.title}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {m.credits} credits · {m.scheduleDay.slice(0, 3)} <span className="font-inter">{to12h(m.startTime)}–{to12h(m.endTime)}</span> · {m.lecturerName}
                      </p>
                    </div>
                  </div>
                  {!m.canChange ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                      <Lock className="w-3 h-3" /> Semester ended
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === m.id}
                      onClick={() => void change(m)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg disabled:opacity-50 ${
                        m.enrolled
                          ? 'border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
                          : 'bg-[#9E0B1E] hover:bg-[#7F0918] text-white'
                      }`}
                    >
                      {m.enrolled ? <UserMinus className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      {busyId === m.id ? 'Saving…' : m.enrolled ? 'Drop' : 'Add'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
