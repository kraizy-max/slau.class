-- Stage 5: course documents on R2 (issue 8), messages, notifications and calendar events.

-- A document or link for a course unit. Files live in the R2 bucket under
-- file_key; nothing is stored as text in the database any more.
CREATE TABLE materials (
  id              TEXT PRIMARY KEY,
  course_unit_id  TEXT NOT NULL REFERENCES course_units(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  category        TEXT NOT NULL CHECK (category IN ('lecture_notes', 'slides', 'syllabus', 'lab_guide', 'reading')),
  description     TEXT,
  link_url        TEXT,              -- an https link instead of (or as well as) a file
  file_key        TEXT,              -- R2 object key, set once the upload finishes
  file_name       TEXT,
  file_size       INTEGER,
  mime_type       TEXT,
  published       INTEGER NOT NULL DEFAULT 1,
  uploaded_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  is_demo         INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_materials_unit ON materials(course_unit_id);

CREATE TABLE messages (
  id            TEXT PRIMARY KEY,
  sender_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body          TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  read_at       TEXT,
  is_demo       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_messages_pair ON messages(sender_id, recipient_id, created_at);
CREATE INDEX idx_messages_recipient ON messages(recipient_id, read_at);

CREATE TABLE notifications (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        TEXT NOT NULL CHECK (type IN ('payment', 'material', 'assessment', 'grade', 'absence', 'message', 'event')),
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  link_tab    TEXT,                 -- which screen to open when clicked
  created_at  TEXT NOT NULL,
  read_at     TEXT,
  is_demo     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_notifications_user ON notifications(user_id, created_at);

-- Calendar events. Campus-wide events (no unit) are added by administrators;
-- lecturers add events for their own units, seen by that unit's students.
-- Classes, assessment deadlines and semester dates appear on the calendar
-- automatically and are not stored here.
CREATE TABLE events (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  category        TEXT NOT NULL CHECK (category IN ('academic', 'registration', 'examination', 'holiday', 'seminar', 'campus_life', 'deadline')),
  start_date      TEXT NOT NULL,
  end_date        TEXT,
  location        TEXT NOT NULL DEFAULT '',
  description     TEXT,
  course_unit_id  TEXT REFERENCES course_units(id) ON DELETE CASCADE,
  created_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at      TEXT NOT NULL,
  is_demo         INTEGER NOT NULL DEFAULT 0,
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX idx_events_dates ON events(start_date);
