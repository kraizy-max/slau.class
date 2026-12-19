-- Google Meet replaces Zoom everywhere.

-- 1. The attendance threshold setting.
UPDATE settings SET key = 'meet_min_attendance_percent' WHERE key = 'zoom_min_attendance_percent';

-- 2. Each unit's meeting link. Existing links were Zoom links, which are no longer valid,
--    so they are cleared: a lecturer or administrator adds the Google Meet link instead.
ALTER TABLE course_units RENAME COLUMN zoom_url TO meet_url;
UPDATE course_units SET meet_url = NULL;

-- 3. Attendance registers. SQLite cannot change a CHECK constraint, so the three tables are
--    rebuilt. The data is copied to plain backup tables first and the children are dropped
--    before the parent, so no ON DELETE CASCADE can remove rows on the way.
--    Registers that were imported from a Zoom report keep their records and minutes but are
--    relabelled as manual, because they did not come from a Meet report.
CREATE TABLE bk_class_sessions AS SELECT * FROM class_sessions;
CREATE TABLE bk_attendance AS SELECT * FROM attendance;
CREATE TABLE bk_missed AS SELECT * FROM missed_class_summaries;

DROP TABLE missed_class_summaries;
DROP TABLE attendance;
DROP TABLE class_sessions;

CREATE TABLE class_sessions (
  id               TEXT PRIMARY KEY,
  course_unit_id   TEXT NOT NULL REFERENCES course_units(id) ON DELETE CASCADE,
  session_date     TEXT NOT NULL,             -- YYYY-MM-DD, Kampala
  week_number      INTEGER NOT NULL CHECK (week_number BETWEEN 1 AND 60),
  source           TEXT NOT NULL CHECK (source IN ('manual', 'meet_report')),
  meet_imported_at TEXT,                      -- when a Google Meet report was imported for this register
  present_count    INTEGER NOT NULL DEFAULT 0,
  total_count      INTEGER NOT NULL DEFAULT 0,
  saved_by         TEXT REFERENCES users(id) ON DELETE SET NULL,
  saved_at         TEXT NOT NULL,
  is_demo          INTEGER NOT NULL DEFAULT 0,
  UNIQUE (course_unit_id, session_date)
);
CREATE INDEX idx_sessions_unit ON class_sessions(course_unit_id, session_date);

CREATE TABLE attendance (
  session_id    TEXT NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
  student_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status        TEXT NOT NULL CHECK (status IN ('present', 'late', 'absent', 'excused')),
  source        TEXT NOT NULL CHECK (source IN ('manual', 'meet_report')),
  meet_minutes  INTEGER,                      -- time in the Google Meet call, from the report
  meet_name     TEXT,                         -- name as it appeared in the Meet report
  note          TEXT,
  saved_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  saved_at      TEXT NOT NULL,
  is_demo       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (session_id, student_id)
);
CREATE INDEX idx_attendance_student ON attendance(student_id);

CREATE TABLE missed_class_summaries (
  id          TEXT PRIMARY KEY,
  student_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id  TEXT NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
  subject     TEXT NOT NULL,
  body        TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  is_demo     INTEGER NOT NULL DEFAULT 0,
  UNIQUE (student_id, session_id)
);

INSERT INTO class_sessions (id, course_unit_id, session_date, week_number, source, meet_imported_at, present_count, total_count, saved_by, saved_at, is_demo)
  SELECT id, course_unit_id, session_date, week_number,
         CASE source WHEN 'zoom_report' THEN 'manual' ELSE source END,
         NULL, present_count, total_count, saved_by, saved_at, is_demo
  FROM bk_class_sessions;

INSERT INTO attendance (session_id, student_id, status, source, meet_minutes, meet_name, note, saved_by, saved_at, is_demo)
  SELECT session_id, student_id, status,
         CASE source WHEN 'zoom_report' THEN 'manual' ELSE source END,
         zoom_minutes, zoom_name, note, saved_by, saved_at, is_demo
  FROM bk_attendance;

INSERT INTO missed_class_summaries (id, student_id, session_id, subject, body, created_at, is_demo)
  SELECT id, student_id, session_id, subject, body, created_at, is_demo FROM bk_missed;

DROP TABLE bk_class_sessions;
DROP TABLE bk_attendance;
DROP TABLE bk_missed;
