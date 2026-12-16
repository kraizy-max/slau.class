// One-time links that let someone set (or reset) their password.

import { randomToken, sha256Hex } from './crypto';
import { isoAfter, nowIso } from './http';

const SETUP_LINK_TTL = 7 * 24 * 60 * 60 * 1000;

/**
 * Creates a set-password link for `userId`, cancelling any earlier unused link.
 * The token sits in the URL fragment, so it is never sent to the server in a
 * page request or leaked through the Referer header.
 */
export async function createSetupLink(
  db: D1Database,
  origin: string,
  userId: string,
  createdBy: string | null
): Promise<{ link: string; expiresAt: string }> {
  const token = randomToken(32);
  const expiresAt = isoAfter(SETUP_LINK_TTL);
  await db.batch([
    db.prepare('DELETE FROM account_tokens WHERE user_id = ? AND used_at IS NULL').bind(userId),
    db
      .prepare(
        `INSERT INTO account_tokens (token_hash, user_id, purpose, created_by, created_at, expires_at)
         VALUES (?, ?, 'set_password', ?, ?, ?)`
      )
      .bind(await sha256Hex(token), userId, createdBy, nowIso(), expiresAt),
  ]);
  return { link: `${origin}/set-password#token=${token}`, expiresAt };
}

/** Returns the user id for a valid, unused, unexpired token. */
export async function findValidToken(db: D1Database, token: string): Promise<{ hash: string; userId: string } | null> {
  if (!token || token.length > 100) return null;
  const hash = await sha256Hex(token);
  const row = await db
    .prepare(
      `SELECT user_id FROM account_tokens
       WHERE token_hash = ? AND purpose = 'set_password' AND used_at IS NULL AND expires_at > ?`
    )
    .bind(hash, nowIso())
    .first<{ user_id: string }>();
  return row ? { hash, userId: row.user_id } : null;
}
