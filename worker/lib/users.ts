import type { AccountStatus, Role, SessionUser } from '../../shared/types';

export interface UserRow {
  id: string;
  email: string | null;
  reg_number: string | null;
  display_name: string;
  role: Role;
  status: AccountStatus;
  programme_code: string | null;
  year_of_study: string | null;
  password_hash: string | null;
  google_sub: string | null;
  photo_url: string | null;
  must_change_password: number;
  created_at: string;
  updated_at: string;
}

export function toSessionUser(row: UserRow): SessionUser {
  return {
    id: row.id,
    role: row.role,
    status: row.status,
    displayName: row.display_name,
    email: row.email,
    regNumber: row.reg_number,
    programmeCode: row.programme_code,
    yearOfStudy: row.year_of_study,
    photoUrl: row.photo_url,
    hasPassword: Boolean(row.password_hash),
    googleLinked: Boolean(row.google_sub),
    mustChangePassword: Boolean(row.must_change_password),
  };
}

export function getUserById(db: D1Database, id: string): Promise<UserRow | null> {
  return db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>();
}

export function getUserByEmail(db: D1Database, email: string): Promise<UserRow | null> {
  return db.prepare('SELECT * FROM users WHERE email = ?').bind(email.trim().toLowerCase()).first<UserRow>();
}

export function getUserByRegNumber(db: D1Database, regNumber: string): Promise<UserRow | null> {
  return db.prepare('SELECT * FROM users WHERE reg_number = ?').bind(regNumber).first<UserRow>();
}

export function getUserByGoogleSub(db: D1Database, sub: string): Promise<UserRow | null> {
  return db.prepare('SELECT * FROM users WHERE google_sub = ?').bind(sub).first<UserRow>();
}

export async function audit(
  db: D1Database,
  actorId: string | null,
  action: string,
  target?: { type: string; id: string },
  detail?: Record<string, unknown>
): Promise<void> {
  await db
    .prepare('INSERT INTO audit_log (actor_id, action, target_type, target_id, detail) VALUES (?, ?, ?, ?, ?)')
    .bind(actorId, action, target?.type ?? null, target?.id ?? null, detail ? JSON.stringify(detail) : null)
    .run();
}
