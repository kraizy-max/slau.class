-- Stage 1: people, sign-in, roles, university settings and programmes.
-- Later stages add their own tables in new migration files.

PRAGMA foreign_keys = ON;

CREATE TABLE programmes (
  code     TEXT PRIMARY KEY,
  name     TEXT NOT NULL,
  faculty  TEXT NOT NULL
);

CREATE TABLE users (
  id             TEXT PRIMARY KEY,
  email          TEXT COLLATE NOCASE UNIQUE,
  reg_number     TEXT UNIQUE,                      -- students only, stored upper-case
  display_name   TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('student', 'lecturer', 'admin')),
  status         TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'disabled')),
  programme_code TEXT REFERENCES programmes(code),  -- students: their programme
  year_of_study  TEXT,
  password_hash  TEXT,                              -- null until a password is set
  google_sub     TEXT UNIQUE,                       -- Google account id once linked
  photo_url      TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (email IS NOT NULL OR reg_number IS NOT NULL)
);
CREATE INDEX idx_users_role ON users(role);

-- Signed-in sessions. Only a SHA-256 hash of the cookie token is stored.
CREATE TABLE sessions (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  persistent   INTEGER NOT NULL DEFAULT 0,
  user_agent   TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

-- One-time links for setting or resetting a password. Hash stored, never the token.
CREATE TABLE account_tokens (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     TEXT NOT NULL CHECK (purpose IN ('set_password')),
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used_at     TEXT
);
CREATE INDEX idx_account_tokens_user ON account_tokens(user_id);

-- Failed sign-in attempts, used to slow down password guessing.
CREATE TABLE login_attempts (
  identifier    TEXT PRIMARY KEY,
  failures      INTEGER NOT NULL,
  window_start  TEXT NOT NULL,
  locked_until  TEXT
);

-- University-wide settings, one row per key. Only administrators may change them.
CREATE TABLE settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO settings (key, value) VALUES
  ('brand_name', 'St. Lawrence University Portal'),
  ('active_semester', 'Semester One, 2026/2027'),
  ('coursework_clearance_percent', '50'),
  ('exam_clearance_percent', '80'),
  ('zoom_min_attendance_percent', '50'),
  ('max_upload_mb', '20');

-- Which programmes each lecturer may create and edit course units for (issue 7).
CREATE TABLE lecturer_programmes (
  lecturer_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  programme_code  TEXT NOT NULL REFERENCES programmes(code) ON DELETE CASCADE,
  assigned_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
  assigned_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (lecturer_id, programme_code)
);

-- Administrative actions, kept for accountability.
CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,
  target_type TEXT,
  target_id   TEXT,
  detail      TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_audit_created ON audit_log(created_at);
