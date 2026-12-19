import type { AccountStatus, Role, SessionUser } from '../../shared/types';

/** The role column as stored: a bursar is an 'admin' row with admin_scope = 'bursar'. */
export type StoredRole = 'student' | 'lecturer' | 'admin';

export interface UserRow {
  id: string;
  email: string | null;
  reg_number: string | null;
  display_name: string;
  role: StoredRole;
  admin_scope: 'bursar' | null;
  status: AccountStatus;
  programme_code: string | null;
  year_of_study: string | null;
  intake: string | null;
  hod_faculty: string | null;
  password_hash: string | null;
  google_sub: string | null;
  photo_url: string | null;
  must_change_password: number;
  created_at: string;
  updated_at: string;
}

/** The role the portal acts on: 'bursar' for a fees-only account, else the stored role. */
export function effectiveRole(row: Pick<UserRow, 'role' | 'admin_scope'>): Role {
  return row.role === 'admin' && row.admin_scope === 'bursar' ? 'bursar' : row.role;
}

/** Splits a portal role into the two columns it is stored in. */
export function storedRole(role: Role): { role: StoredRole; adminScope: 'bursar' | null } {
  return role === 'bursar' ? { role: 'admin', adminScope: 'bursar' } : { role, adminScope: null };
}

/** SQL that yields the effective role of a users row aliased `alias`. */
export function roleSql(alias = 'u'): string {
  return `CASE WHEN ${alias}.role = 'admin' AND ${alias}.admin_scope = 'bursar' THEN 'bursar' ELSE ${alias}.role END`;
}

export function toSessionUser(row: UserRow): SessionUser {
  return {
    id: row.id,
    role: effectiveRole(row),
    status: row.status,
    displayName: row.display_name,
    email: row.email,
    regNumber: row.reg_number,
    programmeCode: row.programme_code,
    yearOfStudy: row.year_of_study,
    intake: row.intake,
    hodFaculty: row.hod_faculty,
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
