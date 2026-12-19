import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { endOfDueDateMs } from '../shared/academics';
import type { AssessmentPaper, AssessmentView, Register, StudentAssessment, StudentUnitResult } from '../shared/types';
import { Client, createUnitFor, makeUser, signedIn } from './helpers';

let counter = 0;

/** A BAIT lecturer with one unit (Mon 09:00–12:00) and one registered student with a 1,000,000 fee. */
async function classroom() {
  counter += 1;
  const { client: lecturer, user: lecturerUser } = await signedIn('lecturer');
  const unit = await createUnitFor(lecturerUser.id, { code: `BAIT${4000 + counter}` });
  const semesterId = unit.semesterId;
  const { client: student, user: studentUser } = await signedIn('student');
  expect((await student.post('/api/enrollments', { courseUnitIds: [unit.id] })).status).toBe(200);
  const { client: admin } = await signedIn('admin');
  await admin.put(`/api/finance/tuition/${studentUser.id}`, { fee: 1_000_000, manualClearance: false });
  return { lecturer, student, admin, unit, studentUser, semesterId };
}

async function pay(admin: Client, regNumber: string, amount: number) {
  counter += 1;
  const res = await admin.post('/api/finance/payments', { regNumber, amount, method: 'cash', reference: `RCPT-${counter}-${amount}`, paidOn: '2026-12-01' });
  expect(res.status).toBe(201);
}

describe('issue 2: attendance registers', () => {
  it('saves a Meet-report register with its source, who saved it, and a held-session record', async () => {
    const { lecturer, student, unit, studentUser } = await classroom();
    const register = (await (await lecturer.get(`/api/course-units/${unit.id}/register/2026-12-14`)).json()) as Register;
    expect(register.rows.map((r) => r.studentId)).toContain(studentUser.id);
    expect(register.meetMinimumMinutes).toBe(90); // 50% of 180 minutes

    const saved = await lecturer.request('PUT', `/api/course-units/${unit.id}/register/2026-12-14`, {
      meetImportedAt: new Date().toISOString(),
      entries: [{ studentId: studentUser.id, status: 'present', source: 'meet_report', meetMinutes: 171, meetName: 'Kasule Ismail' }],
    });
    expect(saved.status).toBe(200);

    const sessions = (await (await lecturer.get(`/api/course-units/${unit.id}/sessions`)).json()) as {
      sessions: Array<{ sessionDate: string; source: string; presentCount: number; savedByName: string; meetImportedAt: string | null }>;
    };
    expect(sessions.sessions[0]).toMatchObject({ sessionDate: '2026-12-14', source: 'meet_report', presentCount: 1 });
    expect(sessions.sessions[0].meetImportedAt).not.toBeNull();

    const mine = (await (await student.get('/api/attendance/me')).json()) as { records: Array<{ source: string; status: string; meetMinutes: number }> };
    expect(mine.records[0]).toMatchObject({ source: 'meet_report', status: 'present', meetMinutes: 171 });
  });

  it('an absence creates one catch-up summary, even if the register is saved again', async () => {
    const { lecturer, student, unit, studentUser } = await classroom();
    const body = { entries: [{ studentId: studentUser.id, status: 'absent', source: 'manual', note: 'No apology received' }] };
    await lecturer.request('PUT', `/api/course-units/${unit.id}/register/2026-12-07`, body);
    await lecturer.request('PUT', `/api/course-units/${unit.id}/register/2026-12-07`, body);
    const mine = (await (await student.get('/api/attendance/me')).json()) as { missed: Array<{ subject: string; body: string }> };
    expect(mine.missed).toHaveLength(1);
    expect(mine.missed[0].body).toContain('No apology received');
  });

  it('refuses other lecturers, students, future dates, and people not registered for the unit', async () => {
    const { unit, studentUser, lecturer } = await classroom();
    const entries = [{ studentId: studentUser.id, status: 'present', source: 'manual' }];
    const { client: otherLecturer } = await signedIn('lecturer');
    const { client: aStudent } = await signedIn('student');
    expect((await otherLecturer.request('PUT', `/api/course-units/${unit.id}/register/2026-12-14`, { entries })).status).toBe(403);
    expect((await aStudent.request('PUT', `/api/course-units/${unit.id}/register/2026-12-14`, { entries })).status).toBe(403);
    expect((await lecturer.request('PUT', `/api/course-units/${unit.id}/register/2099-01-05`, { entries })).status).toBe(400);
    const outsider = await makeUser({ role: 'student' });
    const res = await lecturer.request('PUT', `/api/course-units/${unit.id}/register/2026-12-14`, {
      entries: [...entries, { studentId: outsider.id, status: 'present', source: 'manual' }],
    });
    expect(res.status).toBe(400);
  });

  it('lists scheduled classes with no register for administrators only', async () => {
    const { admin, lecturer } = await classroom();
    const res = await admin.get('/api/admin/attendance/missing');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { missing: Array<{ unitCode: string; date: string }> };
    expect(Array.isArray(body.missing)).toBe(true);
    expect((await lecturer.get('/api/admin/attendance/missing')).status).toBe(403);
  });
});

describe('issue 4: assessments follow the university-wide clearance', () => {
  async function createAssessment(lecturer: Client, unitId: string, type: string, extra: Record<string, unknown> = {}) {
    const res = await lecturer.post(`/api/course-units/${unitId}/assessments`, {
      title: `${type} 1`,
      type,
      maxScore: 50,
      weightPercent: type === 'exam' ? 60 : 40,
      dueDate: '2099-12-31',
      instructions: 'Q1. Explain a linked list.',
      ...extra,
    });
    expect(res.status, await res.clone().text()).toBe(201);
    return ((await res.json()) as { id: string }).id;
  }

  it('rejects a per-assessment tuition percentage from the lecturer', async () => {
    const { lecturer, unit } = await classroom();
    const res = await lecturer.post(`/api/course-units/${unit.id}/assessments`, {
      title: 'Exam', type: 'exam', maxScore: 100, weightPercent: 60, dueDate: '2099-12-31', minTuitionPercent: 10,
    });
    expect(res.status).toBe(400);
  });

  it('hides the questions and refuses answers until the student is cleared (checked on the server)', async () => {
    const { lecturer, student, admin, unit, studentUser } = await classroom();
    const cw = await createAssessment(lecturer, unit.id, 'coursework');
    const exam = await createAssessment(lecturer, unit.id, 'exam');

    // 0% paid: nothing opens.
    expect((await student.get(`/api/assessments/${cw}/paper`)).status).toBe(403);
    expect((await student.request('PUT', `/api/assessments/${cw}/submission`, { answerText: 'my answer' })).status).toBe(403);

    // 60% paid: coursework (50%) opens, the exam (80%) does not.
    await pay(admin, studentUser.regNumber!, 600_000);
    const paper = await student.get(`/api/assessments/${cw}/paper`);
    expect(paper.status).toBe(200);
    expect(((await paper.json()) as { instructions: string }).instructions).toContain('linked list');
    expect((await student.request('PUT', `/api/assessments/${cw}/submission`, { answerText: 'A chain of nodes.' })).status).toBe(200);
    expect((await student.get(`/api/assessments/${exam}/paper`)).status).toBe(403);

    // The admin lowers the exam threshold to 60%: the same exam opens at once.
    await admin.put('/api/admin/settings', { examClearancePercent: 60 });
    expect((await student.get(`/api/assessments/${exam}/paper`)).status).toBe(200);
    const list = (await (await student.get('/api/assessments/me')).json()) as { assessments: StudentAssessment[] };
    expect(list.assessments.find((a) => a.id === exam)!.requiredPercent).toBe(60);
    const lecturerView = (await (await lecturer.get(`/api/course-units/${unit.id}/assessments`)).json()) as { assessments: AssessmentView[] };
    expect(lecturerView.assessments.find((a) => a.id === exam)!.requiredPercent).toBe(60);
    await admin.put('/api/admin/settings', { examClearancePercent: 80 });
  });

  it('closes submissions after the due date', async () => {
    const { lecturer, student, admin, unit, studentUser } = await classroom();
    await pay(admin, studentUser.regNumber!, 1_000_000);
    const past = await createAssessment(lecturer, unit.id, 'quiz', { dueDate: '2020-01-01' });
    expect((await student.request('PUT', `/api/assessments/${past}/submission`, { answerText: 'late' })).status).toBe(400);
  });
});

describe('grades', () => {
  it('lecturers mark registered students; students see their weighted result and letter grade', async () => {
    const { lecturer, student, admin, unit, studentUser } = await classroom();
    await pay(admin, studentUser.regNumber!, 1_000_000);
    const make = async (type: string, weight: number) => {
      const res = await lecturer.post(`/api/course-units/${unit.id}/assessments`, {
        title: type, type, maxScore: 50, weightPercent: weight, dueDate: '2099-12-31',
      });
      return ((await res.json()) as { id: string }).id;
    };
    const cw = await make('coursework', 40);
    const exam = await make('exam', 60);

    expect((await lecturer.request('PUT', `/api/assessments/${cw}/grades`, { grades: [{ studentId: studentUser.id, score: 60 }] })).status).toBe(400); // above max
    expect((await lecturer.request('PUT', `/api/assessments/${cw}/grades`, { grades: [{ studentId: studentUser.id, score: 45 }] })).status).toBe(200); // 90%
    expect((await lecturer.request('PUT', `/api/assessments/${exam}/grades`, { grades: [{ studentId: studentUser.id, score: 35, remarks: 'Good' }] })).status).toBe(200); // 70%

    const { client: otherLecturer } = await signedIn('lecturer');
    expect((await otherLecturer.request('PUT', `/api/assessments/${cw}/grades`, { grades: [{ studentId: studentUser.id, score: 1 }] })).status).toBe(403);
    expect((await student.request('PUT', `/api/assessments/${cw}/grades`, { grades: [{ studentId: studentUser.id, score: 50 }] })).status).toBe(403);

    const results = (await (await student.get('/api/grades/me')).json()) as { results: StudentUnitResult[] };
    const mine = results.results.find((r) => r.courseUnitId === unit.id)!;
    expect(mine.percent).toBe(78); // 0.4 × 90 + 0.6 × 70
    expect(mine.letter).toBe('B+');

    // Once marked, the answers are locked.
    expect((await student.request('PUT', `/api/assessments/${cw}/submission`, { answerText: 'changed' })).status).toBe(400);
  });
});

describe('timed assessments', () => {
  async function timed(extra: Record<string, unknown> = {}) {
    const ctx = await classroom();
    await pay(ctx.admin, ctx.studentUser.regNumber!, 1_000_000);
    const res = await ctx.lecturer.post(`/api/course-units/${ctx.unit.id}/assessments`, {
      title: 'Timed quiz', type: 'quiz', maxScore: 20, weightPercent: 10, dueDate: '2099-12-31',
      instructions: 'Q1. Define a stack.', durationMinutes: 45, ...extra,
    });
    expect(res.status, await res.clone().text()).toBe(201);
    return { ...ctx, id: ((await res.json()) as { id: string }).id };
  }
  const paperOf = async (c: Client, id: string) => (await (await c.get(`/api/assessments/${id}/paper`)).json()) as AssessmentPaper;

  it('hides the questions until Start, then runs a clock the server keeps', async () => {
    const { student, id } = await timed();
    const before = await paperOf(student, id);
    expect(before.needsStart).toBe(true);
    expect(before.instructions).toBe('');
    expect(before.attempt).toBeNull();

    const start = await student.post(`/api/assessments/${id}/start`);
    expect(start.status).toBe(200);
    const first = (await start.json()) as { startedAt: string; deadlineAt: string };
    expect(Date.parse(first.deadlineAt) - Date.parse(first.startedAt)).toBe(45 * 60_000);

    // Starting again keeps the original clock.
    const again = (await (await student.post(`/api/assessments/${id}/start`)).json()) as { startedAt: string; deadlineAt: string };
    expect(again).toMatchObject({ startedAt: first.startedAt, deadlineAt: first.deadlineAt });

    const after = await paperOf(student, id);
    expect(after.needsStart).toBe(false);
    expect(after.instructions).toContain('stack');
    expect(after.attempt?.deadlineAt).toBe(first.deadlineAt);
  });

  it('refuses answers before Start and after the student’s deadline', async () => {
    const { student, id, studentUser } = await timed();
    const answer = (text: string) => student.request('PUT', `/api/assessments/${id}/submission`, { answerText: text });
    const early = await answer('too early');
    expect(early.status).toBe(400);
    expect(((await early.json()) as { code?: string }).code).toBe('not_started');

    await student.post(`/api/assessments/${id}/start`);
    expect((await answer('in time')).status).toBe(200);

    // Move this student's deadline into the past (beyond the grace period).
    await env.DB.prepare('UPDATE assessment_attempts SET deadline_at = ? WHERE assessment_id = ? AND student_id = ?')
      .bind(new Date(Date.now() - 60_000).toISOString(), id, studentUser.id)
      .run();
    const late = await answer('too late');
    expect(late.status).toBe(400);
    expect(((await late.json()) as { code?: string }).code).toBe('time_up');
    const file = await student.request('PUT', `/api/assessments/${id}/answer-file?name=a.pdf`, new Uint8Array([1, 2, 3]));
    expect(file.status).toBe(400);
    expect(((await file.json()) as { code?: string }).code).toBe('time_up');
  });

  it('never runs past the end of the due date', async () => {
    const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
    const { student, id } = await timed({ dueDate: today, durationMinutes: 600 });
    const { deadlineAt } = (await (await student.post(`/api/assessments/${id}/start`)).json()) as { deadlineAt: string };
    expect(Date.parse(deadlineAt)).toBeLessThanOrEqual(endOfDueDateMs(today));
  });

  it('validates the limit, and locks it once students have submitted', async () => {
    const { lecturer, student, unit, id } = await timed();
    const bad = await lecturer.post(`/api/course-units/${unit.id}/assessments`, {
      title: 'Bad', type: 'quiz', maxScore: 10, weightPercent: 5, dueDate: '2099-12-31', durationMinutes: 0,
    });
    expect(bad.status).toBe(400);

    const body = { title: 'Timed quiz', type: 'quiz', maxScore: 20, weightPercent: 10, dueDate: '2099-12-31', instructions: 'Q1.' };
    expect((await lecturer.patch(`/api/assessments/${id}`, { ...body, durationMinutes: 60 })).status).toBe(200);
    await student.post(`/api/assessments/${id}/start`);
    expect((await student.request('PUT', `/api/assessments/${id}/submission`, { answerText: 'done' })).status).toBe(200);
    expect((await lecturer.patch(`/api/assessments/${id}`, { ...body, durationMinutes: 90 })).status).toBe(409);
    expect((await lecturer.patch(`/api/assessments/${id}`, { ...body, durationMinutes: 60 })).status).toBe(200);
  });

  it('leaves untimed assessments exactly as before', async () => {
    const { student, id } = await timed({ durationMinutes: null });
    const paper = await paperOf(student, id);
    expect(paper.needsStart).toBe(false);
    expect(paper.instructions).toContain('stack');
    expect((await student.post(`/api/assessments/${id}/start`)).status).toBe(400);
    expect((await student.request('PUT', `/api/assessments/${id}/submission`, { answerText: 'ok' })).status).toBe(200);
  });
});
