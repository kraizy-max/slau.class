-- Stage 7: the bursar role, tuition fees per programme, and bursaries.
--
-- Everything here only ADDS to the database, so the new migration can be applied
-- before the new code is deployed without disturbing the running site.

-- A bursar is stored as an administrator account with admin_scope = 'bursar'. The
-- portal reports such an account as role "bursar", which keeps it out of every
-- administrator-only screen and API route. (Changing the allowed values of
-- users.role would mean rebuilding the users table, which would cascade deletes
-- into sessions, payments and enrolments, so the role is not touched.)
ALTER TABLE users ADD COLUMN admin_scope TEXT CHECK (admin_scope IS NULL OR admin_scope = 'bursar');

-- Tuition for every student of a programme in a semester. A fee set for one
-- student overrides it; students without either use the university default.
CREATE TABLE programme_fees (
  programme_code  TEXT NOT NULL REFERENCES programmes(code) ON DELETE CASCADE,
  semester_id     TEXT NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  fee             INTEGER NOT NULL CHECK (fee >= 1000 AND fee <= 100000000),  -- UGX per semester
  updated_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (programme_code, semester_id)
);

-- A sponsor (government, church, company, scholarship fund) covering a share of
-- a student's tuition for a semester. A student may have several; the shares
-- are kept to 100% in total by the API.
CREATE TABLE bursaries (
  id            TEXT PRIMARY KEY,
  student_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  semester_id   TEXT NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  percent       INTEGER NOT NULL CHECK (percent >= 1 AND percent <= 100),
  sponsor_name  TEXT NOT NULL,
  note          TEXT,
  created_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  is_demo       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_bursaries_student ON bursaries(student_id, semester_id);
CREATE INDEX idx_bursaries_semester ON bursaries(semester_id);
