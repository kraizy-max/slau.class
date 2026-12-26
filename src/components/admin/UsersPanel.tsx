import { to12h } from '../../../shared/time';
import { BookOpenText, CalendarRange, GraduationCap, KeyRound, Pencil, Search, ShieldCheck, UserPlus, Wallet, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { formatIntake, intakeOptions } from '../../../shared/intakes';
import { FACULTIES, findProgramme } from '../../../shared/programmes';
import type { AdminUserRow, CourseUnit, Role } from '../../../shared/types';
import { useSignedIn } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { useApiData } from '../../lib/useApiData';
import { Dialog, inputClass, labelClass, smallButton } from '../ui';
import { UserAvatar } from '../UserAvatar';
import { CredentialsDialog } from './CredentialsDialog';
import { StudentsTable, studentStatus } from './StudentsTable';

const STATUS_STYLE = {
  active: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  invited: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  disabled: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
} as const;
const STATUS_LABEL = { active: 'Active', invited: 'Invited', disabled: 'Disabled' } as const;

const input = inputClass;
const label = labelClass;

interface CredentialsToShow {
  title: string;
  name: string;
  signInWith: string;
  password: string;
}

interface Partition {
  role: Role;
  title: string;
  blurb: string;
  Icon: LucideIcon;
  /** Tailwind classes for the icon chip and the card accent. */
  chip: string;
  ring: string;
}

const PARTITIONS: Partition[] = [
  { role: 'student', title: 'Students', blurb: 'Grouped by intake', Icon: GraduationCap, chip: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300', ring: 'ring-sky-300 dark:ring-sky-700' },
  { role: 'lecturer', title: 'Lecturers', blurb: 'With their course units', Icon: BookOpenText, chip: 'bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300', ring: 'ring-violet-300 dark:ring-violet-700' },
  { role: 'bursar', title: 'Bursars', blurb: 'Fees and payments', Icon: Wallet, chip: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300', ring: 'ring-amber-300 dark:ring-amber-700' },
  { role: 'admin', title: 'Administrators', blurb: 'Full portal access', Icon: ShieldCheck, chip: 'bg-rose-100 text-[#9E0B1E] dark:bg-rose-950/60 dark:text-rose-300', ring: 'ring-rose-300 dark:ring-rose-700' },
];

function PersonCard({ u, isMe, partition, onEdit, onReset }: { u: AdminUserRow; isMe: boolean; partition: Partition; onEdit: () => void; onReset: () => void }) {
  const status = u.status === 'active' && u.mustChangePassword ? { style: STATUS_STYLE.invited, label: 'Default password' } : { style: STATUS_STYLE[u.status], label: STATUS_LABEL[u.status] };
  return (
    <li className="group relative flex flex-col gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md hover:border-[#9E0B1E]/30">
      <div className="flex items-start gap-3">
        <UserAvatar userId={u.id} name={u.displayName} size="lg" rounded="xl" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h4 className="truncate font-semibold text-slate-900 dark:text-white">{u.displayName}</h4>
            {isMe && <span className="text-[10px] text-slate-400">(you)</span>}
          </div>
          <p className="truncate font-inter text-xs text-slate-600 dark:text-slate-300">{u.regNumber ?? u.email}</p>
          {u.regNumber && u.email && <p className="truncate text-[11px] text-slate-500">{u.email}</p>}
        </div>
        <span className={`shrink-0 inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${status.style}`}>{status.label}</span>
      </div>

      <div className="flex flex-wrap gap-1.5 text-[11px]">
        {u.role === 'student' && u.programmeCode && (
          <span className={`inline-flex items-center rounded-full px-2 py-0.5 font-semibold ${partition.chip}`} title={findProgramme(u.programmeCode)?.name}>
            {u.programmeCode}
          </span>
        )}
        {u.role === 'student' && u.yearOfStudy && <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-slate-600 dark:text-slate-300">{u.yearOfStudy}</span>}
        {u.role === 'student' && (
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-slate-600 dark:text-slate-300">
            <CalendarRange className="w-3 h-3" /> {formatIntake(u.intake)}
          </span>
        )}
        {u.role === 'lecturer' && u.hodFaculty && (
          <span className="inline-flex items-center rounded-full bg-[#9E0B1E] text-white px-2 py-0.5 font-semibold" title={u.hodFaculty}>HOD · {u.hodFaculty.replace(/^Faculty of /, '')}</span>
        )}
        {u.role === 'lecturer' &&
          (u.units.length ? u.units.map((code) => <span key={code} className={`rounded-full px-2 py-0.5 font-inter font-semibold ${partition.chip}`}>{code}</span>) : <span className="text-slate-500">No units yet</span>)}
        <span className="rounded-full bg-slate-50 dark:bg-slate-800/60 px-2 py-0.5 text-slate-500">
          {[u.hasPassword && 'password', u.googleLinked && 'Google'].filter(Boolean).join(' · ') || 'no sign-in yet'}
        </span>
      </div>

      <div className="flex justify-end gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
        <button type="button" onClick={onEdit} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800">
          <Pencil className="w-3 h-3" /> Edit
        </button>
        {u.status !== 'disabled' && !isMe && (
          <button type="button" onClick={onReset} title="Set the password back to the default" className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800">
            <KeyRound className="w-3 h-3" /> Reset password
          </button>
        )}
      </div>
    </li>
  );
}

export function UsersPanel() {
  const { user: me } = useSignedIn();
  const toast = useToast();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<Role>('student');
  const [intakeFilter, setIntakeFilter] = useState('');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<AdminUserRow | null>(null);
  const [viewing, setViewing] = useState<AdminUserRow | null>(null);
  const [credentials, setCredentials] = useState<CredentialsToShow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      const res = await api.get<{ users: AdminUserRow[] }>(`/admin/users?${params}`);
      setUsers(res.users);
    } catch (err) {
      toast({ title: 'Could not load people', message: errorMessage(err), tone: 'warning' });
    } finally {
      setLoading(false);
    }
  }, [query, toast]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(t);
  }, [load]);

  const counts = useMemo(() => {
    const next: Record<string, number> = {};
    for (const u of users) next[u.role] = (next[u.role] ?? 0) + 1;
    return next;
  }, [users]);

  const partition = PARTITIONS.find((p) => p.role === role)!;
  const inRole = useMemo(() => users.filter((u) => u.role === role), [users, role]);
  const intakes = useMemo(() => [...new Set(inRole.map((u) => u.intake ?? ''))].sort().reverse(), [inRole]);
  const shown = role === 'student' && intakeFilter ? inRole.filter((u) => (u.intake ?? '') === intakeFilter) : inRole;

  // Students are grouped by intake (newest first); the others form one group.
  const groups = useMemo(() => {
    if (role !== 'student') return [{ key: 'all', label: '', people: shown }];
    const byIntake = new Map<string, AdminUserRow[]>();
    for (const u of shown) byIntake.set(u.intake ?? '', [...(byIntake.get(u.intake ?? '') ?? []), u]);
    return [...byIntake.entries()]
      .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : b.localeCompare(a)))
      .map(([key, people]) => ({ key, label: formatIntake(key || null), people }));
  }, [role, shown]);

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

  /** Disabling keeps every record; it only signs the person out and blocks sign-in. */
  async function toggleStatus(u: AdminUserRow) {
    const disabling = u.status !== 'disabled';
    const question = disabling
      ? `Disable ${u.displayName}? They will be signed out and cannot sign in until you enable them again. Their records are kept.`
      : `Enable ${u.displayName} so they can sign in again?`;
    if (!window.confirm(question)) return;
    try {
      await api.patch(`/admin/users/${u.id}`, { status: disabling ? 'disabled' : 'active' });
      toast({ title: disabling ? 'Account disabled' : 'Account enabled', message: u.displayName, tone: 'success' });
      void load();
    } catch (err) {
      toast({ title: 'Could not change the account', message: errorMessage(err), tone: 'warning' });
    }
  }

  return (
    <section className="space-y-5">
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
        <div role="tablist" aria-label="Choose a group of people" className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
          {PARTITIONS.map((p) => {
            const active = p.role === role;
            return (
              <button
                key={p.role}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setRole(p.role)}
                className={`text-left rounded-2xl px-4 py-3 ring-1 transition ${
                  active ? 'bg-white text-slate-900 ring-white shadow-lg' : 'bg-white/10 text-white ring-white/15 hover:bg-white/20 backdrop-blur'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className={`w-8 h-8 rounded-xl flex items-center justify-center ${active ? p.chip : 'bg-white/15 text-white'}`}>
                    <p.Icon className="w-4 h-4" />
                  </span>
                  <span className="text-2xl font-bold tabular-nums">{counts[p.role] ?? 0}</span>
                </div>
                <div className={`mt-2 text-sm font-semibold ${active ? 'text-slate-900' : ''}`}>{p.title}</div>
                <div className={`text-[11px] ${active ? 'text-slate-500' : 'text-rose-100/80'}`}>{p.blurb}</div>
              </button>
            );
          })}
        </div>
      </div>

      {role !== 'student' && (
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
      </div>
      )}

      <div className="flex items-center gap-3">
        <span className={`w-9 h-9 rounded-xl flex items-center justify-center ${partition.chip}`}>
          <partition.Icon className="w-5 h-5" />
        </span>
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {partition.title} <span className="ml-1 text-sm font-medium text-slate-500 tabular-nums">{shown.length}</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">{partition.blurb}</p>
        </div>
      </div>

      {role === 'student' ? (
        <StudentsTable
          students={shown}
          query={query}
          onQuery={setQuery}
          intakes={intakes}
          intake={intakeFilter}
          onIntake={setIntakeFilter}
          loading={loading}
          onView={setViewing}
          onEdit={setEditing}
          onToggle={(u) => void toggleStatus(u)}
        />
      ) : loading && users.length === 0 ? (
        <p className="text-center text-xs text-slate-500 py-10">Loading…</p>
      ) : shown.length === 0 ? (
        <div className={`rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 py-10 text-center text-sm text-slate-500 ring-0 ${partition.ring}`}>
          No {partition.title.toLowerCase()} match. Use “Add person” to create accounts.
        </div>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <div key={g.key} className="space-y-3">
              {g.label && (
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <CalendarRange className="w-4 h-4 text-[#9E0B1E] dark:text-rose-400" />
                  {g.label}
                  <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 tabular-nums text-slate-500">{g.people.length}</span>
                  <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                </div>
              )}
              <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {g.people.map((u) => (
                  <PersonCard key={u.id} u={u} isMe={u.id === me.id} partition={partition} onEdit={() => setEditing(u)} onReset={() => void resetPassword(u)} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {adding && (
        <AddPersonDialog
          defaultRole={role}
          onClose={() => setAdding(false)}
          onCreated={(created, password) => {
            setAdding(false);
            setCredentials({
              title: 'Account created',
              name: created.displayName,
              signInWith: created.regNumber ?? created.email ?? '',
              password,
            });
            setRole(created.role);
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
      {viewing && (
        <StudentViewDialog
          student={viewing}
          onClose={() => setViewing(null)}
          onEdit={() => {
            setEditing(viewing);
            setViewing(null);
          }}
          onReset={() => {
            const u = viewing;
            setViewing(null);
            void resetPassword(u);
          }}
        />
      )}
      {credentials && <CredentialsDialog {...credentials} onClose={() => setCredentials(null)} />}
    </section>
  );
}

/** Lecturers can be appointed head of a department (one of the university's faculties). */
function HodSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className={label} htmlFor={id}>Head of department</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={input}>
        <option value="">Not a head of department</option>
        {FACULTIES.map((f) => (
          <option key={f.name} value={f.name}>{f.name}</option>
        ))}
      </select>
      <p className="mt-1 text-[11px] text-slate-500">A head of department can add and drop modules for the students of that faculty.</p>
    </div>
  );
}

/** The intake picker used when adding or editing a student. */
function IntakeSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const options = intakeOptions(new Date().getFullYear());
  const known = !value || options.some((o) => o.value === value);
  return (
    <div>
      <label className={label} htmlFor={id}>Intake</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={input}>
        <option value="">No intake set</option>
        {!known && <option value={value}>{formatIntake(value)}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  );
}

function AddPersonDialog({
  defaultRole,
  onClose,
  onCreated,
}: {
  defaultRole: Role;
  onClose: () => void;
  onCreated: (user: AdminUserRow, temporaryPassword: string) => void;
}) {
  const [role, setRole] = useState<Role>(defaultRole);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [regNumber, setRegNumber] = useState('');
  const [yearOfStudy, setYearOfStudy] = useState('Year 1');
  const [intake, setIntake] = useState('');
  const [hodFaculty, setHodFaculty] = useState('');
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
        intake: role === 'student' && intake ? intake : undefined,
        hodFaculty: role === 'lecturer' && hodFaculty ? hodFaculty : undefined,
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
        {role === 'student' && <IntakeSelect id="add-intake" value={intake} onChange={setIntake} />}
        {role === 'lecturer' && <HodSelect id="add-hod" value={hodFaculty} onChange={setHodFaculty} />}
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
  const [intake, setIntake] = useState(person.intake ?? '');
  const [hodFaculty, setHodFaculty] = useState(person.hodFaculty ?? '');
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
        ...(role === 'student' ? { regNumber, yearOfStudy: yearOfStudy || null, intake: intake || null } : {}),
        ...(role === 'lecturer' ? { hodFaculty: hodFaculty || null } : {}),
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
        {role === 'student' && <IntakeSelect id="edit-intake" value={intake} onChange={setIntake} />}
        {role === 'lecturer' && <HodSelect id="edit-hod" value={hodFaculty} onChange={setHodFaculty} />}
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

/** A student's details at a glance. */
function StudentViewDialog({ student: u, onClose, onEdit, onReset }: { student: AdminUserRow; onClose: () => void; onEdit: () => void; onReset: () => void }) {
  const status = studentStatus(u);
  const rows: Array<[string, string]> = [
    ['Registration number', u.regNumber ?? '—'],
    ['Email', u.email ?? '—'],
    ['Programme', findProgramme(u.programmeCode ?? '')?.name ?? u.programmeCode ?? '—'],
    ['Year of study', u.yearOfStudy ?? '—'],
    ['Intake', formatIntake(u.intake)],
    ['Signs in with', [u.hasPassword && 'Password', u.googleLinked && 'Google'].filter(Boolean).join(' · ') || 'Not yet'],
    ['Account created', new Date(u.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })],
  ];
  return (
    <Dialog title="Student details" onClose={onClose}>
      <div className="flex items-center gap-4">
        <UserAvatar userId={u.id} name={u.displayName} size="xl" />
        <div className="min-w-0">
          <h3 className="truncate text-lg font-bold text-slate-900 dark:text-white">{u.displayName}</h3>
          <span className={`mt-1 inline-block px-3 py-0.5 rounded-full text-xs font-semibold ${status.style}`}>{status.label}</span>
        </div>
      </div>
      <dl className="mt-4 divide-y divide-slate-100 dark:divide-slate-800 text-sm">
        {rows.map(([name, value]) => (
          <div key={name} className="flex items-start justify-between gap-4 py-2">
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{name}</dt>
            <dd className="text-right text-slate-900 dark:text-slate-100 break-words min-w-0">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        {u.status !== 'disabled' && (
          <button type="button" onClick={onReset} className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800">
            <KeyRound className="w-4 h-4" /> Reset password
          </button>
        )}
        <button type="button" onClick={onEdit} className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-xl bg-[#9E0B1E] hover:bg-[#7F0918] text-white">
          <Pencil className="w-4 h-4" /> Edit
        </button>
      </div>
    </Dialog>
  );
}
