-- A lecturer can be appointed head of a department (one of the faculties in shared/programmes.ts).
-- Heads of department add and drop modules for the students of their department's programmes.
ALTER TABLE users ADD COLUMN hod_faculty TEXT;
