-- Student intake (e.g. 2026-08 for the August 2026 intake) and calendar events aimed at one programme.
ALTER TABLE users ADD COLUMN intake TEXT;
CREATE INDEX idx_users_intake ON users(intake);

-- An event with a programme_code is seen by that programme's students and by lecturers who teach its units.
-- No programme and no unit means the whole university.
ALTER TABLE events ADD COLUMN programme_code TEXT REFERENCES programmes(code);
CREATE INDEX idx_events_programme ON events(programme_code);
