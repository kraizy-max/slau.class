-- Stage 4: attendance (issue 2), assessments with clearance (issue 4), answers and grades.

-- One row per class that was held and had its register saved. It is the
-- lecturer's record of holding the session; scheduled classes with no row here
-- are listed for administrators as "no attendance submitted".
CREATE TABLE class_sessions (
  id               TEXT PRIMARY KEY,
  course_unit_id   TEXT NOT NULL REFERENCES course_units(id) ON DELETE CASCADE,
  session_date     TEXT NOT NULL,             -- YYYY-MM-DD, Kampala
  week_number      INTEGER NOT NULL CHECK (week_number BETWEEN 1 AND 60),
  source           TEXT NOT NULL CHECK (source IN ('manual', 'zoom_report')),
  zoom_imported_at TEXT,                      -- when a Zoom report was imported for this register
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
  source        TEXT NOT NULL CHECK (source IN ('manual', 'zoom_report')),
  zoom_minutes  INTEGER,                      -- time in the Zoom meeting, from the report
  zoom_name     TEXT,                         -- name as it appeared in the Zoom report
  note          TEXT,
  saved_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  saved_at      TEXT NOT NULL,
  is_demo       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (session_id, student_id)
);
CREATE INDEX idx_attendance_student ON attendance(student_id);

-- Catch-up summary for a student marked absent (the prototype's missed-class summary).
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

-- Coursework, quizzes, projects and exams. There is no per-assessment tuition
-- threshold: exams use the exam threshold and everything else the coursework
-- threshold, both set by administrators (issue 4).
CREATE TABLE assessments (
  id               TEXT PRIMARY KEY,
  course_unit_id   TEXT NOT NULL REFERENCES course_units(id) ON DELETE CASCADE,
  title            TEXT NOT NULL,
  type             TEXT NOT NULL CHECK (type IN ('coursework', 'quiz', 'project', 'exam')),
  max_score        REAL NOT NULL CHECK (max_score > 0 AND max_score <= 1000),
  weight_percent   REAL NOT NULL CHECK (weight_percent >= 0 AND weight_percent <= 100),
  due_date         TEXT NOT NULL,             -- YYYY-MM-DD; answers accepted until the end of this day (Kampala)
  instructions     TEXT NOT NULL DEFAULT '',  -- the questions; shown only to cleared, registered students
  allow_download   INTEGER NOT NULL DEFAULT 1,
  allow_copy_paste INTEGER NOT NULL DEFAULT 0,
  published        INTEGER NOT NULL DEFAULT 1,
  created_by       TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  is_demo          INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_assessments_unit ON assessments(course_unit_id);

CREATE TABLE submissions (
  assessment_id  TEXT NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  student_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answer_text    TEXT NOT NULL,
  submitted_at   TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  is_demo        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (assessment_id, student_id)
);

CREATE TABLE grades (
  assessment_id  TEXT NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  student_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  score          REAL NOT NULL CHECK (score >= 0),
  remarks        TEXT,
  graded_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  graded_at      TEXT NOT NULL,
  is_demo        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (assessment_id, student_id)
);
CREATE INDEX idx_grades_student ON grades(student_id);
