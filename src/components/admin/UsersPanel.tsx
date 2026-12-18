import { to12h } from '../../../shared/time';
import { KeyRound, Pencil, Search, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { findProgramme } from '../../../shared/programmes';
import type { AdminUserRow, CourseUnit, Role } from '../../../shared/types';
import { useSignedIn } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { useApiData } from '../../lib/useApiData';
import { Dialog, inputClass, labelClass, smallButton } from '../ui';
import { CredentialsDialog } from './CredentialsDialog';

const ROLE_LABEL: Record<Role, string> = { student: 'Student', lecturer: 'Lecturer', admin: 'Administrator', bursar: 'Bursar' };
const STATUS_STYLE = {
  active: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  invited: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  disabled: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
} as const;
const ROLE_BADGE: Record<Role, string> = {
  student: 'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900',
  lecturer: 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:ring-violet-900',
  admin: 'bg-rose-50 text-[#9E0B1E] ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900',
  bursar: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900',
};
const ROLE_TABS: Array<{ value: '' | Role; label: string }> = [
  { value: '', label: 'Everyone' },
  { value: 'student', label: 'Students' },
  { value: 'lecturer', label: 'Lecturers' },
  { value: 'bursar', label: 'Bursars' },
  { value: 'admin', label: 'Admins' },
];
const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
const STATUS_LABEL = { active: 'Active', invited: 'Invited', disabled: 'Disabled' } as const;

const input = inputClass;
const label = labelClass;

interface CredentialsToShow {
  title: string;
  name: string;
  signInWith: string;
  password: string;
}

export function UsersPanel() {
  const { user: me } = useSignedIn();
  const toast = useToast();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState<'' | Role>('');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<AdminUserRow | null>(null);
  const [credentials, setCredentials] = useState<CredentialsToShow | null>(null);

  const [counts, setCounts] = useState<Record<string, number>>({});
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (roleFilter) params.set('role', roleFilter);
      if (query.trim()) params.set('q', query.trim());
      const res = await api.get<{ users: AdminUserRow[] }>(`/admin/users?${params}`);
      setUsers(res.users);
      if (!roleFilter && !query.trim()) {
        const next: Record<string, number> = { '': res.users.length };
        for (const u of res.users) next[u.role] = (next[u.role] ?? 0) + 1;
        setCounts(next);
      }
    } catch (err) {
      toast({ title: 'Could not load people', message: errorMessage(err), tone: 'warning' });
    } finally {
      setLoading(false);
    }
  }, [roleFilter, query, toast]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(t);
  }, [load]);

  async function resetPassword(u: AdminUserRow) {
    if (!window.confirm(`Reset ${u.displayName}'s password to the default? They will be signed out and must choose a new password.`)) {
      return;
    }
    try {
      const res = await api.post<{ temporaryPassword: string }>(`/admin/users/${u.id}/reset-password`);
      setCredentials({
        title: 'Password reset',
        name: u.displayName,
        signInWith: u.regNumber ?? u.email ?? '',
        password: res.temporaryPassword,
      });
      void load();
    } catch (err) {
      toast({ title: 'Could not reset the password', message: errorMessage(err), tone: 'warning' });
    }
  }

  return (
    <section className="space-y-4">
      <div className="rounded-3xl bg-gradient-to-br from-[#9E0B1E] via-[#7F0918] to-[#4A050F] text-white p-5 sm:p-6 shadow-lg shadow-rose-900/10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight">People &amp; roles</h2>
            <p className="text-xs sm:text-sm text-rose-100/90 mt-1 max-w-xl">
              Add students, lecturers, bursars and administrators. New accounts start with the default password, which each person changes at first sign-in.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold rounded-xl bg-white text-[#9E0B1E] hover:bg-rose-50 shadow-sm transition"
          >
            <UserPlus className="w-4 h-4" /> Add person
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5">
          {ROLE_TABS.slice(1).map((t) => (
            <div key={t.value} className="rounded-2xl bg-white/10 backdrop-blur px-4 py-3 ring-1 ring-white/15">
              <div className="text-2xl font-bold tabular-nums">{counts[t.value] ?? '–'}</div>
              <div className="text-[11px] uppercase tracking-wider text-rose-100/80">{t.label}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, email or registration number"
            aria-label="Search people"
            className={`${input} pl-10 rounded-full`}
          />
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter by role">
          {ROLE_TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={roleFilter === t.value}
              onClick={() => setRoleFilter(t.value)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                roleFilter === t.value
                  ? 'bg-[#9E0B1E] text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 ring-1 ring-slate-200 dark:ring-slate-700 hover:ring-[#9E0B1E]/40'
              }`}
            >
              {t.label}
              {counts[t.value] !== undefined && <span className="ml-1.5 opacity-70 tabular-nums">{counts[t.value]}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-x-auto shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <th className="px-4 py-3 font-semibold">Name</th>
              <th className="px-4 py-3 font-semibold">Signs in with</th>
              <th className="px-4 py-3 font-semibold">Role</th>
              <th className="px-4 py-3 font-semibold">Teaches (this semester)</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading && users.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                  Loading…
                </td>
              </tr>
            ) : users.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                  No one matches. Use “Add person” to create accounts.
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <tr key={u.id} className="align-middle hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                    <span className="w-10 h-10 shrink-0 rounded-full bg-gradient-to-br from-[#9E0B1E] to-[#5C0712] text-white text-xs font-bold flex items-center justify-center shadow-sm">
                      {initialsOf(u.displayName)}
                    </span>
                    <div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {u.displayName}
                      {u.id === me.id && <span className="ml-1.5 text-[10px] text-slate-400">(you)</span>}
                    </div>
                    {u.role === 'student' && u.programmeCode && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {findProgramme(u.programmeCode)?.name ?? u.programmeCode}
                        {u.yearOfStudy ? ` · ${u.yearOfStudy}` : ''}
                      </div>
                    )}
                    </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-inter text-xs text-slate-700 dark:text-slate-300">
                    <div>{u.regNumber ?? u.email}</div>
                    {u.regNumber && u.email && <div className="text-slate-500">{u.email}</div>}
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      {[u.hasPassword && 'password', u.googleLinked && 'Google'].filter(Boolean).join(' · ') || 'no sign-in yet'}
                    </div>
                  </td>
                  <td className="px-4 py-3"><span className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold ring-1 ${ROLE_BADGE[u.role]}`}>{ROLE_LABEL[u.role]}</span></td>
                  <td className="px-4 py-3 text-xs font-inter">{u.role === 'lecturer' ? u.units.join(', ') || '—' : ''}</td>
                  <td className="px-4 py-3">
                    {u.status === 'active' && u.mustChangePassword ? (
                      <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${STATUS_STYLE.invited}`}>
                        Default password
                      </span>
                    ) : (
                      <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${STATUS_STYLE[u.status]}`}>
                        {STATUS_LABEL[u.status]}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditing(u)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Pencil className="w-3 h-3" /> Edit
                      </button>
                      {u.status !== 'disabled' && u.id !== me.id && (
                        <button
                          type="button"
                          onClick={() => void resetPassword(u)}
                          title="Set the password back to the default"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <KeyRound className="w-3 h-3" /> Reset password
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

      {adding && (
        <AddPersonDialog
          onClose={() => setAdding(false)}
          onCreated={(created, password) => {
            setAdding(false);
            setCredentials({
              title: 'Account created',
              name: created.displayName,
              signInWith: created.regNumber ?? created.email ?? '',
              password,
            });
            void load();
          }}
        />
      )}
      {editing && (
        <EditPersonDialog
          person={editing}
          isSelf={editing.id === me.id}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
      {credentials && <CredentialsDialog {...credentials} onClose={() => setCredentials(null)} />}
    </section>
  );
}

function AddPersonDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (user: AdminUserRow, temporaryPassword: string) => void;
}) {
  const [role, setRole] = useState<Role>('student');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [regNumber, setRegNumber] = useState('');
  const [yearOfStudy, setYearOfStudy] = useState('Year 1');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const detectedProgramme = useMemo(() => {
    const code = regNumber.trim().toUpperCase().split('/')[0];
    return regNumber.includes('/') ? findProgramme(code) : null;
  }, [regNumber]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const res = await api.post<{ user: AdminUserRow; temporaryPassword: string }>('/admin/users', {
        role,
        displayName,
        email: email || undefined,
        regNumber: role === 'student' ? regNumber : undefined,
        yearOfStudy: role === 'student' ? yearOfStudy : undefined,
      });
      onCreated(res.user, res.temporaryPassword);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog title="Add a person" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3" noValidate>
        <div>
          <label className={label} htmlFor="add-role">Role</label>
          <select id="add-role" value={role} onChange={(e) => setRole(e.target.value as Role)} className={input}>
            <option value="student">Student</option>
            <option value="lecturer">Lecturer</option>
            <option value="admin">Administrator</option>
            <option value="bursar">Bursar (fees only)</option>
          </select>
        </div>
        <div>
          <label className={label} htmlFor="add-name">Full name</label>
          <input id="add-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={input} placeholder="e.g. Nakato Sarah" />
        </div>
        {role === 'student' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className={label} htmlFor="add-reg">Registration number</label>
              <input id="add-reg" value={regNumber} onChange={(e) => setRegNumber(e.target.value)} className={`${input} font-inter`} placeholder="BAIT/2025/001" />
              <p className="text-[11px] mt-1 text-slate-500 dark:text-slate-400">
                {detectedProgramme ? `Programme: ${detectedProgramme.name}` : 'Starts with the programme code, e.g. BAIT/…'}
              </p>
            </div>
            <div>
              <label className={label} htmlFor="add-year">Year</label>
              <select id="add-year" value={yearOfStudy} onChange={(e) => setYearOfStudy(e.target.value)} className={input}>
                {['Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5'].map((y) => (
                  <option key={y}>{y}</option>
                ))}
              </select>
            </div>
          </div>
        )}
        <div>
          <label className={label} htmlFor="add-email">Email {role === 'student' ? '(optional, enables Google sign-in)' : ''}</label>
          <input id="add-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={input} placeholder="name@slau.ac.ug" />
        </div>
        {error && <p role="alert" className="text-xs text-red-700 dark:text-red-300">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800">Cancel</button>
          <button type="submit" disabled={saving} className="px-4 py-2 text-sm font-semibold rounded-xl bg-[#9E0B1E] hover:bg-[#7F0918] text-white disabled:opacity-50">
            {saving ? 'Adding…' : 'Add person'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function EditPersonDialog({
  person,
  isSelf,
  onClose,
  onSaved,
}: {
  person: AdminUserRow;
  isSelf: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { refresh } = useSignedIn();
  const [displayName, setDisplayName] = useState(person.displayName);
  const [email, setEmail] = useState(person.email ?? '');
  const [regNumber, setRegNumber] = useState(person.regNumber ?? '');
  const [yearOfStudy, setYearOfStudy] = useState(person.yearOfStudy ?? '');
  const [role, setRole] = useState<Role>(person.role);
  const [disabled, setDisabled] = useState(person.status === 'disabled');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await api.patch(`/admin/users/${person.id}`, {
        displayName,
        email: email.trim() || null,
        role,
        status: disabled ? 'disabled' : 'active',
        ...(role === 'student' ? { regNumber, yearOfStudy: yearOfStudy || null } : {}),
      });
      toast({ title: 'Saved', message: `${displayName} has been updated.`, tone: 'success' });
      if (isSelf) await refresh();
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog title={`Edit ${person.displayName}`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3" noValidate>
        <div>
          <label className={label} htmlFor="edit-name">Full name</label>
          <input id="edit-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={input} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={label} htmlFor="edit-role">Role</label>
            <select id="edit-role" value={role} disabled={isSelf} onChange={(e) => setRole(e.target.value as Role)} className={input}>
              <option value="student">Student</option>
              <option value="lecturer">Lecturer</option>
              <option value="admin">Administrator</option>
              <option value="bursar">Bursar (fees only)</option>
            </select>
          </div>
          <div>
            <label className={label} htmlFor="edit-email">Email</label>
            <input id="edit-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
          </div>
        </div>
        {role === 'student' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className={label} htmlFor="edit-reg">Registration number</label>
              <input id="edit-reg" value={regNumber} onChange={(e) => setRegNumber(e.target.value)} className={`${input} font-inter`} />
            </div>
            <div>
              <label className={label} htmlFor="edit-year">Year</label>
              <input id="edit-year" value={yearOfStudy} onChange={(e) => setYearOfStudy(e.target.value)} className={input} />
            </div>
          </div>
        )}
        {person.role === 'lecturer' && role === 'lecturer' && <LecturerUnits lecturerId={person.id} />}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={disabled} disabled={isSelf} onChange={(e) => setDisabled(e.target.checked)} className="accent-[#9E0B1E]" />
          Account disabled (signs them out and blocks sign-in)
        </label>
        {isSelf && <p className="text-[11px] text-slate-500">You cannot change your own role or disable yourself.</p>}
        {error && <p role="alert" className="text-xs text-red-700 dark:text-red-300">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800">Cancel</button>
          <button type="submit" disabled={saving} className="px-4 py-2 text-sm font-semibold rounded-xl bg-[#9E0B1E] hover:bg-[#7F0918] text-white disabled:opacity-50">
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** The units a lecturer teaches this semester, and assigning more to them. Takes effect at once. */
function LecturerUnits({ lecturerId }: { lecturerId: string }) {
  const toast = useToast();
  const { settings } = useSignedIn();
  const all = useApiData<{ units: CourseUnit[] }>(settings.activeSemesterId ? `/course-units?semesterId=${settings.activeSemesterId}` : '/course-units');
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const units = all.data?.units ?? [];
  const mine = units.filter((u) => u.lecturerId === lecturerId);
  const others = units.filter((u) => u.lecturerId !== lecturerId);

  async function assign() {
    if (!choice) return;
    const unit = others.find((u) => u.id === choice);
    if (unit && !window.confirm(`Move ${unit.code} from ${unit.lecturerName} to this lecturer?`)) return;
    setBusy(true);
    try {
      await api.put(`/course-units/${choice}/lecturer`, { lecturerId });
      setChoice('');
      await all.reload();
    } catch (err) {
      toast({ title: 'Could not assign the unit', message: errorMessage(err), tone: 'warning' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="space-y-2">
      <legend className={label}>Course units taught · {settings.activeSemester}</legend>
      {mine.length === 0 ? (
        <p className="text-xs text-slate-500">No units yet.</p>
      ) : (
        <ul className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
          {mine.map((u) => (
            <li key={u.id} className="px-3 py-2 text-xs flex justify-between gap-2">
              <span>
                <span className="font-inter font-semibold">{u.code}</span> · {u.title}
              </span>
              <span className="text-slate-500">{u.scheduleDay} {to12h(u.startTime)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <select value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="Unit to assign" className={`${input} flex-1`}>
          <option value="">Assign a unit to this lecturer…</option>
          {others.map((u) => (
            <option key={u.id} value={u.id}>
              {u.code} — {u.title} (now: {u.lecturerName})
            </option>
          ))}
        </select>
        <button type="button" onClick={() => void assign()} disabled={!choice || busy} className={smallButton}>
          Assign
        </button>
      </div>
      <p className="text-[11px] text-slate-500">
        A lecturer can teach any number of units. To take a unit away, assign it to another lecturer. New units are added under Course Units.
      </p>
    </fieldset>
  );
}
