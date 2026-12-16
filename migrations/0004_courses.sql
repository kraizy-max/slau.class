-- Stage 2: semesters, course units and module registration.

-- Semesters with dates. Exactly one is active; its name is the semester label
-- shown across the portal (issue 10). Students can register only while a
-- semester is open (between its dates) or has no dates yet.
CREATE TABLE semesters (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  start_date  TEXT,
  end_date    TEXT,
  is_active   INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((start_date IS NULL) = (end_date IS NULL)),
  CHECK (start_date IS NULL OR end_date >= start_date)
);
CREATE UNIQUE INDEX one_active_semester ON semesters(is_active) WHERE is_active = 1;

-- The active-semester label moves from settings into the semesters table.
INSERT INTO semesters (id, name, is_active)
  SELECT lower(hex(randomblob(16))), value, 1 FROM settings WHERE key = 'active_semester';
DELETE FROM settings WHERE key = 'active_semester';

CREATE TABLE course_units (
  id              TEXT PRIMARY KEY,
  code            TEXT NOT NULL,
  title           TEXT NOT NULL,
  programme_code  TEXT NOT NULL REFERENCES programmes(code),
  semester_id     TEXT NOT NULL REFERENCES semesters(id),
  credits         REAL NOT NULL CHECK (credits >= 0.5 AND credits <= 15),
  schedule_day    TEXT NOT NULL CHECK (schedule_day IN ('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday')),
  start_time      TEXT NOT NULL,  -- HH:MM, Kampala time
  end_time        TEXT NOT NULL,
  room            TEXT NOT NULL DEFAULT '',
  zoom_url        TEXT,           -- https on zoom.us only (issue 3)
  lecturer_id     TEXT NOT NULL REFERENCES users(id),
  is_demo         INTEGER NOT NULL DEFAULT 0,
  created_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (code, programme_code, semester_id),
  CHECK (end_time > start_time)
);
CREATE INDEX idx_units_programme_semester ON course_units(programme_code, semester_id);
CREATE INDEX idx_units_lecturer ON course_units(lecturer_id);

-- A student's registration for a course unit. Dropping keeps the row (status
-- 'dropped') so attendance and grades recorded later are never orphaned.
CREATE TABLE enrollments (
  student_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_unit_id  TEXT NOT NULL REFERENCES course_units(id) ON DELETE CASCADE,
  status          TEXT NOT NULL DEFAULT 'enrolled' CHECK (status IN ('enrolled', 'dropped')),
  enrolled_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  dropped_at      TEXT,
  changed_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  is_demo         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (student_id, course_unit_id)
);
CREATE INDEX idx_enrollments_unit ON enrollments(course_unit_id, status);
