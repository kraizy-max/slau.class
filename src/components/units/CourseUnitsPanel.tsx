import { to12h } from '../../../shared/time';
import { BookPlus, ClipboardList, Link2, Link2Off, Pencil, Trash2, UserMinus, UserPlus, Users, Video } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { cleanMeetUrl, WEEK_DAYS, type WeekDay } from '../../../shared/schedule';
import type { CourseUnit, CourseUnitFormOptions, CourseUnitInput, EnrolledStudent, Semester } from '../../../shared/types';
import { useSignedIn } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { useApiData } from '../../lib/useApiData';
import { Dialog, FormError, inputClass, labelClass, primaryButton, secondaryButton, smallButton } from '../ui';
import { UserAvatar } from '../UserAvatar';

/**
 * Administrators: every course unit, with full control (add, edit, assign the lecturer, delete).
 * Lecturers: the units they teach, read-only except for each unit's Google Meet link.
 */
export function CourseUnitsPanel() {
  const { user, settings } = useSignedIn();
  const toast = useToast();
  const isAdmin = user.role === 'admin';
  const options = useApiData<CourseUnitFormOptions>(isAdmin ? '/course-units/form-options' : null);
  const semesters = useApiData<{ semesters: Semester[] }>(isAdmin ? null : '/semesters');
  const semesterList = options.data?.semesters ?? semesters.data?.semesters ?? [];
  const [semesterId, setSemesterId] = useState(settings.activeSemesterId ?? '');
  const [programmeFilter, setProgrammeFilter] = useState('');
  const query = new URLSearchParams();
  if (semesterId) query.set('semesterId', semesterId);
  if (isAdmin && programmeFilter) query.set('programmeCode', programmeFilter);
  const units = useApiData<{ units: CourseUnit[] }>(`/course-units?${query}`);
  const [editing, setEditing] = useState<CourseUnit | 'new' | null>(null);
  const [classList, setClassList] = useState<CourseUnit | null>(null);
  const [meetFor, setMeetFor] = useState<CourseUnit | null>(null);

  async function remove(unit: CourseUnit) {
    if (!window.confirm(`Delete ${unit.code} — ${unit.title}?`)) return;
    try {
      await api.delete(`/course-units/${unit.id}`);
      toast({ title: 'Course unit deleted', message: unit.code, tone: 'info' });
      await units.reload();
    } catch (err) {
      toast({ title: 'Could not delete', message: errorMessage(err), tone: 'warning' });
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Course units</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isAdmin ? 'Add units and assign their lecturers.' : 'The units you teach. Add each unit’s Google Meet link.'}
          </p>
        </div>
        {isAdmin && (
          <button type="button" onClick={() => setEditing('new')} disabled={!options.data} className={primaryButton}>
            <BookPlus className="w-4 h-4" /> Add unit
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <select value={semesterId} onChange={(e) => setSemesterId(e.target.value)} aria-label="Semester" className={`${inputClass} w-auto`}>
          <option value="">All semesters</option>
          {semesterList.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.isActive ? ' (active)' : ''}
            </option>
          ))}
        </select>
        {isAdmin && (
          <select value={programmeFilter} onChange={(e) => setProgrammeFilter(e.target.value)} aria-label="Programme" className={`${inputClass} w-auto max-w-xs`}>
            <option value="">All programmes</option>
            {options.data?.programmes.map((p) => (
              <option key={p.code} value={p.code}>
                {p.code} — {p.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {(units.error || options.error) && <p className="text-sm text-red-700 dark:text-red-300">{units.error || options.error}</p>}

      {/* Phones: one clean card per unit. Larger screens: the table below. */}
      <div className="sm:hidden space-y-3">
        {units.loading && !units.data ? (
          <p className="py-8 text-center text-xs text-slate-500">Loading…</p>
        ) : (units.data?.units.length ?? 0) === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">No course units here yet.</p>
        ) : (
          units.data!.units.map((u) => (
            <UnitCard
              key={u.id}
              unit={u}
              isAdmin={isAdmin}
              onClassList={() => setClassList(u)}
              onMeet={() => setMeetFor(u)}
              onEdit={() => setEditing(u)}
              onDelete={() => void remove(u)}
            />
          ))
        )}
      </div>

      <div className="hidden sm:block bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <th className="px-4 py-3 font-semibold">Unit</th>
              <th className="px-4 py-3 font-semibold">When &amp; where</th>
              <th className="px-4 py-3 font-semibold">Meet</th>
              {isAdmin && <th className="px-4 py-3 font-semibold">Lecturer</th>}
              <th className="px-4 py-3 font-semibold">Students</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {units.loading && !units.data ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">Loading…</td>
              </tr>
            ) : (units.data?.units.length ?? 0) === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">No course units here yet.</td>
              </tr>
            ) : (
              units.data!.units.map((u) => (
                <tr key={u.id} className="align-top">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900 dark:text-white">
                      <span className="font-inter">{u.code}</span> · {u.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {u.programmeCode} · {u.semesterName} · {u.credits} credits
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {u.scheduleDay} <span className="font-inter">{to12h(u.startTime)}–{to12h(u.endTime)}</span>
                    <div className="text-slate-500 dark:text-slate-400">{u.room || 'Online only'}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {u.meetUrl ? (
                      <a href={u.meetUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[#9E0B1E] dark:text-rose-400 hover:underline">
                        <Link2 className="w-3.5 h-3.5" /> Link set
                      </a>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                        <Link2Off className="w-3.5 h-3.5" /> Not added
                      </span>
                    )}
                  </td>
                  {isAdmin && <td className="px-4 py-3 text-xs">{u.lecturerName}</td>}
                  <td className="px-4 py-3 font-inter text-xs">{u.enrolledCount}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1.5 flex-wrap">
                      <button type="button" onClick={() => setClassList(u)} className={smallButton}>
                        <Users className="w-3 h-3" /> Class list
                      </button>
                      {!u.canEdit && u.canEditMeetLink && (
                        <button type="button" onClick={() => setMeetFor(u)} className={smallButton}>
                          <Video className="w-3 h-3" /> {u.meetUrl ? 'Change Meet link' : 'Set Meet link'}
                        </button>
                      )}
                      {u.canEdit && (
                        <button type="button" onClick={() => setEditing(u)} className={smallButton}>
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                      )}
                      {u.canEdit && u.enrolledCount === 0 && (
                        <button type="button" onClick={() => void remove(u)} className={`${smallButton} text-red-600 dark:text-red-400`}>
                          <Trash2 className="w-3 h-3" /> Delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {editing && options.data && (
        <UnitDialog
          unit={editing === 'new' ? null : editing}
          options={options.data}
          isAdmin={isAdmin}
          defaultSemesterId={semesterId || settings.activeSemesterId || ''}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await units.reload();
          }}
        />
      )}
      {meetFor && (
        <MeetLinkDialog
          unit={meetFor}
          onClose={() => setMeetFor(null)}
          onSaved={async () => {
            setMeetFor(null);
            await units.reload();
          }}
        />
      )}
      {classList && <ClassListDialog unit={classList} isAdmin={isAdmin} onClose={() => setClassList(null)} onChanged={() => void units.reload()} />}
    </section>
  );
}

const iconButton =
  'inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors';

/** One course unit on a phone: what it is, when it meets, and the few things you can do with it. */
function UnitCard({
  unit: u,
  isAdmin,
  onClassList,
  onMeet,
  onEdit,
  onDelete,
}: {
  unit: CourseUnit;
  isAdmin: boolean;
  onClassList: () => void;
  onMeet: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const canSetMeet = !u.canEdit && u.canEditMeetLink;
  return (
    <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-inter text-xs font-semibold tracking-wide text-[#9E0B1E] dark:text-rose-400">{u.code}</span>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          {isAdmin ? `${u.programmeCode} · ` : ''}
          {u.credits} cr
        </span>
      </div>
      <h3 className="mt-0.5 text-[15px] font-semibold leading-snug text-slate-900 dark:text-white">{u.title}</h3>
      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
        {u.scheduleDay.slice(0, 3)} <span className="font-inter">{to12h(u.startTime)}–{to12h(u.endTime)}</span> · {u.room || 'Online'}
      </p>
      {isAdmin && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">{u.lecturerName}</p>}

      <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 text-xs min-w-0">
          <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300" title="Students">
            <Users className="w-3.5 h-3.5" /> <span className="font-inter">{u.enrolledCount}</span>
          </span>
          {u.meetUrl ? (
            <a href={u.meetUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
              <Video className="w-3.5 h-3.5" /> Meet
            </a>
          ) : (
            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
              <Link2Off className="w-3.5 h-3.5" /> No link
            </span>
          )}
        </div>
        <div className="flex gap-1.5 shrink-0">
          <button type="button" onClick={onClassList} className={iconButton} aria-label="Class list" title="Class list">
            <ClipboardList className="w-4 h-4" />
          </button>
          {canSetMeet && (
            <button type="button" onClick={onMeet} className={iconButton} aria-label={u.meetUrl ? 'Change Meet link' : 'Add Meet link'} title={u.meetUrl ? 'Change Meet link' : 'Add Meet link'}>
              <Link2 className="w-4 h-4" />
            </button>
          )}
          {u.canEdit && (
            <button type="button" onClick={onEdit} className={iconButton} aria-label="Edit" title="Edit">
              <Pencil className="w-4 h-4" />
            </button>
          )}
          {u.canEdit && u.enrolledCount === 0 && (
            <button type="button" onClick={onDelete} className={`${iconButton} text-red-600 dark:text-red-400`} aria-label="Delete" title="Delete">
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function UnitDialog({
  unit,
  options,
  isAdmin,
  defaultSemesterId,
  onClose,
  onSaved,
}: {
  unit: CourseUnit | null;
  options: CourseUnitFormOptions;
  isAdmin: boolean;
  defaultSemesterId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<CourseUnitInput>(() => ({
    code: unit?.code ?? '',
    title: unit?.title ?? '',
    programmeCode: unit?.programmeCode ?? (options.programmes.length === 1 ? options.programmes[0].code : ''),
    semesterId: unit?.semesterId ?? defaultSemesterId,
    credits: unit?.credits ?? 3,
    scheduleDay: unit?.scheduleDay ?? 'Monday',
    startTime: unit?.startTime ?? '09:00',
    endTime: unit?.endTime ?? '12:00',
    room: unit?.room ?? '',
    meetUrl: unit?.meetUrl ?? '',
    lecturerId: unit?.lecturerId ?? '',
  }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const meetProblem = form.meetUrl.trim() !== '' && !cleanMeetUrl(form.meetUrl);
  const locked = Boolean(unit && unit.enrolledCount > 0);

  function set<K extends keyof CourseUnitInput>(key: K, value: CourseUnitInput[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (meetProblem) return setError('The Meet link must start with https://meet.google.com/.');
    setSaving(true);
    const body = { ...form, credits: Number(form.credits), lecturerId: isAdmin ? form.lecturerId : undefined };
    try {
      if (unit) await api.patch(`/course-units/${unit.id}`, body);
      else await api.post('/course-units', body);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog title={unit ? `Edit ${unit.code}` : 'Add a course unit'} onClose={onClose} wide>
      <form onSubmit={handleSubmit} noValidate className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className={labelClass} htmlFor="u-code">Code</label>
            <input id="u-code" value={form.code} onChange={(e) => set('code', e.target.value)} placeholder="BAIT1101" className={`${inputClass} font-inter uppercase`} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="u-title">Title</label>
            <input id="u-title" value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Software Engineering" className={inputClass} />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="u-programme">Programme</label>
            <select id="u-programme" value={form.programmeCode} disabled={locked} onChange={(e) => set('programmeCode', e.target.value)} className={inputClass}>
              <option value="">Choose…</option>
              {options.programmes.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="u-credits">Credits</label>
            <input id="u-credits" type="number" min={0.5} max={15} step={0.5} value={form.credits} onChange={(e) => set('credits', Number(e.target.value))} className={`${inputClass} font-inter`} />
          </div>
        </div>
        <div>
          <label className={labelClass} htmlFor="u-semester">Semester</label>
          <select id="u-semester" value={form.semesterId} disabled={locked} onChange={(e) => set('semesterId', e.target.value)} className={inputClass}>
            <option value="">Choose…</option>
            {options.semesters.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.isActive ? ' (active)' : ''}
              </option>
            ))}
          </select>
          {locked && <p className="text-[11px] text-slate-500 mt-1">Students are registered, so the programme and semester are fixed.</p>}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className={labelClass} htmlFor="u-day">Day</label>
            <select id="u-day" value={form.scheduleDay} onChange={(e) => set('scheduleDay', e.target.value as WeekDay)} className={inputClass}>
              {WEEK_DAYS.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="u-start">Starts</label>
            <input id="u-start" type="time" value={form.startTime} onChange={(e) => set('startTime', e.target.value)} className={`${inputClass} font-inter`} />
          </div>
          <div>
            <label className={labelClass} htmlFor="u-end">Ends</label>
            <input id="u-end" type="time" value={form.endTime} onChange={(e) => set('endTime', e.target.value)} className={`${inputClass} font-inter`} />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="u-room">Room (physical classes)</label>
            <input id="u-room" value={form.room} onChange={(e) => set('room', e.target.value)} placeholder="Lab 3, or leave empty if online only" className={inputClass} />
          </div>
          <div>
            <label className={labelClass} htmlFor="u-meet">Google Meet link</label>
            <input
              id="u-meet"
              type="url"
              value={form.meetUrl}
              onChange={(e) => set('meetUrl', e.target.value)}
              placeholder="https://meet.google.com/abc-defg-hij"
              aria-invalid={meetProblem}
              className={`${inputClass} font-inter ${meetProblem ? 'border-red-400 dark:border-red-700' : ''}`}
            />
            <p className={`text-[11px] mt-1 ${meetProblem ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}`}>
              {meetProblem ? 'Must be a link like https://meet.google.com/abc-defg-hij.' : 'Registered students see a Join Meet button during lecture hours.'}
            </p>
          </div>
        </div>
        {isAdmin && (
          <div>
            <label className={labelClass} htmlFor="u-lecturer">Lecturer</label>
            <select id="u-lecturer" value={form.lecturerId} onChange={(e) => set('lecturerId', e.target.value)} className={inputClass}>
              <option value="">Choose…</option>
              {options.lecturers.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.displayName}
                  {l.email ? ` (${l.email})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}
        <FormError message={error} />
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryButton}>{saving ? 'Saving…' : unit ? 'Save changes' : 'Add unit'}</button>
        </div>
      </form>
    </Dialog>
  );
}

function ClassListDialog({ unit, isAdmin, onClose, onChanged }: { unit: CourseUnit; isAdmin: boolean; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const { data, error, loading, reload } = useApiData<{ students: EnrolledStudent[] }>(`/course-units/${unit.id}/students`);
  const [regNumber, setRegNumber] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');
  const students = useMemo(() => data?.students ?? [], [data]);

  useEffect(() => setAddError(''), [regNumber]);

  async function add(e: FormEvent) {
    e.preventDefault();
    setAdding(true);
    try {
      await api.post(`/course-units/${unit.id}/students`, { regNumber });
      setRegNumber('');
      await reload();
      onChanged();
    } catch (err) {
      setAddError(errorMessage(err));
    } finally {
      setAdding(false);
    }
  }

  async function removeStudent(s: EnrolledStudent) {
    if (!window.confirm(`Remove ${s.displayName} from ${unit.code}?`)) return;
    try {
      await api.delete(`/course-units/${unit.id}/students/${s.id}`);
      await reload();
      onChanged();
    } catch (err) {
      toast({ title: 'Could not remove', message: errorMessage(err), tone: 'warning' });
    }
  }

  return (
    <Dialog title={`${unit.code} class list (${students.length})`} onClose={onClose} wide>
      <div className="space-y-4">
        {isAdmin && (
          <form onSubmit={add} className="flex flex-wrap items-start gap-2">
            <input
              value={regNumber}
              onChange={(e) => setRegNumber(e.target.value)}
              placeholder="Registration number, e.g. BAIT/2025/001"
              aria-label="Registration number to add"
              className={`${inputClass} flex-1 min-w-[220px] font-inter`}
            />
            <button type="submit" disabled={adding || !regNumber.trim()} className={primaryButton}>
              <UserPlus className="w-4 h-4" /> Add student
            </button>
            <div className="w-full">
              <FormError message={addError} />
            </div>
          </form>
        )}
        {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        {loading && !data ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : students.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">No students are registered for this unit yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[50vh] overflow-y-auto">
            {students.map((s) => (
              <li key={s.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0 flex items-center gap-3">
                  <UserAvatar userId={s.id} name={s.displayName} size="lg" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-white truncate">{s.displayName}</div>
                    <div className="text-xs font-inter text-slate-500 dark:text-slate-400 truncate">{s.regNumber ?? s.email}</div>
                  </div>
                </div>
                {isAdmin && (
                  <button type="button" onClick={() => void removeStudent(s)} className={`${smallButton} text-red-600 dark:text-red-400`}>
                    <UserMinus className="w-3 h-3" /> Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

/** The one change a lecturer can make to a unit. */
function MeetLinkDialog({ unit, onClose, onSaved }: { unit: CourseUnit; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [link, setLink] = useState(unit.meetUrl ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const problem = link.trim() !== '' && !cleanMeetUrl(link);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (problem) return setError('The Meet link must start with https://meet.google.com/.');
    setSaving(true);
    try {
      await api.put(`/course-units/${unit.id}/meet-link`, { meetUrl: link.trim() });
      toast({ title: link.trim() ? 'Meet link saved' : 'Meet link removed', message: unit.code, tone: 'success' });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog title={`Google Meet link · ${unit.code}`} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="space-y-3">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {unit.title} · {unit.scheduleDay} <span className="font-inter">{to12h(unit.startTime)}–{to12h(unit.endTime)}</span>. Registered students see a Join Meet button
          during lecture hours.
        </p>
        <div>
          <label className={labelClass} htmlFor="meet-link">Google Meet link</label>
          <input
            id="meet-link"
            type="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://meet.google.com/abc-defg-hij"
            aria-invalid={problem}
            className={`${inputClass} font-inter ${problem ? 'border-red-400 dark:border-red-700' : ''}`}
          />
          <p className="text-[11px] text-slate-500 mt-1">Leave empty to remove the link. Other unit details are managed by the administration.</p>
        </div>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryButton}>{saving ? 'Saving…' : 'Save link'}</button>
        </div>
      </form>
    </Dialog>
  );
}
