import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Role, SessionUser } from '../../shared/types';
import type { AppEnv } from '../env';
import { randomToken, sha256Hex } from './crypto';
import { ApiError, isoAfter, nowIso } from './http';
import { getUserById, toSessionUser } from './users';

export const SESSION_COOKIE = 'slau_session';

const DAY = 24 * 60 * 60 * 1000;
const PERSISTENT_TTL = 30 * DAY; // "Remember me"
const BROWSER_TTL = 12 * 60 * 60 * 1000; // ends when the browser closes, or after 12 hours

function isHttps(c: Context): boolean {
  return new URL(c.req.url).protocol === 'https:';
}

function writeCookie(c: Context, token: string, persistent: boolean) {
  setCookie(c, SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    secure: isHttps(c),
    sameSite: 'Lax',
    ...(persistent ? { maxAge: PERSISTENT_TTL / 1000 } : {}),
  });
}

/** Creates a session for `userId` and sets the session cookie. */
export async function startSession(c: Context<AppEnv>, userId: string, persistent: boolean): Promise<void> {
  const token = randomToken(32);
  const id = await sha256Hex(token);
  const now = nowIso();
  const expires = isoAfter(persistent ? PERSISTENT_TTL : BROWSER_TTL);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at < ?').bind(userId, now),
    c.env.DB.prepare(
      'INSERT INTO sessions (id, user_id, created_at, expires_at, persistent, user_agent) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(id, userId, now, expires, persistent ? 1 : 0, (c.req.header('user-agent') ?? '').slice(0, 200)),
  ]);
  writeCookie(c, token, persistent);
}

export async function endSession(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256Hex(token)).run();
  }
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: isHttps(c) });
}

/**
 * Loads the signed-in user, if any, into `c.var.user`.
 * Sessions slide forward when more than half their lifetime has passed.
 */
export const loadSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token && token.length <= 100) {
    const id = await sha256Hex(token);
    const session = await c.env.DB.prepare('SELECT user_id, expires_at, persistent FROM sessions WHERE id = ?')
      .bind(id)
      .first<{ user_id: string; expires_at: string; persistent: number }>();
    const now = Date.now();
    if (session && Date.parse(session.expires_at) > now) {
      const user = await getUserById(c.env.DB, session.user_id);
      if (user && user.status !== 'disabled') {
        c.set('user', toSessionUser(user));
        c.set('sessionId', id);
        const ttl = session.persistent ? PERSISTENT_TTL : BROWSER_TTL;
        if (Date.parse(session.expires_at) - now < ttl / 2) {
          await c.env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').bind(isoAfter(ttl), id).run();
          if (session.persistent) writeCookie(c, token, true);
        }
      }
    }
  }
  await next();
};

/** The signed-in user; throws 401 when nobody is signed in. */
export function signedInUser(c: Context<AppEnv>): SessionUser {
  const user = c.get('user');
  if (!user) throw new ApiError(401, 'Please sign in.', 'unauthenticated');
  return user;
}

/**
 * Requires a signed-in user, even one still on the default password. Only for
 * the few routes they need: reading their own session and changing the password.
 */
export const requireSignedIn: MiddlewareHandler<AppEnv> = async (c, next) => {
  signedInUser(c);
  await next();
};

/**
 * Rejects the request unless someone is signed in with one of `roles` (any role
 * if none given) and has replaced the default password.
 */
export function requireRole(...roles: Role[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = signedInUser(c);
    if (user.mustChangePassword) {
      throw new ApiError(403, 'Please choose a new password before continuing.', 'password_change_required');
    }
    if (roles.length && !roles.includes(user.role)) {
      throw new ApiError(403, 'You do not have permission to do that.', 'forbidden');
    }
    await next();
  };
}
