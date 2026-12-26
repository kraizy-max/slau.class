import { ClipboardCheck, FilePlus, Info, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { ASSESSMENT_TYPE_LABEL, ASSESSMENT_TYPES, type AssessmentType } from '../../../shared/academics';
import type { AssessmentInput, AssessmentView, CourseUnit, GradebookRow } from '../../../shared/types';
import { useSignedIn } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { useApiData } from '../../lib/useApiData';
import { Dialog, FormError, inputClass, labelClass, primaryButton, secondaryButton, smallButton } from '../ui';
import { UnitPicker, useStaffUnits } from './UnitPicker';
import { UserAvatar } from '../UserAvatar';

export function AssessmentsPanel() {
  const units = useStaffUnits();
  const [unitId, setUnitId] = useState('');
  const unit = units.data?.units.find((u) => u.id === unitId) ?? null;
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">Coursework &amp; exams</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">Create assessments, read submitted answers and enter marks.</p>
      </div>
      {units.data && <UnitPicker units={units.data.units} value={unitId} onChange={setUnitId} />}
      {unit && <UnitAssessments key={unit.id} unit={unit} />}
    </section>
  );
}

function UnitAssessments({ unit }: { unit: CourseUnit }) {
  const toast = useToast();
  const { data, error, reload } = useApiData<{ assessments: AssessmentView[] }>(`/course-units/${unit.id}/assessments`);
  const [editing, setEditing] = useState<AssessmentView | 'new' | null>(null);
  const [grading, setGrading] = useState<AssessmentView | null>(null);
  const list = data?.assessments ?? [];
  const totalWeight = list.filter((a) => a.published).reduce((s, a) => s + a.weightPercent, 0);

  async function remove(a: AssessmentView) {
    if (!window.confirm(`Delete "${a.title}"?`)) return;
    try {
      await api.delete(`/assessments/${a.id}`);
      await reload();
    } catch (err) {
      toast({ title: 'Could not delete', message: errorMessage(err), tone: 'warning' });
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Published weights add up to <span className={`font-inter font-semibold ${totalWeight === 100 ? 'text-emerald-700' : 'text-amber-700'}`}>{totalWeight}%</span> of the unit mark.
        </p>
        <button type="button" onClick={() => setEditing('new')} className={primaryButton}>
          <FilePlus className="w-4 h-4" /> New assessment
        </button>
      </div>
      {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <th className="px-4 py-3 font-semibold">Assessment</th>
              <th className="px-4 py-3 font-semibold">Due</th>
              <th className="px-4 py-3 font-semibold">Tuition needed</th>
              <th className="px-4 py-3 font-semibold">Answers / marked</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-500">No assessments for this unit yet.</td>
              </tr>
            ) : (
              list.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900 dark:text-white">{a.title}{!a.published && <span className="ml-2 text-[11px] text-amber-700">Draft</span>}</div>
                    <div className="text-[11px] text-slate-500">{ASSESSMENT_TYPE_LABEL[a.type]} · out of {a.maxScore} · {a.weightPercent}% of the unit</div>
                  </td>
                  <td className="px-4 py-3 text-xs font-inter">{a.dueDate}</td>
                  <td className="px-4 py-3 text-xs font-inter">{a.requiredPercent}%</td>
                  <td className="px-4 py-3 text-xs font-inter">{a.submissionCount} / {a.gradedCount}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1.5 flex-wrap">
                      <button type="button" onClick={() => setGrading(a)} className={smallButton}>
                        <ClipboardCheck className="w-3 h-3" /> Marks
                      </button>
                      <button type="button" onClick={() => setEditing(a)} className={smallButton}>
                        <Pencil className="w-3 h-3" /> Edit
                      </button>
                      {a.submissionCount + a.gradedCount === 0 && (
                        <button type="button" onClick={() => void remove(a)} className={`${smallButton} text-red-600 dark:text-red-400`}>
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
      {editing && (
        <AssessmentDialog
          unit={unit}
          assessment={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await reload();
          }}
        />
      )}
      {grading && <Gradebook assessment={grading} onClose={() => setGrading(null)} onSaved={() => void reload()} />}
    </div>
  );
}

function AssessmentDialog({ unit, assessment, onClose, onSaved }: { unit: CourseUnit; assessment: AssessmentView | null; onClose: () => void; onSaved: () => void }) {
  const { settings } = useSignedIn();
  const [form, setForm] = useState<AssessmentInput>(() => ({
    title: assessment?.title ?? '',
    type: assessment?.type ?? 'coursework',
    maxScore: assessment?.maxScore ?? 100,
    weightPercent: assessment?.weightPercent ?? 30,
    dueDate: assessment?.dueDate ?? '',
    instructions: assessment?.instructions ?? '',
    allowDownload: assessment?.allowDownload ?? true,
    allowCopyPaste: assessment?.allowCopyPaste ?? false,
    published: assessment?.published ?? true,
    durationMinutes: assessment?.durationMinutes ?? null,
  }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const threshold = form.type === 'exam' ? settings.examClearancePercent : settings.courseworkClearancePercent;

  function set<K extends keyof AssessmentInput>(key: K, value: AssessmentInput[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    const body = { ...form, maxScore: Number(form.maxScore), weightPercent: Number(form.weightPercent) };
    try {
      if (assessment) await api.patch(`/assessments/${assessment.id}`, body);
      else await api.post(`/course-units/${unit.id}/assessments`, body);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog title={assessment ? `Edit ${assessment.title}` : `New assessment · ${unit.code}`} onClose={onClose} wide>
      <form onSubmit={handleSubmit} noValidate className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="as-title">Title</label>
            <input id="as-title" value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Coursework 1" className={inputClass} />
          </div>
          <div>
            <label className={labelClass} htmlFor="as-type">Type</label>
            <select id="as-type" value={form.type} onChange={(e) => set('type', e.target.value as AssessmentType)} className={inputClass}>
              {ASSESSMENT_TYPES.map((t) => (
                <option key={t} value={t}>{ASSESSMENT_TYPE_LABEL[t]}</option>
              ))}
            </select>
          </div>
        </div>
        {/* Issue 4: no editable tuition threshold here. */}
        <p className="flex items-start gap-2 text-xs text-sky-900 dark:text-sky-200 bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 rounded-xl px-3 py-2">
          <Info className="w-4 h-4 shrink-0" />
          Students need {threshold}% of tuition paid to access this {form.type === 'exam' ? 'exam' : 'assessment'} (set by Administration).
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className={labelClass} htmlFor="as-max">Marked out of</label>
            <input id="as-max" type="number" min={1} max={1000} value={form.maxScore} onChange={(e) => set('maxScore', Number(e.target.value))} className={`${inputClass} font-inter`} />
          </div>
          <div>
            <label className={labelClass} htmlFor="as-weight">Weight in unit (%)</label>
            <input id="as-weight" type="number" min={0} max={100} value={form.weightPercent} onChange={(e) => set('weightPercent', Number(e.target.value))} className={`${inputClass} font-inter`} />
          </div>
          <div>
            <label className={labelClass} htmlFor="as-due">Due date</label>
            <input id="as-due" type="date" value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} className={inputClass} />
          </div>
        </div>
        <div>
          <label className={labelClass} htmlFor="as-duration">Time limit (minutes, optional)</label>
          <input
            id="as-duration"
            type="number"
            min={1}
            max={600}
            placeholder="No time limit"
            value={form.durationMinutes ?? ''}
            onChange={(e) => set('durationMinutes', e.target.value === '' ? null : Number(e.target.value))}
            className={`${inputClass} font-inter sm:max-w-48`}
          />
          <p className="text-[11px] mt-1 text-slate-500 dark:text-slate-400">
            Each student gets their own countdown from when they press Start, and the questions stay hidden until then. It never runs past the due date.
          </p>
        </div>
        <div>
          <label className={labelClass} htmlFor="as-instr">Questions / instructions (shown only to cleared students)</label>
          <textarea id="as-instr" rows={6} value={form.instructions} onChange={(e) => set('instructions', e.target.value)} className={inputClass} />
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <label className="inline-flex items-center gap-2"><input type="checkbox" checked={form.allowDownload} onChange={(e) => set('allowDownload', e.target.checked)} className="accent-[#9E0B1E]" /> Allow answer sheet PDF download</label>
          <label className="inline-flex items-center gap-2"><input type="checkbox" checked={form.allowCopyPaste} onChange={(e) => set('allowCopyPaste', e.target.checked)} className="accent-[#9E0B1E]" /> Allow copy and paste</label>
          <label className="inline-flex items-center gap-2"><input type="checkbox" checked={form.published} onChange={(e) => set('published', e.target.checked)} className="accent-[#9E0B1E]" /> Published (students can see it)</label>
        </div>
        <FormError message={error} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryButton}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Dialog>
  );
}

function Gradebook({ assessment, onClose, onSaved }: { assessment: AssessmentView; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const { data, error } = useApiData<{ maxScore: number; rows: GradebookRow[] }>(`/assessments/${assessment.id}/gradebook`);
  const [marks, setMarks] = useState<Record<string, { score: string; remarks: string }>>({});
  const [reading, setReading] = useState<GradebookRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!data) return;
    setMarks(Object.fromEntries(data.rows.map((r) => [r.studentId, { score: r.score === null ? '' : String(r.score), remarks: r.remarks ?? '' }])));
  }, [data]);

  const [notice, setNotice] = useState('');

  // Fills the boxes from a sheet; nothing is stored until "Save marks".
  async function importFile(file: File) {
    setFormError('');
    setNotice('');
    try {
      const rows: unknown[][] = /\.csv$/i.test(file.name)
        ? (await file.text()).split(/\r?\n/).map((line) => line.split(/[,;]/).map((v) => v.replace(/^"|"$/g, '')))
        : await (await import('read-excel-file')).default(file);
      const clean = (v: unknown) => String(v ?? '').trim();
      const head = rows.findIndex((r) => r.some((v) => /reg/i.test(clean(v))) && r.some((v) => /score|mark/i.test(clean(v))));
      if (head < 0) throw new Error('The sheet needs column headings “Reg No” and “Score”.');
      const col = (re: RegExp) => rows[head].findIndex((v) => re.test(clean(v)));
      const [reg, score, remarks] = [col(/reg/i), col(/score|mark/i), col(/remark/i)];
      const byReg = new Map((data?.rows ?? []).map((r) => [clean(r.regNumber).toLowerCase(), r.studentId]));
      const next = { ...marks };
      const skipped: string[] = [];
      let filled = 0;
      for (const row of rows.slice(head + 1)) {
        const number = clean(row[reg]);
        const value = clean(row[score]);
        if (!number || !value) continue;
        const id = byReg.get(number.toLowerCase());
        const n = Number(value);
        if (!id || !Number.isFinite(n) || n < 0 || n > assessment.maxScore) {
          skipped.push(number);
          continue;
        }
        next[id] = { score: value, remarks: remarks < 0 ? next[id].remarks : clean(row[remarks]).slice(0, 500) };
        filled++;
      }
      setMarks(next);
      setNotice(`${filled} marks filled in. Check them, then press “Save marks”.` + (skipped.length ? ` Skipped (not registered or bad score): ${skipped.join(', ')}` : ''));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'That file could not be read.');
    }
  }

  async function save() {
    setFormError('');
    setSaving(true);
    const grades = (data?.rows ?? []).map((r) => {
      const m = marks[r.studentId];
      return { studentId: r.studentId, score: m.score.trim() === '' ? null : Number(m.score), remarks: m.remarks || undefined };
    });
    try {
      await api.put(`/assessments/${assessment.id}/grades`, { grades });
      toast({ title: 'Marks saved', message: assessment.title, tone: 'success' });
      onSaved();
      onClose();
    } catch (err) {
      setFormError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog title={`Marks · ${assessment.title} (out of ${assessment.maxScore})`} onClose={onClose} wide>
      {error ? (
        <p className="text-sm text-red-700 dark:text-red-300">{error}</p>
      ) : !data ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : data.rows.length === 0 ? (
        <p className="text-sm text-slate-500">No students are registered for this unit.</p>
      ) : (
        <div className="space-y-3">
          <label className={`${secondaryButton} inline-block cursor-pointer`}>
            Upload results (Excel or CSV)
            <input
              type="file"
              accept=".xlsx,.csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void importFile(file);
              }}
            />
          </label>
          {notice && <p className="text-xs text-slate-600 dark:text-slate-300">{notice}</p>}
          <div className="max-h-[55vh] overflow-y-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2 pr-3 font-semibold">Student</th>
                  <th className="py-2 pr-3 font-semibold">Answers</th>
                  <th className="py-2 pr-3 font-semibold">Score</th>
                  <th className="py-2 font-semibold">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.rows.map((r) => (
                  <tr key={r.studentId}>
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-2.5">
                        <UserAvatar userId={r.studentId} name={r.displayName} size="md" />
                        <div className="min-w-0">
                          <div className="font-medium">{r.displayName}</div>
                          <div className="text-[11px] font-inter text-slate-500">{r.regNumber}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2 pr-3 text-xs">
                      {r.submittedAt ? (
                        <button type="button" onClick={() => setReading(r)} className="font-semibold text-[#9E0B1E] dark:text-rose-400 hover:underline">Read</button>
                      ) : (
                        <span className="text-slate-400">None</span>
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      <input
                        inputMode="decimal"
                        value={marks[r.studentId]?.score ?? ''}
                        onChange={(e) => setMarks((m) => ({ ...m, [r.studentId]: { ...m[r.studentId], score: e.target.value.replace(/[^\d.]/g, '') } }))}
                        aria-label={`Score for ${r.displayName}`}
                        className={`${inputClass} w-20 py-1 font-inter`}
                      />
                    </td>
                    <td className="py-2">
                      <input
                        value={marks[r.studentId]?.remarks ?? ''}
                        onChange={(e) => setMarks((m) => ({ ...m, [r.studentId]: { ...m[r.studentId], remarks: e.target.value } }))}
                        maxLength={500}
                        aria-label={`Remarks for ${r.displayName}`}
                        className={`${inputClass} py-1 text-xs`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-500">Leave a score empty to remove a mark. Students see their marks and remarks as soon as you save.</p>
          <FormError message={formError} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
            <button type="button" onClick={() => void save()} disabled={saving} className={primaryButton}>{saving ? 'Saving…' : 'Save marks'}</button>
          </div>
        </div>
      )}
      {reading && (
        <Dialog title={`Answers · ${reading.displayName}`} onClose={() => setReading(null)} wide>
          {reading.fileName && (
            <p className="mb-3 text-sm">
              <a className="font-semibold text-[#9E0B1E] underline" href={`/api/assessments/${assessment.id}/answer-file/${reading.studentId}`}>
                Download uploaded answer sheet ({reading.fileName})
              </a>
            </p>
          )}
          <pre className="whitespace-pre-wrap font-sans text-sm text-slate-800 dark:text-slate-200">{reading.answerText}</pre>
          <p className="text-[11px] text-slate-500 mt-3">Submitted {reading.submittedAt ? new Date(reading.submittedAt).toLocaleString('en-UG', { hour12: true }) : ''}</p>
        </Dialog>
      )}
    </Dialog>
  );
}
