import { to12h } from '../../../shared/time';
import { CheckCheck, FileUp, History, Save } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { attended, ATTENDANCE_LABEL, ATTENDANCE_STATUSES, SOURCE_LABEL, type AttendanceSource, type AttendanceStatus } from '../../../shared/academics';
import { dateThisWeek, kampalaToday, type WeekDay } from '../../../shared/schedule';
import type { AttendanceEntryInput, AttendanceRecordView, ClassSessionSummary, CourseUnit, Register } from '../../../shared/types';
import { matchParticipants, parseMeetReport, type MeetParticipant } from '../../../shared/meetReport';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { useApiData } from '../../lib/useApiData';
import { AttendanceHeatMap, overallRate } from '../charts/AttendanceCharts';
import { Dialog, inputClass, labelClass, primaryButton, secondaryButton, smallButton } from '../ui';
import { UnitPicker, useStaffUnits } from './UnitPicker';
import { UserAvatar } from '../UserAvatar';

interface Draft {
  status: AttendanceStatus | null;
  source: AttendanceSource;
  meetMinutes: number | null;
  meetName: string | null;
  note: string;
}

/** The most recent class day for the unit, today included. */
function latestClassDate(day: WeekDay): string {
  const thisWeek = dateThisWeek(day);
  const today = kampalaToday().isoDate;
  if (thisWeek <= today) return thisWeek;
  return new Date(Date.parse(`${thisWeek}T00:00:00Z`) - 7 * 86400_000).toISOString().slice(0, 10);
}

export function AttendancePanel() {
  const units = useStaffUnits();
  const [unitId, setUnitId] = useState('');
  const unit = units.data?.units.find((u) => u.id === unitId) ?? null;

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">Attendance</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          For online classes, import the Google Meet attendance report to pre-fill the register; for physical classes, mark it by hand. Review, then save.
        </p>
      </div>
      {units.error && <p className="text-sm text-red-700 dark:text-red-300">{units.error}</p>}
      {units.data && <UnitPicker units={units.data.units} value={unitId} onChange={setUnitId} />}
      {unit && <UnitAttendance key={unit.id} unit={unit} />}
    </section>
  );
}

function UnitAttendance({ unit }: { unit: CourseUnit }) {
  const [date, setDate] = useState(() => latestClassDate(unit.scheduleDay));
  const [version, setVersion] = useState(0);
  const sessions = useApiData<{ sessions: ClassSessionSummary[] }>(`/course-units/${unit.id}/sessions?v=${version}`);
  const records = useApiData<{ records: AttendanceRecordView[] }>(`/course-units/${unit.id}/attendance?v=${version}`);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className={labelClass} htmlFor="att-date">Class date</label>
          <input id="att-date" type="date" max={kampalaToday().isoDate} value={date} onChange={(e) => setDate(e.target.value)} className={`${inputClass} w-auto`} />
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 pb-2">
          Scheduled: {unit.scheduleDay} <span className="font-inter">{to12h(unit.startTime)}–{to12h(unit.endTime)}</span>
        </p>
      </div>
      {date && <RegisterEditor key={`${date}-${version}`} unit={unit} date={date} onSaved={() => setVersion((v) => v + 1)} />}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">Sessions held</h3>
          {(sessions.data?.sessions.length ?? 0) === 0 ? (
            <p className="text-xs text-slate-500">No registers saved for this unit yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
              {sessions.data!.sessions.map((s) => (
                <li key={s.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <button type="button" onClick={() => setDate(s.sessionDate)} className="font-inter font-semibold text-[#9E0B1E] dark:text-rose-400 hover:underline">
                    {s.sessionDate}
                  </button>
                  <span className="text-slate-500">Week {s.weekNumber}</span>
                  <span className="font-inter">{s.presentCount}/{s.totalCount} present</span>
                  <span className="text-slate-500">{SOURCE_LABEL[s.source]} · {s.savedByName ?? '—'}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">Class heat map</h3>
          <AttendanceHeatMap records={records.data?.records ?? []} />
        </div>
      </div>
      <StudentHistories records={records.data?.records ?? []} />
    </div>
  );
}

function RegisterEditor({ unit, date, onSaved }: { unit: CourseUnit; date: string; onSaved: () => void }) {
  const toast = useToast();
  const register = useApiData<Register>(`/course-units/${unit.id}/register/${date}`);
  const [drafts, setDrafts] = useState<Map<string, Draft>>(new Map());
  const [unmatched, setUnmatched] = useState<MeetParticipant[]>([]);
  const [importedAt, setImportedAt] = useState<string | null>(null);
  const [importInfo, setImportInfo] = useState('');
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!register.data) return;
    setDrafts(
      new Map(
        register.data.rows.map((r) => [
          r.studentId,
          { status: r.status, source: r.source ?? 'manual', meetMinutes: r.meetMinutes, meetName: r.meetName, note: r.note ?? '' },
        ])
      )
    );
  }, [register.data]);

  const rows = register.data?.rows ?? [];
  const minimum = register.data?.meetMinimumMinutes ?? 0;
  const unmarked = rows.filter((r) => !drafts.get(r.studentId)?.status).length;
  const presentCount = rows.filter((r) => {
    const s = drafts.get(r.studentId)?.status;
    return s && attended(s);
  }).length;

  function update(studentId: string, patch: Partial<Draft>) {
    setDrafts((prev) => {
      const next = new Map(prev);
      next.set(studentId, { ...(prev.get(studentId) as Draft), ...patch });
      return next;
    });
  }

  function applyMeet(studentId: string, p: MeetParticipant) {
    update(studentId, { status: p.minutes >= minimum ? 'present' : 'absent', source: 'meet_report', meetMinutes: p.minutes, meetName: p.name });
  }

  async function importCsv(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { participants } = parseMeetReport(await file.text());
      const { matches, unmatched: left } = matchParticipants(
        participants,
        rows.map((r) => ({ id: r.studentId, displayName: r.displayName, email: r.email }))
      );
      const matchedIds = new Set(matches.map((m) => m.studentId));
      setDrafts((prev) => {
        const next = new Map(prev);
        for (const r of rows) {
          const match = matches.find((m) => m.studentId === r.studentId);
          next.set(
            r.studentId,
            match
              ? {
                  ...(prev.get(r.studentId) as Draft),
                  status: match.participant.minutes >= minimum ? 'present' : 'absent',
                  source: 'meet_report',
                  meetMinutes: match.participant.minutes,
                  meetName: match.participant.name,
                }
              : { ...(prev.get(r.studentId) as Draft), status: 'absent', source: 'meet_report', meetMinutes: 0, meetName: null }
          );
        }
        return next;
      });
      setUnmatched(left);
      setImportedAt(new Date().toISOString());
      setImportInfo(
        `${participants.length} people in the report: ${matchedIds.size} matched to students, ${left.length} not matched. ` +
          `Students with at least ${minimum} minutes are marked present; everyone else absent. Check the register, then save.`
      );
    } catch (err) {
      toast({ title: 'Could not read the file', message: errorMessage(err), tone: 'warning' });
    }
  }

  async function save() {
    setSaving(true);
    const entries: AttendanceEntryInput[] = rows.map((r) => {
      const d = drafts.get(r.studentId)!;
      return { studentId: r.studentId, status: d.status!, source: d.source, meetMinutes: d.meetMinutes, meetName: d.meetName, note: d.note || undefined };
    });
    try {
      const res = await api.put<{ presentCount: number; total: number; absenceSummaries: number }>(`/course-units/${unit.id}/register/${date}`, {
        meetImportedAt: importedAt,
        entries,
      });
      toast({
        title: 'Attendance saved',
        message: `${res.presentCount} of ${res.total} attended.${res.absenceSummaries ? ` ${res.absenceSummaries} missed-class summary(ies) sent.` : ''}`,
        tone: 'success',
      });
      onSaved();
    } catch (err) {
      toast({ title: 'Could not save attendance', message: errorMessage(err), tone: 'warning' });
      setSaving(false);
    }
  }

  if (register.error) return <p className="text-sm text-red-700 dark:text-red-300">{register.error}</p>;
  if (!register.data) return <p className="text-sm text-slate-500">Loading register…</p>;

  const reg = register.data;
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Register · {reg.sessionDate} · Week {reg.weekNumber}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {reg.session
              ? `Saved ${new Date(reg.session.savedAt).toLocaleString('en-UG', { dateStyle: 'medium', timeStyle: 'short', hour12: true })} by ${reg.session.savedByName ?? '—'} (${SOURCE_LABEL[reg.session.source]}).`
              : 'Not saved yet.'}{' '}
            Meet minimum: <span className="font-inter">{minimum}</span> minutes.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={(e) => void importCsv(e)} className="hidden" />
          <button type="button" onClick={() => fileRef.current?.click()} disabled={!rows.length} className={secondaryButton}>
            <FileUp className="w-4 h-4" /> Import Google Meet attendance report (CSV)
          </button>
          <button
            type="button"
            disabled={!rows.length}
            onClick={() => rows.forEach((r) => update(r.studentId, { status: 'present', source: 'manual', meetMinutes: null, meetName: null }))}
            className={secondaryButton}
          >
            <CheckCheck className="w-4 h-4" /> Mark all present
          </button>
        </div>
      </div>

      {importInfo && <p className="text-xs text-sky-800 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 rounded-xl px-3 py-2">{importInfo}</p>}

      {unmatched.length > 0 && (
        <div className="border border-amber-200 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-950/20 rounded-xl p-3">
          <h4 className="text-xs font-semibold text-amber-900 dark:text-amber-300 mb-2">Not matched to a student ({unmatched.length})</h4>
          <ul className="space-y-1.5">
            {unmatched.map((p) => (
              <li key={`${p.name}|${p.email ?? ''}`} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium min-w-[10rem]">{p.name}</span>
                <span className="text-slate-500 font-inter">{p.email ?? 'no email'} · {p.minutes} min</span>
                <select
                  defaultValue=""
                  aria-label={`Match ${p.name} to a student`}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    applyMeet(e.target.value, p);
                    setUnmatched((list) => list.filter((x) => x !== p));
                  }}
                  className={`${inputClass} w-auto py-1 text-xs`}
                >
                  <option value="">Match to a student…</option>
                  {rows.map((r) => (
                    <option key={r.studentId} value={r.studentId}>
                      {r.displayName} ({r.regNumber})
                    </option>
                  ))}
                </select>
                <button type="button" onClick={() => setUnmatched((list) => list.filter((x) => x !== p))} className="text-slate-500 hover:underline">
                  Not a student
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">No students are registered for this unit.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 pr-3 font-semibold">Student</th>
                <th className="py-2 pr-3 font-semibold">In Meet</th>
                <th className="py-2 pr-3 font-semibold">Status</th>
                <th className="py-2 pr-3 font-semibold">Source</th>
                <th className="py-2 font-semibold">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((r) => {
                const d = drafts.get(r.studentId);
                if (!d) return null;
                return (
                  <tr key={r.studentId}>
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-2.5">
                        <UserAvatar userId={r.studentId} name={r.displayName} size="md" />
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-white">{r.displayName}</div>
                          <div className="text-[11px] font-inter text-slate-500">{r.regNumber}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2 pr-3 text-xs font-inter">
                      {d.meetMinutes !== null ? (
                        <span className={d.meetMinutes >= minimum ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                          {d.meetMinutes} min
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      <select
                        value={d.status ?? ''}
                        aria-label={`Status for ${r.displayName}`}
                        onChange={(e) => update(r.studentId, { status: e.target.value as AttendanceStatus, source: 'manual' })}
                        className={`${inputClass} w-auto py-1 ${d.status ? '' : 'border-amber-400'}`}
                      >
                        <option value="" disabled>Choose…</option>
                        {ATTENDANCE_STATUSES.map((s) => (
                          <option key={s} value={s}>{ATTENDANCE_LABEL[s]}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 pr-3 text-xs">{SOURCE_LABEL[d.source]}</td>
                    <td className="py-2">
                      <input value={d.note} onChange={(e) => update(r.studentId, { note: e.target.value })} maxLength={300} aria-label={`Note for ${r.displayName}`} className={`${inputClass} py-1 text-xs min-w-[10rem]`} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-xs text-slate-500">
            {presentCount} of {rows.length} attending{unmarked ? ` · ${unmarked} not marked yet` : ''}. Students marked absent receive a missed-class summary.
          </span>
          <button type="button" onClick={() => void save()} disabled={saving || unmarked > 0} className={primaryButton}>
            <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save register'}
          </button>
        </div>
      )}
    </div>
  );
}

function StudentHistories({ records }: { records: AttendanceRecordView[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const students = useMemo(() => {
    const map = new Map<string, AttendanceRecordView[]>();
    for (const r of records) map.set(r.studentId, [...(map.get(r.studentId) ?? []), r]);
    return [...map.entries()].sort((a, b) => a[1][0].studentName.localeCompare(b[1][0].studentName));
  }, [records]);
  if (!students.length) return null;
  const openList = students.find(([id]) => id === open)?.[1] ?? [];

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">Per-student attendance</h3>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {students.map(([studentId, list]) => {
          const rate = overallRate(list) ?? 0;
          return (
            <li key={studentId} className="py-2 grid grid-cols-[1fr_auto_auto_auto] items-center gap-3 text-xs">
              <span className="min-w-0 truncate">
                <span className="font-medium text-slate-900 dark:text-white">{list[0].studentName}</span>{' '}
                <span className="font-inter text-slate-500">{list[0].regNumber}</span>
              </span>
              <span className={`font-inter font-semibold ${rate < 50 ? 'text-red-600' : rate < 80 ? 'text-amber-700' : 'text-emerald-700'}`}>{rate}%</span>
              <span className="text-slate-500 hidden sm:inline">
                {list.length} classes · {list.filter((r) => r.source === 'meet_report').length} from Meet
              </span>
              <button type="button" onClick={() => setOpen(studentId)} className={smallButton}>
                <History className="w-3 h-3" /> History
              </button>
            </li>
          );
        })}
      </ul>
      {open && (
        <Dialog title={`Attendance history · ${openList[0]?.studentName ?? ''}`} onClose={() => setOpen(null)}>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {openList
              .slice()
              .reverse()
              .map((r) => (
                <li key={r.sessionId} className="py-2 grid grid-cols-3 gap-3">
                  <span className="font-inter">{r.sessionDate} · W{r.weekNumber}</span>
                  <span className="font-semibold">{ATTENDANCE_LABEL[r.status]}</span>
                  <span className="text-slate-500 text-right">
                    {SOURCE_LABEL[r.source]}
                    {r.meetMinutes !== null ? ` · ${r.meetMinutes} min` : ''}
                  </span>
                </li>
              ))}
          </ul>
        </Dialog>
      )}
    </div>
  );
}
