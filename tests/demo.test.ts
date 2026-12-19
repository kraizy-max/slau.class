import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { AttendanceRecordView, CourseUnit, MaterialView, StudentAssessment, StudentTuition, StudentUnitResult } from '../shared/types';
import { Client, makeUser, signedIn } from './helpers';

async function counts(admin: Client) {
  return ((await (await admin.get('/api/admin/demo')).json()) as { loaded: boolean; counts: Record<string, number> });
}

describe('issue 6: demo data', () => {
  it('only administrators can load or remove it', async () => {
    const { client: lecturer, user } = await signedIn('lecturer');
    const { client: student } = await signedIn('student');
    for (const c of [lecturer, student]) {
      expect((await c.post('/api/admin/demo', { studentRegNumber: 'BAIT/1/1', lecturerId: user.id })).status).toBe(403);
      expect((await c.request('DELETE', '/api/admin/demo')).status).toBe(403);
    }
  });

  it('loads everything the brief asks for, without duplicates, and removes only what it added', async () => {
    const { client: admin } = await signedIn('admin');
    const { client: student, user: studentUser } = await signedIn('student');
    const lecturer = await makeUser({ role: 'lecturer' });

    // Real data that must survive removal.
    const semesterId = (await env.DB.prepare('SELECT id FROM semesters WHERE is_active = 1').first<{ id: string }>())!.id;
    const real = await admin.post('/api/course-units', {
      code: 'BAIT1201', title: 'Real unit', programmeCode: 'BAIT', semesterId, credits: 3,
      scheduleDay: 'Friday', startTime: '09:00', endTime: '11:00', room: 'Hall', meetUrl: '', lecturerId: lecturer.id,
    });
    const realUnit = ((await real.json()) as { unit: CourseUnit }).unit;
    await student.post('/api/enrollments', { courseUnitIds: [realUnit.id] });
    await student.post('/api/payments', { amount: 50_000, method: 'mobile_money', reference: 'REAL-REF-1', paidOn: '2026-12-01' });

    const load = () => admin.post('/api/admin/demo', { studentRegNumber: studentUser.regNumber, lecturerId: lecturer.id });
    expect((await load()).status).toBe(200);
    const first = await counts(admin);
    expect((await load()).status).toBe(200); // run twice
    const second = await counts(admin);
    expect(second.counts).toEqual(first.counts);
    expect(first.counts).toMatchObject({ course_units: 4, enrollments: 4, class_sessions: 24, attendance: 24, materials: 3, payments: 3, grades: 2, assessments: 3 });

    // What the student sees.
    const units = ((await (await student.get('/api/course-units')).json()) as { units: CourseUnit[] }).units.filter((u) => u.id.startsWith('demo-'));
    expect(units).toHaveLength(4);
    expect(units.every((u) => u.enrolled && u.meetUrl?.startsWith('https://meet.google.com/') && u.room)).toBe(true);

    const attendance = ((await (await student.get('/api/attendance/me')).json()) as { records: AttendanceRecordView[] }).records;
    const byWeek = new Map<number, { total: number; present: number }>();
    for (const r of attendance.filter((a) => a.courseUnitId.startsWith('demo-'))) {
      const w = byWeek.get(r.weekNumber) ?? { total: 0, present: 0 };
      w.total += 1;
      if (r.status !== 'absent') w.present += 1;
      byWeek.set(r.weekNumber, w);
    }
    const rates = [...byWeek.values()].map((w) => (w.present / w.total) * 100);
    expect(rates.some((r) => r > 80)).toBe(true);
    expect(rates.some((r) => r < 50)).toBe(true);

    const results = ((await (await student.get('/api/grades/me')).json()) as { results: StudentUnitResult[] }).results;
    expect(results.flatMap((r) => r.items).filter((i) => i.type === 'coursework')).toHaveLength(2);
    const assessments = ((await (await student.get('/api/assessments/me')).json()) as { assessments: StudentAssessment[] }).assessments;
    expect(assessments.filter((a) => a.type === 'exam' && a.open)).toHaveLength(1);

    const materials = ((await (await student.get('/api/materials')).json()) as { materials: MaterialView[] }).materials;
    expect(materials).toHaveLength(3);
    const pdf = await student.get(`/api/materials/${materials[0].id}/download`);
    expect(pdf.status).toBe(200);
    expect(new TextDecoder().decode((await pdf.arrayBuffer()).slice(0, 5))).toBe('%PDF-');

    const tuition = (await (await student.get('/api/payments/me')).json()) as StudentTuition;
    expect(tuition.clearance.paid).toBe(1_600_000);
    expect(tuition.clearance.pending).toBe(400_000 + 50_000);

    // Remove: demo rows and files go; the real unit, registration and payment stay.
    expect((await admin.request('DELETE', '/api/admin/demo')).status).toBe(200);
    const after = await counts(admin);
    expect(after.loaded).toBe(false);
    expect(Object.values(after.counts).every((n) => n === 0)).toBe(true);
    const left = ((await (await student.get('/api/course-units')).json()) as { units: CourseUnit[] }).units;
    expect(left.map((u) => u.id)).toEqual([realUnit.id]);
    const tuitionAfter = (await (await student.get('/api/payments/me')).json()) as StudentTuition;
    expect(tuitionAfter.payments.map((p) => p.reference)).toEqual(['REAL-REF-1']);
    expect(tuitionAfter.clearance.fee).toBeNull(); // the demo fee is gone
    expect((await env.FILES.list({ prefix: 'materials/demo-' })).objects).toHaveLength(0);
  });

  it('leaves a student’s own fee untouched', async () => {
    const { client: admin } = await signedIn('admin');
    const { user } = await signedIn('student');
    const lecturer = await makeUser({ role: 'lecturer' });
    await admin.put(`/api/finance/tuition/${user.id}`, { fee: 1_500_000, manualClearance: false });
    await admin.request('DELETE', '/api/admin/demo');
    expect((await admin.post('/api/admin/demo', { studentRegNumber: user.regNumber, lecturerId: lecturer.id })).status).toBe(200);
    await admin.request('DELETE', '/api/admin/demo');
    const fee = await env.DB.prepare('SELECT fee FROM tuition_accounts WHERE student_id = ?').bind(user.id).first<{ fee: number }>();
    expect(fee?.fee).toBe(1_500_000);
  });
});
