-- Timed assessments. duration_minutes NULL means untimed (the due date is the only limit).
-- A timed assessment gives each student their own countdown, which starts when they press
-- Start. The deadline is stored here, so the server (not the browser) decides when time is up.
ALTER TABLE assessments ADD COLUMN duration_minutes INTEGER CHECK (duration_minutes IS NULL OR (duration_minutes BETWEEN 1 AND 600));

CREATE TABLE assessment_attempts (
  assessment_id  TEXT NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  student_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  started_at     TEXT NOT NULL,
  deadline_at    TEXT NOT NULL,   -- min(started_at + duration, end of the due date in Kampala)
  PRIMARY KEY (assessment_id, student_id)
);
