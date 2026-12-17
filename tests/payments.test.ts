import { describe, expect, it } from 'vitest';
import type { StudentTuition } from '../shared/types';
import { Client, signedIn } from './helpers';

let refCounter = 0;
function ref() {
  refCounter += 1;
  return `TXN-2026-${String(refCounter).padStart(5, '0')}`;
}

async function myTuition(client: Client): Promise<StudentTuition> {
  const res = await client.get('/api/payments/me');
  expect(res.status).toBe(200);
  return (await res.json()) as StudentTuition;
}

async function submit(client: Client, amount: number, reference = ref()) {
  return client.post('/api/payments', { amount, method: 'mobile_money', reference, paidOn: '2026-12-01' });
}

/** A student with a 2,500,000 fee for the active semester, plus a signed-in admin. */
async function setup() {
  const { client: admin } = await signedIn('admin');
  const { client: student, user } = await signedIn('student');
  const res = await admin.put(`/api/finance/tuition/${user.id}`, { fee: 2_500_000, manualClearance: false });
  expect(res.status).toBe(200);
  return { admin, student, user };
}

async function pendingIdFor(admin: Client, studentId: string): Promise<string> {
  const list = (await (await admin.get('/api/finance/payments?status=pending')).json()) as {
    payments: Array<{ id: string; studentId: string }>;
  };
  return list.payments.find((p) => p.studentId === studentId)!.id;
}

describe('issue 1: students cannot clear themselves', () => {
  it('a student-recorded UGX 2,000,000 changes nothing until an admin approves it', async () => {
    const { admin, student, user } = await setup();
    const before = await myTuition(student);
    expect(before.clearance.percent).toBe(0);

    expect((await submit(student, 2_000_000)).status).toBe(201);
    const pending = await myTuition(student);
    expect(pending.clearance.paid).toBe(0);
    expect(pending.clearance.percent).toBe(0);
    expect(pending.clearance.pending).toBe(2_000_000);
    expect(pending.clearance.coursework).toBe(false);
    expect(pending.payments[0].status).toBe('pending');

    expect((await admin.post(`/api/finance/payments/${await pendingIdFor(admin, user.id)}/approve`)).status).toBe(200);
    const after = await myTuition(student);
    expect(after.clearance.paid).toBe(2_000_000);
    expect(after.clearance.percent).toBe(80);
    expect(after.clearance.coursework).toBe(true);
    expect(after.clearance.exam).toBe(true);
    expect(after.payments[0].status).toBe('verified');
  });

  it('the approve endpoint refuses students and lecturers', async () => {
    const { admin, student, user } = await setup();
    await submit(student, 500_000);
    const id = await pendingIdFor(admin, user.id);
    const { client: lecturer } = await signedIn('lecturer');
    for (const client of [student, lecturer]) {
      expect((await client.post(`/api/finance/payments/${id}/approve`)).status).toBe(403);
      expect((await client.post(`/api/finance/payments/${id}/reject`, { reason: 'not valid' })).status).toBe(403);
      expect((await client.put(`/api/finance/tuition/${user.id}`, { fee: 1, manualClearance: true, note: 'x' })).status).toBe(403);
    }
    expect((await new Client().post(`/api/finance/payments/${id}/approve`)).status).toBe(401);
  });

  it('students cannot record a payment as verified or use admin-only methods', async () => {
    const { student } = await setup();
    const res = await student.post('/api/payments', {
      amount: 1_000_000,
      method: 'opening_balance',
      reference: ref(),
      paidOn: '2026-12-01',
      status: 'verified',
    });
    expect(res.status).toBe(400);
  });

  it('rejects a duplicate reference for the same student, but a rejected reference can be reused', async () => {
    const { admin, student, user } = await setup();
    const reference = ref();
    expect((await submit(student, 300_000, reference)).status).toBe(201);
    expect((await submit(student, 300_000, reference.toLowerCase())).status).toBe(409);

    // Another student may coincidentally have the same reference.
    const { client: other } = await signedIn('student');
    expect((await submit(other, 300_000, reference)).status).toBe(201);

    const id = await pendingIdFor(admin, user.id);
    expect((await admin.post(`/api/finance/payments/${id}/reject`, { reason: 'no' })).status).toBe(400); // reason too short
    expect((await admin.post(`/api/finance/payments/${id}/reject`, { reason: 'Amount does not match the bank slip.' })).status).toBe(200);
    const mine = await myTuition(student);
    expect(mine.payments[0].status).toBe('rejected');
    expect(mine.payments[0].rejectionReason).toBe('Amount does not match the bank slip.');
    expect((await submit(student, 250_000, reference)).status).toBe(201);
  });

  it('a payment can only be reviewed once', async () => {
    const { admin, student, user } = await setup();
    await submit(student, 100_000);
    const id = await pendingIdFor(admin, user.id);
    expect((await admin.post(`/api/finance/payments/${id}/approve`)).status).toBe(200);
    expect((await admin.post(`/api/finance/payments/${id}/approve`)).status).toBe(409);
    expect((await admin.post(`/api/finance/payments/${id}/reject`, { reason: 'changed my mind' })).status).toBe(409);
  });
});

describe('issue 5: total paid is always the sum of verified payments', () => {
  it('matches the verified rows exactly, ignoring pending and rejected ones', async () => {
    const { admin, student, user } = await setup();
    await submit(student, 400_000);
    await admin.post(`/api/finance/payments/${await pendingIdFor(admin, user.id)}/approve`);
    await submit(student, 700_000);
    await admin.post(`/api/finance/payments/${await pendingIdFor(admin, user.id)}/reject`, { reason: 'Duplicate of an earlier slip.' });
    await submit(student, 900_000); // stays pending
    // An admin-recorded opening balance is verified at once.
    const recorded = await admin.post('/api/finance/payments', {
      regNumber: user.regNumber,
      amount: 500_000,
      method: 'opening_balance',
      reference: ref(),
      paidOn: '2026-08-01',
    });
    expect(recorded.status).toBe(201);

    const mine = await myTuition(student);
    const verifiedSum = mine.payments.filter((p) => p.status === 'verified').reduce((s, p) => s + p.amount, 0);
    expect(verifiedSum).toBe(900_000);
    expect(mine.clearance.paid).toBe(verifiedSum);
    expect(mine.clearance.pending).toBe(900_000);
    expect(mine.clearance.balance).toBe(2_500_000 - 900_000);

    const table = (await (await admin.get('/api/finance/tuition')).json()) as {
      rows: Array<{ studentId: string; clearance: { paid: number } }>;
    };
    expect(table.rows.find((r) => r.studentId === user.id)!.clearance.paid).toBe(verifiedSum);
  });
});

describe('issue 4: clearance follows the university-wide thresholds', () => {
  it('changing the exam threshold changes every student’s exam clearance at once', async () => {
    const { admin, student, user } = await setup();
    await admin.post('/api/finance/payments', { regNumber: user.regNumber, amount: 1_750_000, method: 'cash', reference: ref(), paidOn: '2026-12-01' });
    let mine = await myTuition(student); // 70%
    expect(mine.clearance.percent).toBe(70);
    expect(mine.clearance.coursework).toBe(true);
    expect(mine.clearance.exam).toBe(false);

    expect((await admin.put('/api/admin/settings', { examClearancePercent: 70 })).status).toBe(200);
    mine = await myTuition(student);
    expect(mine.clearance.exam).toBe(true);
    await admin.put('/api/admin/settings', { examClearancePercent: 80 });
  });

  it('no fee set means not cleared, and manual clearance needs a recorded reason', async () => {
    const { client: admin } = await signedIn('admin');
    const { client: student, user } = await signedIn('student');
    const mine = await myTuition(student);
    expect(mine.clearance.fee).toBeNull();
    expect(mine.clearance.coursework).toBe(false);

    expect((await admin.put(`/api/finance/tuition/${user.id}`, { fee: null, manualClearance: true })).status).toBe(400);
    expect(
      (await admin.put(`/api/finance/tuition/${user.id}`, { fee: null, manualClearance: true, note: 'Sponsored by district bursary' })).status
    ).toBe(200);
    const cleared = await myTuition(student);
    expect(cleared.clearance.exam).toBe(true);
    expect(cleared.clearance.manualClearance).toBe(true);
  });

  it('the default fee applies to students without their own fee', async () => {
    const { client: admin } = await signedIn('admin');
    const { client: student } = await signedIn('student');
    await admin.put('/api/admin/settings', { defaultTuitionFee: 1_800_000 });
    const mine = await myTuition(student);
    expect(mine.clearance.fee).toBe(1_800_000);
    expect(mine.usesDefaultFee).toBe(true);
    await admin.put('/api/admin/settings', { defaultTuitionFee: 0 });
  });
});
