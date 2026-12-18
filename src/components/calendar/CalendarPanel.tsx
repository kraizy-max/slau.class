import { CalendarPlus, ChevronLeft, ChevronRight, Pencil, Trash2 } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { FACULTIES } from '../../../shared/programmes';
import { kampalaToday } from '../../../shared/schedule';
import type { CalendarItem, CourseUnit, EventCategory } from '../../../shared/types';
import { useSignedIn } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { useApiData } from '../../lib/useApiData';
import { Dialog, FormError, inputClass, labelClass, primaryButton, secondaryButton, smallButton } from '../ui';

const CATEGORY_LABEL: Record<EventCategory, string> = {
  academic: 'Academic',
  registration: 'Registration',
  examination: 'Examination',
  holiday: 'Holiday',
  seminar: 'Seminar',
  campus_life: 'Campus life',
  deadline: 'Deadline',
};

function chipClass(item: CalendarItem): string {
  if (item.kind === 'class') return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  if (item.kind === 'assessment') return item.category === 'examination' ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
  if (item.category === 'holiday') return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
  return 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300';
}

function iso(d: Date) {
  return d.toISOString().slice(0, 10);
}

function monthGrid(year: number, month: number) {
  const first = new Date(Date.UTC(year, month, 1));
  const start = new Date(first);
  start.setUTCDate(1 - ((first.getUTCDay() + 6) % 7)); // back to Monday
  const days: string[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    days.push(iso(d));
  }
  return days;
}

export function CalendarPanel() {
  const { user } = useSignedIn();
  const today = kampalaToday().isoDate;
  const [cursor, setCursor] = useState(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 }));
  const [selected, setSelected] = useState(today);
  const [editing, setEditing] = useState<CalendarItem | 'new' | null>(null);
  const days = useMemo(() => monthGrid(cursor.year, cursor.month), [cursor]);
  const { data, error, reload } = useApiData<{ items: CalendarItem[] }>(`/calendar?from=${days[0]}&to=${days[41]}`);
  const units = useApiData<{ units: CourseUnit[] }>(user.role === 'lecturer' || user.role === 'admin' ? '/course-units' : null);
  const toast = useToast();

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of data?.items ?? []) {
      const end = item.endDate ?? item.startDate;
      for (let t = Date.parse(`${item.startDate}T00:00:00Z`); t <= Date.parse(`${end}T00:00:00Z`); t += 86400_000) {
        const key = iso(new Date(t));
        map.set(key, [...(map.get(key) ?? []), item]);
      }
    }
    return map;
  }, [data]);

  const monthName = new Date(Date.UTC(cursor.year, cursor.month, 1)).toLocaleString('en-UG', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const monthPrefix = `${cursor.year}-${String(cursor.month + 1).padStart(2, '0')}`;
  const selectedItems = byDay.get(selected) ?? [];
  const canAdd = user.role === 'admin' || (user.role === 'lecturer' && (units.data?.units.length ?? 0) > 0);

  async function remove(item: CalendarItem) {
    if (!window.confirm(`Delete "${item.title}"?`)) return;
    try {
      await api.delete(`/events/${item.id}`);
      await reload();
    } catch (err) {
      toast({ title: 'Could not delete', message: errorMessage(err), tone: 'warning' });
    }
  }

  function move(delta: number) {
    setCursor((c) => {
      const m = c.month + delta;
      return { year: c.year + Math.floor(m / 12), month: ((m % 12) + 12) % 12 };
    });
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Academic calendar</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {user.role === 'admin' ? 'University events and semester dates.' : 'Your classes, assessment deadlines, semester dates and university events.'}
          </p>
        </div>
        {canAdd && (
          <button type="button" onClick={() => setEditing('new')} className={primaryButton}>
            <CalendarPlus className="w-4 h-4" /> Add event
          </button>
        )}
      </div>
      {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3">
            <button type="button" onClick={() => move(-1)} aria-label="Previous month" className={smallButton}><ChevronLeft className="w-4 h-4" /></button>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{monthName}</h3>
            <button type="button" onClick={() => move(1)} aria-label="Next month" className={smallButton}><ChevronRight className="w-4 h-4" /></button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-[11px]">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
              <div key={d} className="text-center font-semibold text-slate-500 py-1">{d}</div>
            ))}
            {days.map((day) => {
              const items = byDay.get(day) ?? [];
              const inMonth = day.startsWith(monthPrefix);
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => setSelected(day)}
                  className={`min-h-[4.5rem] text-left rounded-lg border p-1 align-top transition-colors ${
                    day === selected ? 'border-[#9E0B1E] ring-1 ring-[#9E0B1E]' : 'border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  } ${inMonth ? '' : 'opacity-40'}`}
                >
                  <div className={`font-inter font-semibold ${day === today ? 'text-[#9E0B1E] dark:text-rose-400' : 'text-slate-700 dark:text-slate-300'}`}>{Number(day.slice(8))}</div>
                  <div className="space-y-0.5 mt-0.5">
                    {items.slice(0, 3).map((it) => (
                      <div key={it.id} className={`truncate rounded px-1 ${chipClass(it)}`}>{it.unitCode && it.kind !== 'event' ? it.unitCode : it.title}</div>
                    ))}
                    {items.length > 3 && <div className="text-slate-500">+{items.length - 3} more</div>}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
            {new Date(`${selected}T00:00:00Z`).toLocaleDateString('en-UG', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}
          </h3>
          {selectedItems.length === 0 ? (
            <p className="text-xs text-slate-500">Nothing scheduled.</p>
          ) : (
            <ul className="space-y-2">
              {selectedItems.map((it) => (
                <li key={it.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className={`inline-block text-[10px] font-semibold rounded px-1.5 py-0.5 mb-1 ${chipClass(it)}`}>
                        {it.kind === 'class' ? 'Class' : it.kind === 'assessment' ? 'Due' : it.kind === 'semester' ? 'Semester' : CATEGORY_LABEL[it.category ?? 'academic']}
                      </span>
                      <div className="text-sm font-medium text-slate-900 dark:text-white">{it.title}</div>
                      <div className="text-[11px] text-slate-500">
                        {[it.time, it.location, it.endDate && it.endDate !== it.startDate ? `until ${it.endDate}` : null, it.kind === 'event' && it.unitCode ? it.unitCode : null, it.kind === 'event' && it.programmeCode ? `${it.programmeCode} students` : null]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                      {it.description && <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{it.description}</p>}
                    </div>
                    {it.canEdit && (
                      <div className="flex gap-1">
                        <button type="button" onClick={() => setEditing(it)} aria-label="Edit event" className={smallButton}><Pencil className="w-3 h-3" /></button>
                        <button type="button" onClick={() => void remove(it)} aria-label="Delete event" className={`${smallButton} text-red-600`}><Trash2 className="w-3 h-3" /></button>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {editing && (
        <EventDialog
          event={editing === 'new' ? null : editing}
          defaultDate={selected}
          units={units.data?.units ?? []}
          isAdmin={user.role === 'admin'}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await reload();
          }}
        />
      )}
    </section>
  );
}

function EventDialog({
  event,
  defaultDate,
  units,
  isAdmin,
  onClose,
  onSaved,
}: {
  event: CalendarItem | null;
  defaultDate: string;
  units: CourseUnit[];
  isAdmin: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(event?.title ?? '');
  const [category, setCategory] = useState<EventCategory>(event?.category ?? 'academic');
  const [startDate, setStartDate] = useState(event?.startDate ?? defaultDate);
  const [endDate, setEndDate] = useState(event?.endDate ?? '');
  const [location, setLocation] = useState(event?.location ?? '');
  const [description, setDescription] = useState(event?.description ?? '');
  // Administrators aim an event at the whole university or one programme; lecturers aim it at one of their units.
  const [audience, setAudience] = useState(() =>
    isAdmin
      ? (event?.programmeCode ?? (event?.unitCode ? `unit:${units.find((u) => u.code === event.unitCode)?.id ?? ''}` : ''))
      : event?.unitCode
        ? (units.find((u) => u.code === event.unitCode)?.id ?? '')
        : (units[0]?.id ?? '')
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    const body = { title, category, startDate, endDate: endDate || null, location, description: description || undefined, courseUnitId: isAdmin ? (audience.startsWith('unit:') ? audience.slice(5) || null : null) : audience || null, programmeCode: isAdmin && audience && !audience.startsWith('unit:') ? audience : null };
    try {
      if (event) await api.patch(`/events/${event.id}`, body);
      else await api.post('/events', body);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog title={event ? 'Edit event' : 'Add an event'} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="space-y-3">
        <div>
          <label className={labelClass} htmlFor="ev-title">Title</label>
          <input id="ev-title" value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="ev-cat">Type</label>
            <select id="ev-cat" value={category} onChange={(e) => setCategory(e.target.value as EventCategory)} className={inputClass}>
              {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="ev-for">For</label>
            <select id="ev-for" value={audience} onChange={(e) => setAudience(e.target.value)} className={inputClass}>
              {isAdmin ? (
                <>
                  <option value="">Whole university</option>
                  {audience.startsWith('unit:') && <option value={audience}>{event?.unitCode} students (existing unit event)</option>}
                  {FACULTIES.map((f) => (
                    <optgroup key={f.name} label={f.name}>
                      {f.programmes.map((p) => <option key={p.code} value={p.code}>{p.code} · {p.name}</option>)}
                    </optgroup>
                  ))}
                </>
              ) : (
                units.map((u) => <option key={u.id} value={u.id}>{u.code} students</option>)
              )}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="ev-start">Date</label>
            <input id="ev-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass} htmlFor="ev-end">Ends (optional)</label>
            <input id="ev-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputClass} />
          </div>
        </div>
        <div>
          <label className={labelClass} htmlFor="ev-loc">Location</label>
          <input id="ev-loc" value={location} onChange={(e) => setLocation(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass} htmlFor="ev-desc">Details</label>
          <textarea id="ev-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
        </div>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryButton}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Dialog>
  );
}
