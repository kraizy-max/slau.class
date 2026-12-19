// Assessments, answer sheets and grades.
//
// Issue 4: there is no per-assessment tuition threshold. Exams need the exam
// clearance percentage and everything else the coursework percentage, both set
// by administrators. A student must be cleared (checked here, on the server)
// before they can see the questions or submit answers.

import { Hono, type Context } from 'hono';
import { z } from 'zod';
import {
  ASSESSMENT_TYPES,
  FILE_ONLY_ANSWER,
  MAX_DURATION_MINUTES,
  MAX_SUBMISSION_EDITS,
  TIMER_GRACE_SECONDS,
  attemptDeadlineMs,
  letterGrade,
  type AssessmentType,
} from '../../shared/academics';
import type { Clearance } from '../../shared/tuition';
import type {
  AssessmentPaper,
  AssessmentView,
  GradebookRow,
  PortalSettings,
  StudentAssessment,
  StudentUnitResult,
} from '../../shared/types';
import type { AppEnv } from '../env';
import { ApiError, nowIso, readJson } from '../lib/http';
import { requireRole, signedInUser } from '../lib/session';
import { notify } from '../lib/notify';
import { getSettings } from '../lib/settings';
import { getClearance } from '../lib/tuition';
import { kampalaIsoDate, staffUnit } from '../lib/units';
import { audit } from '../lib/users';

export const assessmentRoutes = new Hono<AppEnv>();

function requiredPercent(type: AssessmentType, settings: PortalSettings): number {
  return type === 'exam' ? settings.examClearancePercent : settings.courseworkClearancePercent;
}

function isCleared(type: AssessmentType, clearance: Clearance): boolean {
  return type === 'exam' ? clearance.exam : clearance.coursework;
}

interface AssessmentRow {
  id: string;
  course_unit_id: string;
  unit_code: string;
  unit_title: string;
  semester_id: string;
  title: string;
  type: AssessmentType;
  max_score: number;
  weight_percent: number;
  due_date: string;
  instructions: string;
  allow_download: number;
  allow_copy_paste: number;
  published: number;
  duration_minutes: number | null;
  lecturer_id: string;
}

const ASSESSMENT_SELECT = `
  SELECT a.*, cu.code AS unit_code, cu.title AS unit_title, cu.semester_id, cu.lecturer_id
  FROM assessments a JOIN course_units cu ON cu.id = a.course_unit_id`;

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-20.')
  .refine((v) => new Date(`${v}T00:00:00Z`).toISOString().startsWith(v), 'That date does not exist.');

const assessmentSchema = z
  .object({
    title: z.string().trim().min(2, 'Enter a title.').max(140),
    type: z.enum(ASSESSMENT_TYPES as [AssessmentType, ...AssessmentType[]]),
    maxScore: z.number().positive('The maximum score must be above 0.').max(1000),
    weightPercent: z.number().min(0).max(100, 'The weight is a percentage of the final mark (0–100).'),
    dueDate: isoDate,
    instructions: z.string().trim().max(20_000).default(''),
    allowDownload: z.boolean().default(true),
    allowCopyPaste: z.boolean().default(false),
    published: z.boolean().default(true),
    durationMinutes: z
      .number()
      .int('Enter whole minutes.')
      .min(1, 'The time limit must be at least 1 minute.')
      .max(MAX_DURATION_MINUTES, `The time limit cannot be more than ${MAX_DURATION_MINUTES} minutes.`)
      .nullable()
      .default(null),
  })
  // Rejects unknown fields such as a per-assessment tuition percentage (issue 4).
  .strict();

async function staffAssessment(c: { env: AppEnv['Bindings'] }, viewer: ReturnType<typeof signedInUser>, id: string) {
  const row = await c.env.DB.prepare(`${ASSESSMENT_SELECT} WHERE a.id = ?`).bind(id).first<AssessmentRow>();
  if (!row) throw new ApiError(404, 'No such assessment.', 'not_found');
  if (viewer.role !== 'admin' && row.lecturer_id !== viewer.id) {
    throw new ApiError(403, 'Only this unit’s lecturer or an administrator can do that.', 'forbidden');
  }
  return row;
}

async function announceAssessment(c: Context<AppEnv>, unitId: string, unitCode: string, title: string, type: AssessmentType, dueDate: string) {
  const { results } = await c.env.DB.prepare(`SELECT student_id FROM enrollments WHERE course_unit_id = ? AND status = 'enrolled'`)
    .bind(unitId)
    .all<{ student_id: string }>();
  await notify(
    c,
    results.map((s) => ({
      userId: s.student_id,
      type: 'assessment',
      title: `New ${type === 'exam' ? 'exam' : type}: ${unitCode}`,
      body: `${title} · due ${dueDate}`,
      linkTab: 'assessments',
    }))
  );
}

// ------------------------------------------------------------------ lecturers and admins

assessmentRoutes.get('/course-units/:id/assessments', requireRole('lecturer', 'admin'), async (c) => {
  const unit = await staffUnit(c.env.DB, signedInUser(c), c.req.param('id'));
  const settings = await getSettings(c.env.DB);
  const { results } = await c.env.DB.prepare(
    `${ASSESSMENT_SELECT.replace('SELECT a.*,', `SELECT a.*,
       (SELECT COUNT(*) FROM submissions s WHERE s.assessment_id = a.id) AS submission_count,
       (SELECT COUNT(*) FROM grades g WHERE g.assessment_id = a.id) AS graded_count,`)}
     WHERE a.course_unit_id = ? ORDER BY a.due_date`
  )
    .bind(unit.id)
    .all<AssessmentRow & { submission_count: number; graded_count: number }>();
  const list: AssessmentView[] = results.map((r) => ({
    id: r.id,
    courseUnitId: r.course_unit_id,
    unitCode: r.unit_code,
    unitTitle: r.unit_title,
    title: r.title,
    type: r.type,
    maxScore: r.max_score,
    weightPercent: r.weight_percent,
    dueDate: r.due_date,
    instructions: r.instructions,
    allowDownload: Boolean(r.allow_download),
    allowCopyPaste: Boolean(r.allow_copy_paste),
    published: Boolean(r.published),
    durationMinutes: r.duration_minutes,
    requiredPercent: requiredPercent(r.type, settings),
    submissionCount: r.submission_count,
    gradedCount: r.graded_count,
  }));
  return c.json({ assessments: list });
});

assessmentRoutes.post('/course-units/:id/assessments', requireRole('lecturer', 'admin'), async (c) => {
  const viewer = signedInUser(c);
  const unit = await staffUnit(c.env.DB, viewer, c.req.param('id'));
  const body = await readJson(c, assessmentSchema);
  const id = crypto.randomUUID();
  const now = nowIso();
  await c.env.DB.prepare(
    `INSERT INTO assessments (id, course_unit_id, title, type, max_score, weight_percent, due_date, instructions,
       allow_download, allow_copy_paste, published, duration_minutes, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(id, unit.id, body.title, body.type, body.maxScore, body.weightPercent, body.dueDate, body.instructions,
      body.allowDownload ? 1 : 0, body.allowCopyPaste ? 1 : 0, body.published ? 1 : 0, body.durationMinutes, viewer.id, now, now)
    .run();
  await audit(c.env.DB, viewer.id, 'assessment.create', { type: 'assessment', id }, { unit: unit.code, title: body.title });
  if (body.published) await announceAssessment(c, unit.id, unit.code, body.title, body.type, body.dueDate);
  return c.json({ ok: true, id }, 201);
});

assessmentRoutes.patch('/assessments/:id', requireRole('lecturer', 'admin'), async (c) => {
  const viewer = signedInUser(c);
  const row = await staffAssessment(c, viewer, c.req.param('id'));
  const body = await readJson(c, assessmentSchema);
  const graded = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM grades WHERE assessment_id = ?').bind(row.id).first<{ n: number }>();
  if ((graded?.n ?? 0) > 0 && body.maxScore !== row.max_score) {
    throw new ApiError(409, 'Marks have already been entered, so the maximum score cannot change.', 'has_grades');
  }
  if (body.durationMinutes !== row.duration_minutes) {
    const subs = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM submissions WHERE assessment_id = ?').bind(row.id).first<{ n: number }>();
    if ((subs?.n ?? 0) > 0) {
      throw new ApiError(409, 'Students have already submitted answers, so the time limit cannot change.', 'has_submissions');
    }
  }
  await c.env.DB.prepare(
    `UPDATE assessments SET title = ?, type = ?, max_score = ?, weight_percent = ?, due_date = ?, instructions = ?,
       allow_download = ?, allow_copy_paste = ?, published = ?, duration_minutes = ?, updated_at = ? WHERE id = ?`
  )
    .bind(body.title, body.type, body.maxScore, body.weightPercent, body.dueDate, body.instructions,
      body.allowDownload ? 1 : 0, body.allowCopyPaste ? 1 : 0, body.published ? 1 : 0, body.durationMinutes, nowIso(), row.id)
    .run();
  await audit(c.env.DB, viewer.id, 'assessment.update', { type: 'assessment', id: row.id });
  if (body.published && !row.published) await announceAssessment(c, row.course_unit_id, row.unit_code, body.title, body.type, body.dueDate);
  return c.json({ ok: true });
});

assessmentRoutes.delete('/assessments/:id', requireRole('lecturer', 'admin'), async (c) => {
  const viewer = signedInUser(c);
  const row = await staffAssessment(c, viewer, c.req.param('id'));
  const counts = await c.env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM submissions WHERE assessment_id = ?) AS subs, (SELECT COUNT(*) FROM grades WHERE assessment_id = ?) AS marks`
  )
    .bind(row.id, row.id)
    .first<{ subs: number; marks: number }>();
  if ((counts?.subs ?? 0) + (counts?.marks ?? 0) > 0) {
    throw new ApiError(409, 'Students have submitted answers or been marked, so this assessment cannot be deleted. Unpublish it instead.', 'in_use');
  }
  await c.env.DB.prepare('DELETE FROM assessments WHERE id = ?').bind(row.id).run();
  await audit(c.env.DB, viewer.id, 'assessment.delete', { type: 'assessment', id: row.id }, { title: row.title });
  return c.json({ ok: true });
});

assessmentRoutes.get('/assessments/:id/gradebook', requireRole('lecturer', 'admin'), async (c) => {
  const row = await staffAssessment(c, signedInUser(c), c.req.param('id'));
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.display_name, u.reg_number, s.submitted_at, s.answer_text, s.file_name, g.score, g.remarks
     FROM users u
     LEFT JOIN submissions s ON s.student_id = u.id AND s.assessment_id = ?
     LEFT JOIN grades g ON g.student_id = u.id AND g.assessment_id = ?
     WHERE u.id IN (SELECT student_id FROM enrollments WHERE course_unit_id = ? AND status = 'enrolled')
        OR s.student_id IS NOT NULL OR g.student_id IS NOT NULL
     ORDER BY u.display_name`
  )
    .bind(row.id, row.id, row.course_unit_id)
    .all<{ id: string; display_name: string; reg_number: string | null; submitted_at: string | null; answer_text: string | null; file_name: string | null; score: number | null; remarks: string | null }>();
  const rows: GradebookRow[] = results.map((r) => ({
    studentId: r.id,
    displayName: r.display_name,
    regNumber: r.reg_number,
    submittedAt: r.submitted_at,
    answerText: r.answer_text,
    fileName: r.file_name,
    score: r.score,
    remarks: r.remarks,
  }));
  return c.json({ maxScore: row.max_score, title: row.title, rows });
});

assessmentRoutes.put('/assessments/:id/grades', requireRole('lecturer', 'admin'), async (c) => {
  const viewer = signedInUser(c);
  const row = await staffAssessment(c, viewer, c.req.param('id'));
  const { grades } = await readJson(
    c,
    z.object({
      grades: z
        .array(
          z.object({
            studentId: z.string().min(1).max(64),
            score: z.number().min(0).nullable(),
            remarks: z.string().trim().max(500).optional(),
          })
        )
        .min(1)
        .max(1000),
    })
  );
  for (const g of grades) {
    if (g.score !== null && g.score > row.max_score) {
      throw new ApiError(400, `A score cannot be more than the maximum of ${row.max_score}.`, 'invalid_input');
    }
  }
  const ids = [...new Set(grades.map((g) => g.studentId))];
  const placeholders = ids.map(() => '?').join(',');
  const { results: allowed } = await c.env.DB.prepare(
    `SELECT id FROM users WHERE id IN (${placeholders}) AND (
       id IN (SELECT student_id FROM enrollments WHERE course_unit_id = ? AND status = 'enrolled')
       OR id IN (SELECT student_id FROM grades WHERE assessment_id = ?))`
  )
    .bind(...ids, row.course_unit_id, row.id)
    .all<{ id: string }>();
  if (allowed.length !== ids.length) throw new ApiError(400, 'Marks can only be given to students registered for the unit.', 'not_enrolled');

  const now = nowIso();
  await c.env.DB.batch(
    grades.map((g) =>
      g.score === null
        ? c.env.DB.prepare('DELETE FROM grades WHERE assessment_id = ? AND student_id = ?').bind(row.id, g.studentId)
        : c.env.DB.prepare(
            `INSERT INTO grades (assessment_id, student_id, score, remarks, graded_by, graded_at) VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (assessment_id, student_id) DO UPDATE SET score = excluded.score, remarks = excluded.remarks,
               graded_by = excluded.graded_by, graded_at = excluded.graded_at`
          ).bind(row.id, g.studentId, g.score, g.remarks || null, viewer.id, now)
    )
  );
  await audit(c.env.DB, viewer.id, 'grades.save', { type: 'assessment', id: row.id }, { count: grades.length });
  if (row.published) {
    await notify(
      c,
      grades
        .filter((g) => g.score !== null)
        .map((g) => ({
          userId: g.studentId,
          type: 'grade',
          title: `Mark published: ${row.unit_code}`,
          body: `${row.title}: ${g.score}/${row.max_score}`,
          linkTab: 'grades',
        }))
    );
  }
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ students

interface StudentRow extends AssessmentRow {
  submitted_at: string | null;
  score: number | null;
  remarks: string | null;
}

async function studentAssessments(db: D1Database, studentId: string, onlyId?: string): Promise<{ rows: StudentRow[]; list: StudentAssessment[] }> {
  const settings = await getSettings(db);
  const { results } = await db
    .prepare(
      `SELECT a.*, cu.code AS unit_code, cu.title AS unit_title, cu.semester_id, cu.lecturer_id,
              s.submitted_at, g.score, g.remarks
       FROM assessments a
       JOIN course_units cu ON cu.id = a.course_unit_id
       JOIN enrollments e ON e.course_unit_id = cu.id AND e.student_id = ? AND e.status = 'enrolled'
       LEFT JOIN submissions s ON s.assessment_id = a.id AND s.student_id = ?
       LEFT JOIN grades g ON g.assessment_id = a.id AND g.student_id = ?
       WHERE a.published = 1 ${onlyId ? 'AND a.id = ?' : ''}
       ORDER BY a.due_date`
    )
    .bind(studentId, studentId, studentId, ...(onlyId ? [onlyId] : []))
    .all<StudentRow>();
  const clearanceBySemester = new Map<string, Clearance>();
  for (const semesterId of new Set(results.map((r) => r.semester_id))) {
    clearanceBySemester.set(semesterId, (await getClearance(db, studentId, semesterId)).clearance);
  }
  const today = kampalaIsoDate();
  const list = results.map((r) => {
    const clearance = clearanceBySemester.get(r.semester_id)!;
    return {
      id: r.id,
      courseUnitId: r.course_unit_id,
      unitCode: r.unit_code,
      unitTitle: r.unit_title,
      title: r.title,
      type: r.type,
      maxScore: r.max_score,
      weightPercent: r.weight_percent,
      dueDate: r.due_date,
      allowDownload: Boolean(r.allow_download),
      allowCopyPaste: Boolean(r.allow_copy_paste),
      durationMinutes: r.duration_minutes,
      requiredPercent: requiredPercent(r.type, settings),
      yourPercent: clearance.percent,
      cleared: isCleared(r.type, clearance),
      open: today <= r.due_date,
      submittedAt: r.submitted_at,
      score: r.score,
      remarks: r.remarks,
    } satisfies StudentAssessment;
  });
  return { rows: results, list };
}

assessmentRoutes.get('/assessments/me', requireRole('student'), async (c) => {
  const { list } = await studentAssessments(c.env.DB, signedInUser(c).id);
  return c.json({ assessments: list });
});

async function clearedPaper(db: D1Database, studentId: string, id: string) {
  const { rows, list } = await studentAssessments(db, studentId, id);
  if (!list.length) throw new ApiError(404, 'This assessment is not available to you.', 'not_found');
  const assessment = list[0];
  if (!assessment.cleared) {
    throw new ApiError(
      403,
      `This ${assessment.type === 'exam' ? 'examination' : 'assessment'} needs ${assessment.requiredPercent}% of tuition paid (verified). You have ${assessment.yourPercent}%.`,
      'not_cleared'
    );
  }
  return { assessment, row: rows[0] };
}

assessmentRoutes.get('/assessments/:id/paper', requireRole('student'), async (c) => {
  const student = signedInUser(c);
  const { assessment, row } = await clearedPaper(c.env.DB, student.id, c.req.param('id'));
  const submission = await c.env.DB.prepare('SELECT answer_text, edits, file_name FROM submissions WHERE assessment_id = ? AND student_id = ?')
    .bind(row.id, student.id)
    .first<{ answer_text: string; edits: number; file_name: string | null }>();
  const attempt = row.duration_minutes ? await getAttempt(c.env.DB, row.id, student.id) : null;
  // A timed paper stays hidden until the student presses Start, so nobody can read it ahead of their own clock.
  const needsStart = Boolean(row.duration_minutes) && !attempt && !submission && assessment.open && assessment.score === null;
  const paper: AssessmentPaper = {
    assessment,
    instructions: needsStart ? '' : row.instructions,
    answerText: submission && submission.answer_text !== FILE_ONLY_ANSWER ? submission.answer_text : null,
    submitted: Boolean(submission),
    editsLeft: submission ? Math.max(0, MAX_EDITS - submission.edits) : MAX_EDITS,
    fileName: submission?.file_name ?? null,
    needsStart,
    attempt: attempt ? { startedAt: attempt.started_at, deadlineAt: attempt.deadline_at } : null,
    serverNow: nowIso(),
  };
  return c.json(paper);
});

const MAX_EDITS = MAX_SUBMISSION_EDITS;

interface AttemptRow {
  started_at: string;
  deadline_at: string;
}

function getAttempt(db: D1Database, assessmentId: string, studentId: string) {
  return db
    .prepare('SELECT started_at, deadline_at FROM assessment_attempts WHERE assessment_id = ? AND student_id = ?')
    .bind(assessmentId, studentId)
    .first<AttemptRow>();
}

/** Timed assessments: answers are only accepted between Start and the student's own deadline. */
async function requireTimeLeft(db: D1Database, row: AssessmentRow, studentId: string) {
  if (!row.duration_minutes) return;
  const attempt = await getAttempt(db, row.id, studentId);
  if (!attempt) throw new ApiError(400, 'This assessment is timed. Press Start first.', 'not_started');
  if (Date.now() > Date.parse(attempt.deadline_at) + TIMER_GRACE_SECONDS * 1000) {
    throw new ApiError(400, 'Your time is up, so answers can no longer be submitted.', 'time_up');
  }
}

/** Starts this student's clock. Safe to call again: the first start time is kept. */
assessmentRoutes.post('/assessments/:id/start', requireRole('student'), async (c) => {
  const student = signedInUser(c);
  const { assessment, row } = await clearedPaper(c.env.DB, student.id, c.req.param('id'));
  if (!row.duration_minutes) throw new ApiError(400, 'This assessment is not timed.', 'not_timed');
  if (!assessment.open) throw new ApiError(400, `Submissions closed after ${assessment.dueDate}.`, 'closed');
  if (assessment.score !== null) throw new ApiError(400, 'This has already been marked.', 'graded');
  let attempt = await getAttempt(c.env.DB, row.id, student.id);
  if (!attempt) {
    const started = Date.now();
    const deadline = attemptDeadlineMs(started, row.duration_minutes, row.due_date);
    await c.env.DB.prepare(
      `INSERT INTO assessment_attempts (assessment_id, student_id, started_at, deadline_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (assessment_id, student_id) DO NOTHING`
    )
      .bind(row.id, student.id, new Date(started).toISOString(), new Date(deadline).toISOString())
      .run();
    attempt = (await getAttempt(c.env.DB, row.id, student.id))!;
    await audit(c.env.DB, student.id, 'assessment.start', { type: 'assessment', id: row.id });
  }
  return c.json({ ok: true, startedAt: attempt.started_at, deadlineAt: attempt.deadline_at, serverNow: nowIso() });
});

/** After the first submission a student may change it twice; the third change is refused. */
async function useEdit(db: D1Database, assessmentId: string, studentId: string) {
  const existing = await db.prepare('SELECT edits FROM submissions WHERE assessment_id = ? AND student_id = ?').bind(assessmentId, studentId).first<{ edits: number }>();
  if (existing && existing.edits >= MAX_EDITS) {
    throw new ApiError(400, 'You have used both chances to edit and submit again.', 'edits_used');
  }
  return existing;
}

/** The completed answer sheet (Word or PDF), uploaded after downloading and filling it in. */
assessmentRoutes.put('/assessments/:id/answer-file', requireRole('student'), async (c) => {
  const student = signedInUser(c);
  const { assessment, row } = await clearedPaper(c.env.DB, student.id, c.req.param('id'));
  if (!assessment.open) throw new ApiError(400, `Submissions closed after ${assessment.dueDate}.`, 'closed');
  if (assessment.score !== null) throw new ApiError(400, 'This has already been marked, so it can no longer change.', 'graded');
  const name = (c.req.query('name') ?? '').replace(/[^\w.\- ]/g, '_').slice(-80);
  if (!/\.(docx?|pdf)$/i.test(name)) throw new ApiError(400, 'Upload a Word (.doc, .docx) or PDF file.', 'bad_file');
  const limit = 10 * 1024 * 1024;
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength === 0) throw new ApiError(400, 'The file is empty.', 'empty');
  if (bytes.byteLength > limit) throw new ApiError(413, 'The limit is 10 MB per file.', 'too_large');
  await requireTimeLeft(c.env.DB, row, student.id);
  const existing = await useEdit(c.env.DB, row.id, student.id);
  const key = `answers/${row.id}/${student.id}/${name}`;
  await c.env.FILES.put(key, bytes, { httpMetadata: { contentType: 'application/octet-stream' } });
  const now = nowIso();
  await c.env.DB.prepare(
    `INSERT INTO submissions (assessment_id, student_id, answer_text, submitted_at, updated_at, file_key, file_name)
     VALUES (?, ?, '${FILE_ONLY_ANSWER}', ?, ?, ?, ?)
     ON CONFLICT (assessment_id, student_id) DO UPDATE SET file_key = excluded.file_key, file_name = excluded.file_name, updated_at = excluded.updated_at${existing ? ', edits = edits + 1' : ''}`
  )
    .bind(row.id, student.id, now, now, key, name)
    .run();
  await audit(c.env.DB, student.id, 'submission.file', { type: 'assessment', id: row.id });
  return c.json({ ok: true });
});

assessmentRoutes.get('/assessments/:id/answer-file/:studentId', requireRole('lecturer', 'admin'), async (c) => {
  const row = await staffAssessment(c, signedInUser(c), c.req.param('id'));
  const sub = await c.env.DB.prepare('SELECT file_key, file_name FROM submissions WHERE assessment_id = ? AND student_id = ?')
    .bind(row.id, c.req.param('studentId'))
    .first<{ file_key: string | null; file_name: string | null }>();
  const file = sub?.file_key ? await c.env.FILES.get(sub.file_key) : null;
  if (!file) throw new ApiError(404, 'No file was uploaded.', 'not_found');
  return c.body(file.body, 200, {
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${sub!.file_name}"`,
    'X-Content-Type-Options': 'nosniff',
  });
});

assessmentRoutes.put('/assessments/:id/submission', requireRole('student'), async (c) => {
  const student = signedInUser(c);
  const { answerText } = await readJson(c, z.object({ answerText: z.string().trim().min(1, 'Write your answers first.').max(50_000) }));
  const { assessment, row } = await clearedPaper(c.env.DB, student.id, c.req.param('id'));
  if (!assessment.open) throw new ApiError(400, `Submissions closed after ${assessment.dueDate}.`, 'closed');
  if (assessment.score !== null) throw new ApiError(400, 'This has already been marked, so the answers can no longer change.', 'graded');
  const now = nowIso();
  await requireTimeLeft(c.env.DB, row, student.id);
  await useEdit(c.env.DB, row.id, student.id);
  await c.env.DB.prepare(
    `INSERT INTO submissions (assessment_id, student_id, answer_text, submitted_at, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (assessment_id, student_id) DO UPDATE SET answer_text = excluded.answer_text, updated_at = excluded.updated_at, edits = edits + 1`
  )
    .bind(row.id, student.id, answerText, now, now)
    .run();
  await audit(c.env.DB, student.id, 'submission.save', { type: 'assessment', id: row.id });
  return c.json({ ok: true });
});

assessmentRoutes.get('/grades/me', requireRole('student'), async (c) => {
  const student = signedInUser(c);
  const { results } = await c.env.DB.prepare(
    `SELECT cu.id AS unit_id, cu.code, cu.title AS unit_title, cu.credits, sem.name AS semester_name,
            a.id, a.title, a.type, a.max_score, a.weight_percent, g.score
     FROM grades g
     JOIN assessments a ON a.id = g.assessment_id AND a.published = 1
     JOIN course_units cu ON cu.id = a.course_unit_id
     JOIN semesters sem ON sem.id = cu.semester_id
     WHERE g.student_id = ?
     ORDER BY sem.start_date DESC, cu.code, a.due_date`
  )
    .bind(student.id)
    .all<{ unit_id: string; code: string; unit_title: string; credits: number; semester_name: string; id: string; title: string; type: AssessmentType; max_score: number; weight_percent: number; score: number }>();

  const byUnit = new Map<string, StudentUnitResult>();
  for (const r of results) {
    const unit = byUnit.get(r.unit_id) ?? {
      courseUnitId: r.unit_id,
      unitCode: r.code,
      unitTitle: r.unit_title,
      credits: r.credits,
      semesterName: r.semester_name,
      items: [],
      percent: null,
      letter: null,
    };
    unit.items.push({
      id: r.id,
      title: r.title,
      type: r.type,
      maxScore: r.max_score,
      weightPercent: r.weight_percent,
      score: r.score,
      percent: Math.round((r.score / r.max_score) * 1000) / 10,
    });
    byUnit.set(r.unit_id, unit);
  }
  for (const unit of byUnit.values()) {
    const weight = unit.items.reduce((s, i) => s + i.weightPercent, 0);
    const pct =
      weight > 0
        ? unit.items.reduce((s, i) => s + i.percent * i.weightPercent, 0) / weight
        : unit.items.reduce((s, i) => s + i.percent, 0) / unit.items.length;
    unit.percent = Math.round(pct * 10) / 10;
    unit.letter = letterGrade(unit.percent);
  }
  return c.json({ results: [...byUnit.values()] });
});
