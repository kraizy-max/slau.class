import { describe, expect, it } from 'vitest';
import { Client, signedIn } from './helpers';

describe('admin area is enforced on the server', () => {
  it('refuses students, lecturers and anonymous callers', async () => {
    const { client: student } = await signedIn('student');
    const { client: lecturer } = await signedIn('lecturer');
    for (const client of [student, lecturer]) {
      expect((await client.get('/api/admin/users')).status).toBe(403);
      expect((await client.put('/api/admin/settings', { examClearancePercent: 10 })).status).toBe(403);
      expect((await client.post('/api/admin/users', { role: 'admin', displayName: 'Me', email: 'x@y.z' })).status).toBe(403);
    }
    expect((await new Client().get('/api/admin/users')).status).toBe(401);
  });

  it('changes university settings and every signed-in user sees them', async () => {
    const { client: admin } = await signedIn('admin');
    const res = await admin.put('/api/admin/settings', { examClearancePercent: 75 });
    expect(res.status).toBe(200);
    const { client: student } = await signedIn('student');
    const me = (await (await student.get('/api/me')).json()) as { settings: { examClearancePercent: number } };
    expect(me.settings.examClearancePercent).toBe(75);
    expect((await admin.put('/api/admin/settings', { examClearancePercent: 120 })).status).toBe(400);
  });
});

describe('user management', () => {
  it('renames the administrator without touching their sign-in (issue 9)', async () => {
    const { client, user } = await signedIn('admin');
    const res = await client.patch(`/api/admin/users/${user.id}`, { displayName: 'Nakato Sarah' });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { user: { displayName: string } }).user.displayName).toBe('Nakato Sarah');
    const again = await new Client().post('/api/auth/login', { identifier: user.email, password: 'correct-horse' });
    expect(again.status).toBe(200);
  });

  it('will not let an admin lock themselves out', async () => {
    const { client, user } = await signedIn('admin');
    expect((await client.patch(`/api/admin/users/${user.id}`, { role: 'student', regNumber: 'BAIT/1/1' })).status).toBe(400);
    expect((await client.patch(`/api/admin/users/${user.id}`, { status: 'disabled' })).status).toBe(400);
  });

  it('disabling an account signs that person out immediately', async () => {
    const { client: admin } = await signedIn('admin');
    const { client: student, user } = await signedIn('student');
    expect((await student.get('/api/me')).status).toBe(200);
    expect((await admin.patch(`/api/admin/users/${user.id}`, { status: 'disabled' })).status).toBe(200);
    expect((await student.get('/api/me')).status).toBe(401);
  });

  it('rejects a student registration number without a known programme code', async () => {
    const { client } = await signedIn('admin');
    const res = await client.post('/api/admin/users', { role: 'student', displayName: 'No Code', regNumber: 'XYZ/2025/1' });
    expect(res.status).toBe(400);
  });

  it('rejects duplicate emails with a clear message', async () => {
    const { client } = await signedIn('admin');
    await client.post('/api/admin/users', { role: 'lecturer', displayName: 'First', email: 'dup@slau.ac.ug' });
    const res = await client.post('/api/admin/users', { role: 'lecturer', displayName: 'Second', email: 'DUP@slau.ac.ug' });
    expect(res.status).toBe(409);
  });
});
