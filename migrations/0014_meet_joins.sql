-- Who tapped "Join Meet" for which class day. The register is pre-filled from this.
CREATE TABLE meet_joins (
  course_unit_id TEXT NOT NULL REFERENCES course_units(id) ON DELETE CASCADE,
  session_date TEXT NOT NULL,
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TEXT NOT NULL,
  PRIMARY KEY (course_unit_id, session_date, student_id)
);
