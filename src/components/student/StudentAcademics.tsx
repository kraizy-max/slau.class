import { AlertCircle, CheckCircle2, Clock, Download, FileText, Lock, Mail, ShieldAlert, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import { ASSESSMENT_TYPE_LABEL, ATTENDANCE_LABEL, MAX_SUBMISSION_EDITS, SOURCE_LABEL } from '../../../shared/academics';
import { formatCountdown } from '../../../shared/schedule';
import { findProgramme } from '../../../shared/programmes';
import type { AssessmentPaper, AttendanceRecordView, MissedClassSummary, StudentAssessment, StudentUnitResult } from '../../../shared/types';
import { useSignedIn } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { downloadAnswerSheetPdf, downloadAnswerSheetWord, downloadResultsPdf } from '../../lib/pdf';
import { useApiData } from '../../lib/useApiData';
import { AttendanceHeatMap, overallRate, WeeklyAttendanceChart } from '../charts/AttendanceCharts';
import { Collapsible, Dialog, FormError, inputClass, primaryButton, secondaryButton } from '../ui';

const STATUS_COLOUR = {
  present: 'text-emerald-700 dark:text-emerald-400',
  late: 'text-amber-700 dark:text-amber-400',
  excused: 'text-sky-700 dark:text-sky-400',
  absent: 'text-red-600 dark:text-red-400',
} as const;

const panel = 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5';

/** Attendance tiles, weekly chart, heat map, history and missed-class summaries. */
export function StudentAttendance() {
  const { data, error } = useApiData<{ records: AttendanceRecordView[]; missed: MissedClassSummary[] }>('/attendance/me');
  const [showAll, setShowAll] = useState(false);
  const [openSummary, setOpenSummary] = useState<MissedClassSummary | null>(null);
  const records = data?.records ?? [];
  const rate = overallRate(records);
  const absences = records.filter((r) => r.status === 'absent').length;

  if (error) return <p className="text-sm text-red-700 dark:text-red-300">{error}</p>;

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">Your attendance</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">Open a section below to see the detail.</p>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'Attendance', value: rate === null ? '—' : `${rate}%`, tone: rate !== null && rate < 50 ? 'text-rose-600' : 'text-slate-900 dark:text-white' },
          { label: 'Classes recorded', value: String(records.length), tone: 'text-slate-900 dark:text-white' },
          { label: 'Absences', value: String(absences), tone: absences ? 'text-rose-600' : 'text-slate-900 dark:text-white' },
        ].map((t) => (
          <div key={t.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">{t.label}</div>
            <div className={`text-xl font-bold font-inter tabular-nums mt-0.5 ${t.tone}`}>{t.value}</div>
          </div>
        ))}
      </div>
      {rate !== null && rate < 50 && (
        <p className="flex items-start gap-2 text-xs text-rose-800 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl px-4 py-3">
          <AlertCircle className="w-4 h-4 shrink-0" /> Your attendance is below the 50% minimum. Attend upcoming lectures and catch up on missed classes.
        </p>
      )}

      <Collapsible alwaysOpen title="Weekly attendance" hint="A line per teaching week and a heat map by day">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-3">
          <div>
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">By week</h3>
            <WeeklyAttendanceChart records={records} />
          </div>
          <div>
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">Heat map</h3>
            <AttendanceHeatMap records={records} />
          </div>
        </div>
      </Collapsible>

      {(data?.missed.length ?? 0) > 0 && (
        <Collapsible title="Missed-class summaries" count={data!.missed.length} hint="What you missed, so you can catch up">
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {data!.missed.slice(0, 5).map((m) => (
              <li key={m.id} className="py-2.5 flex items-center justify-between gap-3">
                <span className="text-xs">
                  <span className="font-inter font-semibold">{m.unitCode}</span> · {m.sessionDate}
                </span>
                <button type="button" onClick={() => setOpenSummary(m)} className="inline-flex items-center gap-1 text-xs font-semibold text-[#9E0B1E] dark:text-rose-400 hover:underline">
                  <Mail className="w-3.5 h-3.5" /> Read
                </button>
              </li>
            ))}
          </ul>
        </Collapsible>
      )}

      {records.length > 0 && (
        <Collapsible title="Attendance history" count={records.length} hint="Every class, with how it was recorded">
          <div className="overflow-x-auto pt-2">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2 pr-3 font-medium">Date</th>
                  <th className="py-2 pr-3 font-medium">Unit</th>
                  <th className="py-2 pr-3 font-medium">Week</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Recorded from</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(showAll ? records : records.slice(0, 10)).map((r) => (
                  <tr key={`${r.sessionId}`}>
                    <td className="py-2 pr-3 font-inter">{r.sessionDate}</td>
                    <td className="py-2 pr-3"><span className="font-inter">{r.unitCode}</span> · {r.unitTitle}</td>
                    <td className="py-2 pr-3 font-inter">{r.weekNumber}</td>
                    <td className={`py-2 pr-3 font-semibold ${STATUS_COLOUR[r.status]}`}>{ATTENDANCE_LABEL[r.status]}</td>
                    <td className="py-2 pr-3">
                      {SOURCE_LABEL[r.source]}
                      {r.zoomMinutes !== null && <span className="text-slate-500"> · {r.zoomMinutes} min in Zoom</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {records.length > 10 && (
            <button type="button" onClick={() => setShowAll((s) => !s)} className="mt-2 text-xs font-semibold text-[#9E0B1E] dark:text-rose-400 hover:underline">
              {showAll ? 'Show fewer' : `Show all ${records.length}`}
            </button>
          )}
        </Collapsible>
      )}

      {openSummary && (
        <Dialog title={openSummary.subject} onClose={() => setOpenSummary(null)}>
          <pre className="whitespace-pre-wrap font-sans text-sm text-slate-700 dark:text-slate-300">{openSummary.body}</pre>
        </Dialog>
      )}
    </section>
  );
}

/** Coursework, quizzes, projects and exams for the student's registered units. */
export function StudentAssessments() {
  const { data, error, loading, reload } = useApiData<{ assessments: StudentAssessment[] }>('/assessments/me');
  const [open, setOpen] = useState<StudentAssessment | null>(null);
  const list = data?.assessments ?? [];

  return (
    <section className="space-y-4">
      <div className={panel}>
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">Coursework &amp; examinations</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Each one opens once enough tuition is paid (verified payments): the percentage is set by the university administration.
        </p>
      </div>
      {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      {loading && !data && <p className="text-sm text-slate-500">Loading…</p>}
      {data && list.length === 0 && (
        <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">No coursework or exams have been published for your modules yet.</p>
      )}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
        {list.map((a) => (
          <article key={a.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl sm:rounded-2xl p-3 sm:p-5 flex flex-col gap-2 sm:gap-3 min-w-0">
            <div className="flex flex-col-reverse sm:flex-row items-start justify-between gap-1 sm:gap-2">
              <div className="min-w-0">
                <div className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
                  {ASSESSMENT_TYPE_LABEL[a.type]} · <span className="font-inter">{a.unitCode}</span>
                </div>
                <h3 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white leading-snug">{a.title}</h3>
                <div className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 font-inter">
                  Due {a.dueDate} · out of {a.maxScore} · {a.weightPercent}% of the unit{a.durationMinutes ? ` · ${a.durationMinutes} min timed` : ''}
                </div>
              </div>
              {a.score !== null ? (
                <span className="text-sm font-bold font-inter text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                  {a.score}/{a.maxScore}
                </span>
              ) : a.submittedAt ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="w-3.5 h-3.5" /> Submitted</span>
              ) : !a.open ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500"><Clock className="w-3.5 h-3.5" /> Closed</span>
              ) : null}
            </div>
            <div className={`flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold rounded-lg px-2 py-1 sm:px-3 sm:py-1.5 ${a.cleared ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300' : 'bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'}`}>
              {a.cleared ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <ShieldAlert className="w-3.5 h-3.5 shrink-0" />}
              <span>{a.cleared ? 'Cleared' : <>Clearance needs <span className="font-inter">{a.requiredPercent}%</span></>}</span>
            </div>
            {a.remarks && <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 line-clamp-2">Lecturer’s remarks: {a.remarks}</p>}
            <div className="mt-auto">
              <button type="button" disabled={!a.cleared} onClick={() => setOpen(a)} className={`${a.cleared ? primaryButton : `${secondaryButton} opacity-60`} w-full sm:w-auto px-3! py-1.5! text-xs! sm:px-4! sm:py-2! sm:text-sm!`}>
                {a.cleared ? <FileText className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                {!a.cleared ? 'Locked' : a.open && a.score === null ? (a.submittedAt ? 'View or edit answers' : a.durationMinutes ? 'Open timed assessment' : 'Open and answer') : 'View'}
              </button>
            </div>
          </article>
        ))}
      </div>
      {open && (
        <AnswerSheet
          assessment={open}
          onClose={() => setOpen(null)}
          onSubmitted={() => {
            void reload();
          }}
        />
      )}
    </section>
  );
}

function AnswerSheet({ assessment, onClose, onSubmitted }: { assessment: StudentAssessment; onClose: () => void; onSubmitted: () => void }) {
  const { user, settings } = useSignedIn();
  const toast = useToast();
  const paper = useApiData<AssessmentPaper>(`/assessments/${assessment.id}/paper`);
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const answerRef = useRef<HTMLTextAreaElement>(null);
  const text = answer ?? paper.data?.answerText ?? '';
  const [starting, setStarting] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const autoSent = useRef(false);
  const timeUp = secondsLeft !== null && secondsLeft <= 0;
  const needsStart = paper.data?.needsStart ?? false;
  const editable = assessment.open && assessment.score === null && !timeUp && !needsStart;
  const loaded = Boolean(paper.data);
  const draftKey = `slau-draft:${user.id}:${assessment.id}`;

  // Typed answers are kept on this device as a draft, so closing the window or
  // downloading the sheet never loses them. A draft is dropped once submitted.
  useEffect(() => {
    if (!loaded || !editable) return;
    try {
      const draft = window.localStorage.getItem(draftKey);
      if (draft && draft !== (paper.data?.answerText ?? '')) {
        setAnswer(draft);
        setDraftSavedAt('restored');
      }
    } catch {
      // Storage can be unavailable (private browsing); typing still works.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  useEffect(() => {
    if (answer === null || !editable) return;
    const t = window.setTimeout(() => {
      try {
        if (answer.trim()) window.localStorage.setItem(draftKey, answer);
        else window.localStorage.removeItem(draftKey);
        setDraftSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      } catch {
        setDraftSavedAt(null);
      }
    }, 500);
    return () => window.clearTimeout(t);
  }, [answer, draftKey, editable]);

  const clearDraft = () => {
    try {
      window.localStorage.removeItem(draftKey);
    } catch {
      // ignore
    }
  };

  // Opening an assessment starts at the answer box: scrolled into view and ready to type.
  useEffect(() => {
    if (!loaded || !editable) return;
    const box = answerRef.current;
    if (!box) return;
    box.scrollIntoView({ block: 'center' });
    box.focus({ preventScroll: true });
  }, [loaded, editable]);

  // The countdown follows the server's clock (serverNow), so a wrong device clock cannot add or remove time.
  useEffect(() => {
    if (!paper.data?.attempt) {
      setSecondsLeft(null);
      return;
    }
    const offset = Date.parse(paper.data.serverNow) - Date.now();
    const deadline = Date.parse(paper.data.attempt.deadlineAt);
    const tick = () => setSecondsLeft(Math.max(0, Math.ceil((deadline - (Date.now() + offset)) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [paper.data]);

  // When the clock reaches zero, whatever is typed is sent once, then the sheet closes.
  useEffect(() => {
    if (!timeUp || autoSent.current || !paper.data) return;
    autoSent.current = true;
    const typed = text.trim();
    const unchanged = typed === (paper.data.answerText ?? '').trim();
    void (async () => {
      if (typed && !unchanged && !(paper.data!.submitted && paper.data!.editsLeft === 0)) {
        try {
          await api.put(`/assessments/${assessment.id}/submission`, { answerText: text });
          clearDraft();
        } catch {
          // The server may refuse (for example all edits used); the saved version stands.
        }
      }
      toast({ title: 'Time is up', message: `${assessment.unitCode}: ${assessment.title}`, tone: 'info' });
      onSubmitted();
      onClose();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeUp]);

  async function startTimed() {
    setError('');
    setStarting(true);
    try {
      await api.post(`/assessments/${assessment.id}/start`, {});
      await paper.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setStarting(false);
    }
  }

  const blockClipboard = (e: ClipboardEvent) => {
    if (!assessment.allowCopyPaste) {
      e.preventDefault();
      toast({ title: 'Copy and paste is turned off', message: 'Your lecturer has disabled copying and pasting for this assessment.', tone: 'info' });
    }
  };

  const submitted = paper.data?.submitted ?? false;
  const editsLeft = paper.data?.editsLeft ?? MAX_SUBMISSION_EDITS;
  const locked = submitted && editsLeft === 0;

  async function sendFile(file: File) {
    setError('');
    if (!/\.(docx?|pdf)$/i.test(file.name)) {
      setError('Upload a Word (.doc, .docx) or PDF file.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('The limit is 10 MB per file.');
      return;
    }
    if (submitted && editsLeft === 1 && !window.confirm('This is your last chance to change your submission. Upload this file?')) return;
    setUploading(true);
    try {
      const res = await fetch(`/api/assessments/${assessment.id}/answer-file?name=${encodeURIComponent(file.name)}`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file,
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Upload failed (${res.status}).`);
      toast({ title: 'Answer sheet uploaded', message: file.name, tone: 'success' });
      onSubmitted();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
      setUploading(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (submitted && editsLeft === 1 && !window.confirm('This is your last chance to change your submission. Submit these answers?')) return;
    setSaving(true);
    try {
      await api.put(`/assessments/${assessment.id}/submission`, { answerText: text });
      clearDraft();
      toast({ title: submitted ? 'Answers updated' : 'Answers submitted', message: `${assessment.unitCode}: ${assessment.title}`, tone: 'success' });
      onSubmitted();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  const sheetParams = () => ({
    brand: settings.brandName,
    semester: settings.activeSemester,
    user,
    assessment,
    instructions: paper.data!.instructions,
    answerText: text,
  });

  return (
    <Dialog title={`${assessment.unitCode}: ${assessment.title}`} onClose={onClose} wide>
      {paper.error ? (
        <p className="text-sm text-red-700 dark:text-red-300">{paper.error}</p>
      ) : !paper.data ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : needsStart ? (
        <div className="space-y-4">
          <p className="text-sm text-slate-800 dark:text-slate-200">
            This {assessment.type === 'exam' ? 'examination' : 'assessment'} is timed: you have{' '}
            <span className="font-semibold font-inter">{assessment.durationMinutes} minutes</span> once you press Start.
          </p>
          <ul className="text-xs text-slate-600 dark:text-slate-300 list-disc pl-4 space-y-1">
            <li>The questions appear when you press Start, and the clock cannot be paused.</li>
            <li>Closing this window does not stop the clock.</li>
            <li>When time runs out, what you have typed is submitted and you can no longer change it.</li>
            <li>The clock never runs past the due date ({assessment.dueDate}).</li>
          </ul>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className={secondaryButton}>Not now</button>
            <button type="button" disabled={starting} onClick={() => void startTimed()} className={primaryButton}>
              {starting ? 'Starting…' : 'Start now'}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {secondsLeft !== null && (
            <div
              role="timer"
              aria-live="off"
              className={`sticky top-0 z-10 flex items-center justify-between rounded-xl px-4 py-2 text-sm font-semibold border ${
                secondsLeft <= 300
                  ? 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-900 text-red-800 dark:text-red-300'
                  : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
              }`}
            >
              <span className="inline-flex items-center gap-1.5"><Clock className="w-4 h-4" /> Time left</span>
              <span className="font-inter tabular-nums">{formatCountdown(secondsLeft)}</span>
            </div>
          )}
          <details open={secondsLeft !== null} className="group rounded-xl border border-slate-200 dark:border-slate-800">
            <summary className="cursor-pointer select-none px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Questions <span className="normal-case font-normal tracking-normal">(tap to show or hide)</span>
            </summary>
            <div
              onCopy={blockClipboard}
              onCut={blockClipboard}
              className={`whitespace-pre-wrap text-sm text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 rounded-b-xl p-4 max-h-56 overflow-y-auto ${assessment.allowCopyPaste ? '' : 'select-none'}`}
            >
              {paper.data.instructions || 'No written questions were attached. Follow your lecturer’s instructions.'}
            </div>
          </details>

          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
              <label htmlFor="answer" className="block text-xs font-semibold uppercase tracking-wider text-slate-500">Your answers</label>
              <span className="text-[11px] text-slate-500">{draftSavedAt && editable ? (draftSavedAt === 'restored' ? 'Draft restored · ' : `Draft saved ${draftSavedAt} · `) : ''}{assessment.allowCopyPaste ? 'Type your answers, or paste them in (allowed by your lecturer).' : 'Type your answers here. Pasting is turned off by your lecturer.'}</span>
            </div>
            <textarea
              id="answer"
              ref={answerRef}
              rows={14}
              value={text}
              readOnly={!editable || locked}
              placeholder={editable ? 'Start typing your answers here…' : ''}
              onChange={(e) => setAnswer(e.target.value)}
              onPaste={blockClipboard}
              onCopy={blockClipboard}
              onCut={blockClipboard}
              className={`${inputClass} min-h-60`}
            />
          </div>

          <FormError message={error} />

          {editable && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                {!submitted
                  ? `After you submit you can edit and submit again ${MAX_SUBMISSION_EDITS} more times, until ${assessment.dueDate}.`
                  : editsLeft > 0
                    ? `Submitted. You can edit and submit again ${editsLeft} more time${editsLeft === 1 ? '' : 's'}.`
                    : 'You have used both chances to edit and submit again.'}
              </p>
              <button type="submit" disabled={saving || !text.trim() || locked} className={primaryButton}>
                {saving ? 'Submitting…' : submitted ? 'Update answers' : 'Submit answers'}
              </button>
            </div>
          )}

          {assessment.allowDownload && (
            <section aria-labelledby="sheet-steps" className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <h3 id="sheet-steps" className="text-sm font-semibold text-slate-900 dark:text-white">Prefer to write offline? Use the answer sheet</h3>
              <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-1 list-decimal pl-4">
                <li>Download the answer sheet below. The PDF has a box you can type in; the Word file is ready to edit.</li>
                <li>Type your answers{assessment.allowCopyPaste ? ' (pasting is allowed)' : ' (pasting is turned off by your lecturer)'} and save the file.</li>
                <li>Upload the completed file in the box below. This is where answer sheets are submitted.</li>
              </ol>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void downloadAnswerSheetPdf(sheetParams())} className={secondaryButton}>
                  <Download className="w-4 h-4" /> Download answer sheet (PDF)
                </button>
                <button type="button" onClick={() => void downloadAnswerSheetWord({ user, assessment, instructions: paper.data!.instructions, answerText: text })} className={secondaryButton}>
                  <Download className="w-4 h-4" /> Download answer sheet (Word)
                </button>
              </div>
              {editable && (
                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!locked) setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file && !locked && !uploading) void sendFile(file);
                  }}
                  className={`block cursor-pointer rounded-xl border-2 border-dashed p-6 text-center text-xs transition ${
                    dragging
                      ? 'border-[#9E0B1E] bg-rose-100/70 dark:bg-rose-950/40'
                      : 'border-[#9E0B1E]/40 bg-rose-50/40 dark:bg-rose-950/20 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                  } ${locked ? 'opacity-60 cursor-not-allowed' : ''}`}
                >
                  <Upload className="w-6 h-6 mx-auto text-[#9E0B1E] dark:text-rose-300" />
                  <p className="mt-2 text-sm font-semibold text-[#9E0B1E] dark:text-rose-300">
                    {uploading ? 'Uploading…' : dragging ? 'Drop the file to submit it' : 'Submit your completed answer sheet here'}
                  </p>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">Drag and drop the file here, or <span className="underline font-semibold">browse</span>. Word (.doc, .docx) or PDF, up to 10 MB.</p>
                  {paper.data.fileName && <p className="mt-2 text-slate-600 dark:text-slate-300">Last uploaded: <span className="font-semibold">{paper.data.fileName}</span></p>}
                  <input
                    type="file"
                    className="sr-only"
                    aria-label="Upload your completed answer sheet"
                    accept=".doc,.docx,.pdf"
                    disabled={uploading || locked}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void sendFile(file);
                    }}
                  />
                </label>
              )}
            </section>
          )}

          {!editable && (
            <p className="text-xs text-slate-500">{assessment.score !== null ? 'This has been marked.' : `Submissions closed after ${assessment.dueDate}.`}</p>
          )}
        </form>
      )}
    </Dialog>
  );
}

/** Marks per unit, weighted result and letter grade, with the results PDF. */
export function StudentGrades() {
  const { user, settings } = useSignedIn();
  const { data, error, loading } = useApiData<{ results: StudentUnitResult[] }>('/grades/me');
  const attendance = useApiData<{ records: AttendanceRecordView[] }>('/attendance/me');
  const results = useMemo(() => data?.results ?? [], [data]);
  const programme = findProgramme(user.programmeCode);

  return (
    <section className="space-y-4">
      <div className={`${panel} flex flex-wrap items-center justify-between gap-3`}>
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Grades &amp; results</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">Unit marks are weighted by each assessment’s share of the unit. Grades: A 80+, B+ 75, B 70, C+ 65, C 60, D+ 55, D 50, F below 50.</p>
        </div>
        <button
          type="button"
          onClick={() =>
            void downloadResultsPdf({
              brand: settings.brandName,
              semester: settings.activeSemester,
              user,
              programmeName: programme?.name ?? '—',
              results,
              attendanceRate: overallRate(attendance.data?.records ?? []),
            })
          }
          className={primaryButton}
        >
          <Download className="w-4 h-4" /> Download results (PDF)
        </button>
      </div>
      {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      {loading && !data && <p className="text-sm text-slate-500">Loading…</p>}
      {data && results.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">No marks have been published yet.</p>}
      {results.map((unit) => (
        <div key={unit.courseUnitId} className={panel}>
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              <span className="font-inter">{unit.unitCode}</span> · {unit.unitTitle}
              <span className="ml-2 text-xs font-normal text-slate-500">{unit.semesterName}</span>
            </h3>
            <span className="text-lg font-bold font-inter text-slate-900 dark:text-white">
              {unit.percent}% <span className="text-[#9E0B1E] dark:text-rose-400">{unit.letter}</span>
            </span>
          </div>
          <table className="w-full text-xs">
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {unit.items.map((i) => (
                <tr key={i.id}>
                  <td className="py-1.5 pr-3">{ASSESSMENT_TYPE_LABEL[i.type]}: {i.title}</td>
                  <td className="py-1.5 pr-3 text-right font-inter">{i.score}/{i.maxScore}</td>
                  <td className="py-1.5 pr-3 text-right font-inter">{i.percent}%</td>
                  <td className="py-1.5 text-right font-inter text-slate-500">weight {i.weightPercent}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </section>
  );
}
