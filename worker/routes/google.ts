// "Continue with Google", using Google's OAuth 2.0 / OpenID Connect directly.
// Flow: /start sets a short-lived cookie (state, PKCE verifier, nonce) and sends
// the browser to Google; /callback checks the cookie, exchanges the code for an
// ID token and signs the matching portal account in.
//
// Google sign-in never creates students or lecturers: the account must already
// exist with the same email. The only exception is BOOTSTRAP_ADMIN_EMAILS, used
// once to create the first administrator.

import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv } from '../env';
import { base64UrlToBytes, randomToken, safeEqual, sha256Base64Url } from '../lib/crypto';
import { nowIso } from '../lib/http';
import { startSession } from '../lib/session';
import { audit, getUserByEmail, getUserByGoogleSub, type UserRow } from '../lib/users';

const STATE_COOKIE = 'slau_google';
const GOOGLE_AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';

interface PendingLogin {
  state: string;
  verifier: string;
  nonce: string;
  remember: boolean;
}

interface GoogleIdClaims {
  iss: string;
  aud: string;
  sub: string;
  exp: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

export const googleAuth = new Hono<AppEnv>();

function callbackUrl(requestUrl: string): string {
  return `${new URL(requestUrl).origin}/api/auth/google/callback`;
}

function backToSignIn(error: string) {
  return `/?auth_error=${encodeURIComponent(error)}`;
}

googleAuth.get('/start', async (c) => {
  if (!c.env.GOOGLE_CLIENT_ID || !c.env.GOOGLE_CLIENT_SECRET) {
    return c.redirect(backToSignIn('google_not_configured'));
  }
  const pending: PendingLogin = {
    state: randomToken(24),
    verifier: randomToken(48),
    nonce: randomToken(24),
    remember: c.req.query('remember') === '1',
  };
  setCookie(c, STATE_COOKIE, btoa(JSON.stringify(pending)), {
    path: '/api/auth/google',
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    maxAge: 600,
  });

  const params = new URLSearchParams({
    client_id: c.env.GOOGLE_CLIENT_ID,
    redirect_uri: callbackUrl(c.req.url),
    response_type: 'code',
    scope: 'openid email profile',
    state: pending.state,
    nonce: pending.nonce,
    code_challenge: await sha256Base64Url(pending.verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return c.redirect(`${GOOGLE_AUTHORIZE}?${params}`);
});

googleAuth.get('/callback', async (c) => {
  const raw = getCookie(c, STATE_COOKIE);
  deleteCookie(c, STATE_COOKIE, { path: '/api/auth/google' });

  if (c.req.query('error')) return c.redirect(backToSignIn('google_cancelled'));

  let pending: PendingLogin | null = null;
  try {
    pending = raw ? (JSON.parse(atob(raw)) as PendingLogin) : null;
  } catch {
    pending = null;
  }
  const state = c.req.query('state') ?? '';
  const code = c.req.query('code') ?? '';
  if (!pending || !code || !safeEqual(state, pending.state)) {
    return c.redirect(backToSignIn('google_expired'));
  }
  if (!c.env.GOOGLE_CLIENT_ID || !c.env.GOOGLE_CLIENT_SECRET) {
    return c.redirect(backToSignIn('google_not_configured'));
  }

  const tokenResponse = await fetch(GOOGLE_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: c.env.GOOGLE_CLIENT_ID,
      client_secret: c.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: callbackUrl(c.req.url),
      grant_type: 'authorization_code',
      code_verifier: pending.verifier,
    }),
  });
  if (!tokenResponse.ok) return c.redirect(backToSignIn('google_failed'));
  const { id_token: idToken } = (await tokenResponse.json()) as { id_token?: string };

  // The ID token came straight from Google's token endpoint over TLS, so its
  // signature does not need checking again (OpenID Connect Core §3.1.3.7).
  // Its claims are still checked.
  let claims: GoogleIdClaims;
  try {
    claims = JSON.parse(new TextDecoder().decode(base64UrlToBytes(idToken!.split('.')[1]))) as GoogleIdClaims;
  } catch {
    return c.redirect(backToSignIn('google_failed'));
  }
  const issuerOk = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
  if (
    !issuerOk ||
    claims.aud !== c.env.GOOGLE_CLIENT_ID ||
    claims.exp * 1000 < Date.now() ||
    claims.nonce !== pending.nonce ||
    !claims.sub
  ) {
    return c.redirect(backToSignIn('google_failed'));
  }
  if (!claims.email || claims.email_verified !== true) {
    return c.redirect(backToSignIn('google_unverified'));
  }

  const email = claims.email.toLowerCase();
  const db = c.env.DB;
  let user: UserRow | null = await getUserByGoogleSub(db, claims.sub);

  if (!user) {
    const byEmail = await getUserByEmail(db, email);
    if (byEmail) {
      if (byEmail.google_sub && byEmail.google_sub !== claims.sub) {
        return c.redirect(backToSignIn('google_mismatch'));
      }
      await db
        .prepare('UPDATE users SET google_sub = ?, updated_at = ? WHERE id = ?')
        .bind(claims.sub, nowIso(), byEmail.id)
        .run();
      user = { ...byEmail, google_sub: claims.sub };
    }
  }

  if (!user) {
    const bootstrap = (c.env.BOOTSTRAP_ADMIN_EMAILS || '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    if (!bootstrap.includes(email)) return c.redirect(backToSignIn('no_account'));

    const id = crypto.randomUUID();
    const now = nowIso();
    await db
      .prepare(
        `INSERT INTO users (id, email, display_name, role, status, google_sub, photo_url, created_at, updated_at)
         VALUES (?, ?, ?, 'admin', 'active', ?, ?, ?, ?)`
      )
      .bind(id, email, (claims.name || email).slice(0, 120), claims.sub, claims.picture ?? null, now, now)
      .run();
    await audit(db, id, 'admin.bootstrap', { type: 'user', id }, { email });
    user = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>();
  }

  if (!user || user.status === 'disabled') return c.redirect(backToSignIn('disabled'));

  if (user.status === 'invited') {
    // Signing in with Google proves the person owns the invited email address.
    await db.prepare(`UPDATE users SET status = 'active', updated_at = ? WHERE id = ?`).bind(nowIso(), user.id).run();
  }

  await startSession(c, user.id, pending.remember);
  return c.redirect('/');
});
