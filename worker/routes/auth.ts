import { Hono } from 'hono';
import { z } from 'zod';
import { normaliseRegNumber } from '../../shared/programmes';
import type { AppEnv } from '../env';
import { burnPasswordCheck, hashPassword, verifyPassword } from '../lib/crypto';
import { ApiError, nowIso, readJson } from '../lib/http';
import { endSession, startSession } from '../lib/session';
import { clearFailures, lockedMinutes, recordFailure } from '../lib/throttle';
import { findValidToken } from '../lib/tokens';
import { getUserByEmail, getUserById, getUserByRegNumber, toSessionUser, type UserRow } from '../lib/users';
import { googleAuth } from './google';

export const PASSWORD_RULE = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .max(128, 'Use at most 128 characters.');

const BAD_CREDENTIALS = 'Incorrect registration number, email or password.';

export const auth = new Hono<AppEnv>();

auth.route('/google', googleAuth);

auth.post('/login', async (c) => {
  const body = await readJson(
    c,
    z.object({
      identifier: z.string().trim().min(1, 'Enter your registration number or email.').max(160),
      password: z.string().min(1, 'Enter your password.').max(128),
      remember: z.boolean().optional(),
    })
  );

  const isEmail = body.identifier.includes('@');
  const identifier = isEmail ? body.identifier.toLowerCase() : normaliseRegNumber(body.identifier);
  const throttleKey = `login:${identifier.toLowerCase()}`;

  const minutes = await lockedMinutes(c.env.DB, throttleKey);
  if (minutes > 0) {
    throw new ApiError(429, `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, 'locked');
  }

  const user: UserRow | null = isEmail
    ? await getUserByEmail(c.env.DB, identifier)
    : await getUserByRegNumber(c.env.DB, identifier);

  const passwordOk = user?.password_hash
    ? await verifyPassword(body.password, user.password_hash)
    : (await burnPasswordCheck(body.password), false);

  if (!user || !passwordOk) {
    await recordFailure(c.env.DB, throttleKey);
    throw new ApiError(401, BAD_CREDENTIALS, 'bad_credentials');
  }
  if (user.status === 'disabled') {
    throw new ApiError(403, 'This account has been disabled. Please contact the university administration.', 'disabled');
  }

  await clearFailures(c.env.DB, throttleKey);
  await startSession(c, user.id, Boolean(body.remember));
  return c.json({ user: toSessionUser(user) });
});

auth.post('/logout', async (c) => {
  await endSession(c);
  return c.json({ ok: true });
});

/** Tells the set-password page whose account a link belongs to. */
auth.post('/setup-link/check', async (c) => {
  const { token } = await readJson(c, z.object({ token: z.string().min(1).max(100) }));
  const found = await findValidToken(c.env.DB, token);
  const user = found ? await getUserById(c.env.DB, found.userId) : null;
  if (!found || !user || user.status === 'disabled') {
    throw new ApiError(404, 'This link has expired or has already been used. Ask the administration for a new one.', 'invalid_link');
  }
  return c.json({
    displayName: user.display_name,
    signInWith: user.reg_number ?? user.email,
    hasPassword: Boolean(user.password_hash),
  });
});

auth.post('/setup-link/use', async (c) => {
  const body = await readJson(
    c,
    z.object({ token: z.string().min(1).max(100), password: PASSWORD_RULE })
  );
  const found = await findValidToken(c.env.DB, body.token);
  const user = found ? await getUserById(c.env.DB, found.userId) : null;
  if (!found || !user || user.status === 'disabled') {
    throw new ApiError(404, 'This link has expired or has already been used. Ask the administration for a new one.', 'invalid_link');
  }

  if (body.password === c.env.DEFAULT_PASSWORD) {
    throw new ApiError(400, 'Choose a password different from the default password.', 'weak_password');
  }

  const now = nowIso();
  // Setting a password ends every other session for this account.
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE users SET password_hash = ?, must_change_password = 0, status = 'active', updated_at = ? WHERE id = ?`
    ).bind(await hashPassword(body.password), now, user.id),
    c.env.DB.prepare('UPDATE account_tokens SET used_at = ? WHERE token_hash = ?').bind(now, found.hash),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
  ]);

  await startSession(c, user.id, false);
  const updated = await getUserById(c.env.DB, user.id);
  return c.json({ user: toSessionUser(updated!) });
});
