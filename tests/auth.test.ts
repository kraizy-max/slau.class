import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { createSetupLink } from '../worker/lib/tokens';
import { Client, makeUser, signedIn } from './helpers';

describe('password sign-in', () => {
  it('signs a student in by registration number, case-insensitively', async () => {
    await makeUser({ role: 'student', regNumber: 'BAIT/2025/777', password: 'student-pass' });
    const client = new Client();
    const res = await client.post('/api/auth/login', { identifier: ' bait/2025/777 ', password: 'student-pass' });
    expect(res.status).toBe(200);
    const me = await client.get('/api/me');
    expect(me.status).toBe(200);
    const body = (await me.json()) as { user: { role: string }; settings: { activeSemester: string } };
    expect(body.user.role).toBe('student');
    expect(body.settings.activeSemester).toBe('Semester One, 2026/2027');
  });

  it('signs staff in by email and never returns the password hash', async () => {
    await makeUser({ role: 'lecturer', email: 'Isma@SLAU.ac.ug', password: 'lecturer-pass' });
    const client = new Client();
    const res = await client.post('/api/auth/login', { identifier: 'isma@slau.ac.ug', password: 'lecturer-pass' });
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain('pbkdf2');
  });

  it('gives the same message for an unknown account and a wrong password', async () => {
    await makeUser({ role: 'student', regNumber: 'BAIT/2025/778', password: 'right' + 'password' });
    const wrong = await new Client().post('/api/auth/login', { identifier: 'BAIT/2025/778', password: 'nope' });
    const unknown = await new Client().post('/api/auth/login', { identifier: 'BAIT/9999/1', password: 'nope' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(((await wrong.json()) as { error: string }).error).toBe(((await unknown.json()) as { error: string }).error);
  });

  it('locks an identifier after 10 failed attempts', async () => {
    await makeUser({ role: 'student', regNumber: 'BAIT/2025/779', password: 'real-password' });
    const client = new Client();
    for (let i = 0; i < 10; i++) {
      await client.post('/api/auth/login', { identifier: 'BAIT/2025/779', password: `guess-${i}` });
    }
    const res = await client.post('/api/auth/login', { identifier: 'BAIT/2025/779', password: 'real-password' });
    expect(res.status).toBe(429);
  });

  it('refuses disabled accounts', async () => {
    await makeUser({ role: 'student', regNumber: 'BAIT/2025/780', password: 'pass-word-1', status: 'disabled' });
    const res = await new Client().post('/api/auth/login', { identifier: 'BAIT/2025/780', password: 'pass-word-1' });
    expect(res.status).toBe(403);
  });

  it('logout ends the session on the server', async () => {
    const { client } = await signedIn('student');
    const stolen = [...client.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    expect((await client.post('/api/auth/logout')).status).toBe(200);
    const replay = new Client();
    replay.cookies.set('slau_session', stolen.split('=')[1]);
    expect((await replay.get('/api/me')).status).toBe(401);
  });

  it('blocks state-changing requests from another site and non-JSON bodies', async () => {
    const client = new Client();
    const crossSite = await client.request(
      'POST',
      '/api/auth/login',
      { identifier: 'x', password: 'y' },
      { origin: 'https://evil.example' }
    );
    expect(crossSite.status).toBe(403);
    const form = await client.request('POST', '/api/auth/login', 'identifier=x&password=y', {
      'content-type': 'application/x-www-form-urlencoded',
    });
    expect(form.status).toBe(415);
  });
});

describe('default password for new accounts', () => {
  it('admin-created students sign in with slau@2026 and must change it first', async () => {
    const { client: adminClient } = await signedIn('admin');
    const created = await adminClient.post('/api/admin/users', {
      role: 'student',
      displayName: 'Kasule Ismail',
      regNumber: 'BAIT/2025/100',
    });
    expect(created.status).toBe(201);
    expect(((await created.json()) as { temporaryPassword: string }).temporaryPassword).toBe('slau@2026');

    const student = new Client();
    const login = await student.post('/api/auth/login', { identifier: 'BAIT/2025/100', password: 'slau@2026' });
    expect(login.status).toBe(200);
    const me = (await (await student.get('/api/me')).json()) as { user: { mustChangePassword: boolean } };
    expect(me.user.mustChangePassword).toBe(true);

    // Everything except changing the password is refused by the server until then.
    const blocked = await student.get('/api/programmes');
    expect(blocked.status).toBe(403);
    expect(((await blocked.json()) as { code: string }).code).toBe('password_change_required');

    // The default password cannot be kept.
    const same = await student.post('/api/me/password', { currentPassword: 'slau@2026', newPassword: 'slau@2026' });
    expect(same.status).toBe(400);

    const changed = await student.post('/api/me/password', { currentPassword: 'slau@2026', newPassword: 'my-own-password' });
    expect(changed.status).toBe(200);
    expect((await student.get('/api/programmes')).status).toBe(200);

    // The default no longer works for this account; the new password does.
    expect((await new Client().post('/api/auth/login', { identifier: 'BAIT/2025/100', password: 'slau@2026' })).status).toBe(401);
    expect((await new Client().post('/api/auth/login', { identifier: 'BAIT/2025/100', password: 'my-own-password' })).status).toBe(200);
  });

  it('admin reset puts the account back on the default password and signs it out', async () => {
    const { client: adminClient } = await signedIn('admin');
    const { client: lecturer, user } = await signedIn('lecturer');
    expect((await lecturer.get('/api/programmes')).status).toBe(200);

    const reset = await adminClient.post(`/api/admin/users/${user.id}/reset-password`);
    expect(reset.status).toBe(200);
    expect((await lecturer.get('/api/me')).status).toBe(401);

    const again = new Client();
    expect((await again.post('/api/auth/login', { identifier: user.email, password: 'slau@2026' })).status).toBe(200);
    expect((await again.get('/api/programmes')).status).toBe(403);
  });

  it('only administrators can reset passwords, and not their own', async () => {
    const { client: lecturer } = await signedIn('lecturer');
    const target = await makeUser({ role: 'student', password: 'whatever-1' });
    expect((await lecturer.post(`/api/admin/users/${target.id}/reset-password`)).status).toBe(403);
    const { client: admin, user } = await signedIn('admin');
    expect((await admin.post(`/api/admin/users/${user.id}/reset-password`)).status).toBe(400);
  });
});

describe('set-password links (used by the create-admin script)', () => {
  it('lets the new admin set a password once', async () => {
    const created = await makeUser({ role: 'admin', status: 'invited' });
    const { link } = await createSetupLink(env.DB, 'http://portal.test', created.id, null);
    const token = link.split('#token=')[1];
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM account_tokens WHERE token_hash = ?').bind(token).first<{ n: number }>();
    expect(row?.n).toBe(0); // only a hash is stored

    const check = await new Client().post('/api/auth/setup-link/check', { token });
    expect(((await check.json()) as { signInWith: string }).signInWith).toBe(created.email);

    const admin = new Client();
    expect((await admin.post('/api/auth/setup-link/use', { token, password: 'short' })).status).toBe(400);
    expect((await admin.post('/api/auth/setup-link/use', { token, password: 'slau@2026' })).status).toBe(400);
    expect((await admin.post('/api/auth/setup-link/use', { token, password: 'a-long-password' })).status).toBe(200);
    expect((await admin.get('/api/admin/users')).status).toBe(200);
    expect((await new Client().post('/api/auth/setup-link/use', { token, password: 'another-password' })).status).toBe(404);
  });
});

describe('Google sign-in', () => {
  it('sends the browser to Google with PKCE and a state cookie', async () => {
    const client = new Client();
    const res = await client.get('/api/auth/google/start');
    expect(res.status).toBe(302);
    const location = new URL(res.headers.get('location')!);
    expect(location.hostname).toBe('accounts.google.com');
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    expect(location.searchParams.get('redirect_uri')).toBe('http://portal.test/api/auth/google/callback');
    expect(client.cookies.has('slau_google')).toBe(true);
  });

  it('rejects a callback whose state does not match', async () => {
    const client = new Client();
    await client.get('/api/auth/google/start');
    const res = await client.get('/api/auth/google/callback?code=abc&state=forged');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/?auth_error=google_expired');
  });
});
