// Slows down password guessing: after MAX_FAILURES failed sign-ins for the same
// identifier within WINDOW, that identifier is locked for LOCK.

const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;

interface AttemptRow {
  failures: number;
  window_start: string;
  locked_until: string | null;
}

/** Minutes until the identifier unlocks, or 0 if sign-in is allowed. */
export async function lockedMinutes(db: D1Database, identifier: string): Promise<number> {
  const row = await db
    .prepare('SELECT failures, window_start, locked_until FROM login_attempts WHERE identifier = ?')
    .bind(identifier)
    .first<AttemptRow>();
  if (!row?.locked_until) return 0;
  const remaining = Date.parse(row.locked_until) - Date.now();
  return remaining > 0 ? Math.ceil(remaining / 60000) : 0;
}

export async function recordFailure(db: D1Database, identifier: string): Promise<void> {
  const now = Date.now();
  const row = await db
    .prepare('SELECT failures, window_start, locked_until FROM login_attempts WHERE identifier = ?')
    .bind(identifier)
    .first<AttemptRow>();
  const windowOpen = row && now - Date.parse(row.window_start) < WINDOW_MS;
  const failures = windowOpen ? row.failures + 1 : 1;
  const windowStart = windowOpen ? row.window_start : new Date(now).toISOString();
  const lockedUntil = failures >= MAX_FAILURES ? new Date(now + LOCK_MS).toISOString() : null;
  await db
    .prepare(
      `INSERT INTO login_attempts (identifier, failures, window_start, locked_until) VALUES (?, ?, ?, ?)
       ON CONFLICT(identifier) DO UPDATE SET failures = excluded.failures,
         window_start = excluded.window_start, locked_until = excluded.locked_until`
    )
    .bind(identifier, failures, windowStart, lockedUntil)
    .run();
}

export async function clearFailures(db: D1Database, identifier: string): Promise<void> {
  await db.prepare('DELETE FROM login_attempts WHERE identifier = ?').bind(identifier).run();
}
