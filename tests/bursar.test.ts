import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { AdminTuitionRow, BursaryRecord, FinanceSummary, ProgrammeFeeRow, SessionUser, StudentTuition } from '../shared/types';
import { hashPassword } from '../worker/lib/crypto';
import { Client, makeUser, signedIn } from './helpers';

let refCounter = 0;
const ref = () => `BUR-2026-${String((refCounter += 1)).padStart(5, '0')}`;

async function activeSemesterId() {
  return (await env.DB.prepare('SELECT id FROM semesters WHERE is_active = 1').first<{ id: string }>())!.id;
}

async function myTuition(client: Client): Promise<StudentTuition> {
  const res = await client.get('/api/payments/me');
  expect(res.status).toBe(200);
  return (await res.json()) as StudentTuition;
}

/** A student in `programme`, with a registration number that is unique within this file. */
async function studentIn(programme: string, seq: number) {
  const user = await makeUser({ role: 'student', password: 'correct-horse', regNumber: `${programme}/2026/${String(900 + seq)}` });
  const client = new Client();
  const res = await client.post('/api/auth/login', { identifier: user.regNumber, password: 'correct-horse' });
  expect(res.status).toBe(200);
  return { client, user };
}

describe('the bursar account', () => {
  it('is reported as role "bursar" and is not an administrator', async () => {
    const { client } = await signedIn('bursar');
    const me = (await (await client.get('/api/me')).json()) as { user: SessionUser };
    expect(me.user.role).toBe('bursar');
  });

  it('can verify payments, set fees and record bursaries', async () => {
    const bursar = (await signedIn('bursar')).client;
    const { client: student, user } = await studentIn('BBA', 1);
    expect((await student.post('/api/payments', { amount: 100_000, method: 'mobile_money', reference: ref(), paidOn: '2026-12-01' })).status).toBe(201);

    const list = (await (await bursar.get('/api/finance/payments?status=pending')).json()) as { payments: Array<{ id: string; studentId: string }> };
    const pending = list.payments.find((p) => p.studentId === user.id)!;
    expect((await bursar.post(`/api/finance/payments/${pending.id}/approve`)).status).toBe(200);

    expect((await bursar.put(`/api/finance/tuition/${user.id}`, { fee: 1_000_000, manualClearance: false })).status).toBe(200);
    const t = await myTuition(student);
    expect(t.clearance.paid).toBe(100_000);
    expect(t.clearance.percent).toBe(10);
  });

  it('is kept out of everything that is not about fees', async () => {
    const bursar = (await signedIn('bursar')).client;
    for (const path of ['/api/admin/users', '/api/admin/settings', '/api/admin/attendance/missing', '/api/course-units', '/api/materials']) {
      expect((await bursar.get(path)).status, path).toBe(403);
    }
    expect((await bursar.post('/api/semesters', { name: 'Sneaky Semester' })).status).toBe(403);
    expect((await bursar.post('/api/admin/users', { role: 'admin', displayName: 'Mallory', email: 'mallory@slau.ac.ug' })).status).toBe(403);
  });

  it('students and lecturers cannot use the finance routes', async () => {
    for (const role of ['student', 'lecturer'] as const) {
      const { client } = await signedIn(role);
      for (const path of ['/api/finance/summary', '/api/finance/programme-fees', '/api/finance/bursaries', '/api/finance/tuition', '/api/finance/payments']) {
        expect((await client.get(path)).status, `${role} ${path}`).toBe(403);
      }
      expect((await client.post('/api/finance/bursaries', { regNumber: 'BAIT/2025/001', sponsorName: 'Me', percent: 100 })).status).toBe(403);
      expect((await client.put('/api/finance/programme-fees/BAIT', { fee: 1000 })).status).toBe(403);
    }
  });

  it('an administrator can create a bursar, and the account signs in as a bursar', async () => {
    const { client: admin } = await signedIn('admin');
    const res = await admin.post('/api/admin/users', { role: 'bursar', displayName: 'Bursar Grace', email: 'grace.bursar@slau.ac.ug' });
    expect(res.status).toBe(201);
    const created = (await res.json()) as { user: SessionUser };
    expect(created.user.role).toBe('bursar');

    const list = (await (await admin.get('/api/admin/users?role=bursar')).json()) as { users: SessionUser[] };
    expect(list.users.some((u) => u.email === 'grace.bursar@slau.ac.ug')).toBe(true);
    const admins = (await (await admin.get('/api/admin/users?role=admin')).json()) as { users: SessionUser[] };
    expect(admins.users.some((u) => u.email === 'grace.bursar@slau.ac.ug')).toBe(false);

    // Give the new account a known password (the default password comes from deployment config), then sign in.
    await env.DB.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?')
      .bind(await hashPassword('correct-horse'), created.user.id)
      .run();
    const grace = new Client();
    expect((await grace.post('/api/auth/login', { identifier: 'grace.bursar@slau.ac.ug', password: 'correct-horse' })).status).toBe(200);
    expect((((await (await grace.get('/api/me')).json()) as { user: SessionUser }).user).role).toBe('bursar');
    const patch = await admin.patch(`/api/admin/users/${created.user.id}`, { role: 'lecturer' });
    expect(patch.status).toBe(200);
    expect(((await patch.json()) as { user: SessionUser }).user.role).toBe('lecturer');
  });

  it('shows up to students as a contact the student can message', async () => {
    const { client: student } = await signedIn('student');
    const bursar = await makeUser({ role: 'bursar', name: 'Bursar Contact', password: 'correct-horse' });
    const contacts = (await (await student.get('/api/messages/contacts')).json()) as { contacts: Array<{ id: string; role: string; detail: string }> };
    const found = contacts.contacts.find((c) => c.id === bursar.id);
    expect(found?.role).toBe('bursar');
    expect(found?.detail).toBe('Bursar');
  });
});

describe('tuition per programme', () => {
  it('a programme fee applies to its students, a student fee overrides it, and clearing it falls back to the default', async () => {
    const bursar = (await signedIn('bursar')).client;
    const { client: s1, user: u1 } = await studentIn('BSTAT', 1);
    const { client: s2, user: u2 } = await studentIn('BSTAT', 2);

    const set = await bursar.put('/api/finance/programme-fees/BSTAT', { fee: 1_800_000 });
    expect(set.status).toBe(200);
    expect((await myTuition(s1)).clearance.fee).toBe(1_800_000);
    expect((await myTuition(s1)).feeSource).toBe('programme');

    await bursar.put(`/api/finance/tuition/${u2.id}`, { fee: 900_000, manualClearance: false });
    const own = await myTuition(s2);
    expect(own.clearance.fee).toBe(900_000);
    expect(own.feeSource).toBe('student');

    const rows = (await (await bursar.get('/api/finance/programme-fees')).json()) as { rows: ProgrammeFeeRow[] };
    const bstat = rows.rows.find((r) => r.programmeCode === 'BSTAT')!;
    expect(bstat.fee).toBe(1_800_000);
    expect(bstat.students).toBeGreaterThanOrEqual(2);

    const tuition = (await (await bursar.get(`/api/finance/tuition?q=${u1.regNumber}`)).json()) as { rows: AdminTuitionRow[] };
    expect(tuition.rows[0].feeSource).toBe('programme');

    expect((await bursar.put('/api/finance/programme-fees/BSTAT', { fee: null })).status).toBe(200);
    const cleared = await myTuition(s1);
    expect(cleared.feeSource).toBe('default');
    expect(cleared.usesDefaultFee).toBe(true);
  });

  it('rejects silly fees and unknown programmes', async () => {
    const bursar = (await signedIn('bursar')).client;
    expect((await bursar.put('/api/finance/programme-fees/BSTAT', { fee: 5 })).status).toBe(400);
    expect((await bursar.put('/api/finance/programme-fees/BSTAT', { fee: 1_000_000_000 })).status).toBe(400);
    expect((await bursar.put('/api/finance/programme-fees/NOPE', { fee: 1_000_000 })).status).toBe(404);
  });
});

describe('bursaries', () => {
  async function setup(seq: number) {
    const bursar = (await signedIn('bursar')).client;
    const { client: student, user } = await studentIn('BMF', seq);
    expect((await bursar.put(`/api/finance/tuition/${user.id}`, { fee: 2_000_000, manualClearance: false })).status).toBe(200);
    return { bursar, student, user };
  }

  async function pay(bursar: Client, student: Client, userId: string, amount: number) {
    expect((await student.post('/api/payments', { amount, method: 'bank_transfer', reference: ref(), paidOn: '2026-12-01' })).status).toBe(201);
    const list = (await (await bursar.get('/api/finance/payments?status=pending')).json()) as { payments: Array<{ id: string; studentId: string }> };
    const p = list.payments.find((x) => x.studentId === userId)!;
    expect((await bursar.post(`/api/finance/payments/${p.id}/approve`)).status).toBe(200);
  }

  it('a 50% bursary counts as half the fee, before the student pays anything', async () => {
    const { bursar, student, user } = await setup(1);
    const res = await bursar.post('/api/finance/bursaries', { regNumber: user.regNumber, sponsorName: 'Ministry of Education', percent: 50, note: 'Award MOE/114' });
    expect(res.status).toBe(201);

    const t = await myTuition(student);
    expect(t.clearance.paid).toBe(0);
    expect(t.clearance.bursaryPercent).toBe(50);
    expect(t.clearance.bursary).toBe(1_000_000);
    expect(t.clearance.percent).toBe(50);
    expect(t.clearance.balance).toBe(1_000_000);
    expect(t.clearance.coursework).toBe(true); // 50% needed for coursework
    expect(t.clearance.exam).toBe(false); // 80% needed for exams
    expect(t.bursaries).toEqual([{ sponsorName: 'Ministry of Education', percent: 50 }]);

    // The student then pays 30% of the fee themselves: 80% covered, exams open.
    await pay(bursar, student, user.id, 600_000);
    const after = await myTuition(student);
    expect(after.clearance.percent).toBe(80);
    expect(after.clearance.exam).toBe(true);
    expect(after.clearance.balance).toBe(400_000);
    expect(after.clearance.paid).toBe(600_000); // "paid" stays real money only
  });

  it('a 100% bursary clears the student fully', async () => {
    const { bursar, student, user } = await setup(2);
    expect((await bursar.post('/api/finance/bursaries', { regNumber: user.regNumber, sponsorName: 'Full Scholarship Fund', percent: 100 })).status).toBe(201);
    const t = await myTuition(student);
    expect(t.clearance.percent).toBe(100);
    expect(t.clearance.balance).toBe(0);
    expect(t.clearance.exam).toBe(true);
  });

  it('several sponsors add up, but never past 100%', async () => {
    const { bursar, student, user } = await setup(3);
    expect((await bursar.post('/api/finance/bursaries', { regNumber: user.regNumber, sponsorName: 'Sponsor A', percent: 60 })).status).toBe(201);
    expect((await bursar.post('/api/finance/bursaries', { regNumber: user.regNumber, sponsorName: 'Sponsor B', percent: 30 })).status).toBe(201);
    const over = await bursar.post('/api/finance/bursaries', { regNumber: user.regNumber, sponsorName: 'Sponsor C', percent: 20 });
    expect(over.status).toBe(409);
    expect(((await over.json()) as { error: string }).error).toContain('10%');
    expect((await myTuition(student)).clearance.bursaryPercent).toBe(90);
    expect((await bursar.post('/api/finance/bursaries', { regNumber: user.regNumber, sponsorName: 'Zero', percent: 0 })).status).toBe(400);
    expect((await bursar.post('/api/finance/bursaries', { regNumber: user.regNumber, sponsorName: 'Over', percent: 101 })).status).toBe(400);
    expect((await bursar.post('/api/finance/bursaries', { regNumber: user.regNumber, sponsorName: '', percent: 5 })).status).toBe(400);
    expect((await bursar.post('/api/finance/bursaries', { regNumber: 'BMF/2026/999999', sponsorName: 'Nobody', percent: 5 })).status).toBe(404);
  });

  it('lists bursaries with the amount, and removing one takes the cover away', async () => {
    const { bursar, student, user } = await setup(4);
    await bursar.post('/api/finance/bursaries', { regNumber: user.regNumber, sponsorName: 'Rotary Club', percent: 25 });
    const list = (await (await bursar.get(`/api/finance/bursaries?q=${user.regNumber}`)).json()) as { bursaries: BursaryRecord[] };
    expect(list.bursaries).toHaveLength(1);
    expect(list.bursaries[0]).toMatchObject({ sponsorName: 'Rotary Club', percent: 25, amount: 500_000, studentId: user.id });

    expect((await bursar.request('DELETE', `/api/finance/bursaries/${list.bursaries[0].id}`)).status).toBe(200);
    const t = await myTuition(student);
    expect(t.clearance.bursaryPercent).toBe(0);
    expect(t.clearance.percent).toBe(0);
    expect(t.bursaries).toEqual([]);
    expect((await bursar.request('DELETE', `/api/finance/bursaries/${list.bursaries[0].id}`)).status).toBe(404);
  });

  it('tells the student when a bursary is added', async () => {
    const { bursar, student, user } = await setup(5);
    await bursar.post('/api/finance/bursaries', { regNumber: user.regNumber, sponsorName: 'Church Fund', percent: 40 });
    const res = await student.get('/api/notifications');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { notifications: Array<{ title: string; body: string }> };
    expect(body.notifications.some((n) => n.title === 'Bursary recorded' && n.body.includes('Church Fund') && n.body.includes('40%'))).toBe(true);
  });

  it('feeds the overview totals', async () => {
    const { bursar, user } = await setup(6);
    await bursar.post('/api/finance/bursaries', { regNumber: user.regNumber, sponsorName: 'Overview Sponsor', percent: 50 });
    const res = await bursar.get('/api/finance/summary');
    expect(res.status).toBe(200);
    const s = (await res.json()) as FinanceSummary;
    expect(s.students).toBeGreaterThan(0);
    expect(s.withBursary).toBeGreaterThanOrEqual(1);
    expect(s.bursary).toBeGreaterThanOrEqual(1_000_000);
    const line = s.byProgramme.find((r) => r.key === 'BMF')!;
    expect(line.students).toBeGreaterThanOrEqual(1);
    expect(line.expected).toBeGreaterThanOrEqual(2_000_000);
    const semester = await activeSemesterId();
    expect(s.semesterId).toBe(semester);
  });
});
