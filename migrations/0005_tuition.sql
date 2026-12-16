-- Stage 3: tuition fees, payments and clearance (issues 1, 4 and 5).

-- Fee charged when an administrator has not set one for a student (0 = none set).
INSERT INTO settings (key, value) VALUES ('default_tuition_fee', '0');

-- A student's fee for a semester, when it differs from the default, and any
-- manual clearance granted by an administrator. "Amount paid" is deliberately
-- NOT stored anywhere: it is always the sum of verified payments (issue 5).
CREATE TABLE tuition_accounts (
  student_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  semester_id       TEXT NOT NULL REFERENCES semesters(id),
  fee               INTEGER CHECK (fee IS NULL OR (fee >= 0 AND fee <= 100000000)),  -- null = use the default
  manual_clearance  INTEGER NOT NULL DEFAULT 0,
  note              TEXT,
  updated_by        TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  is_demo           INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (student_id, semester_id)
);

-- Every payment, submitted by a student (pending until an administrator checks
-- it) or recorded by an administrator (verified at once). Rows are never deleted.
CREATE TABLE payments (
  id                TEXT PRIMARY KEY,
  student_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  semester_id       TEXT NOT NULL REFERENCES semesters(id),
  amount            INTEGER NOT NULL CHECK (amount > 0 AND amount <= 100000000),  -- UGX
  method            TEXT NOT NULL CHECK (method IN ('mobile_money','bank_transfer','card','bursar_voucher','cash','opening_balance')),
  reference         TEXT NOT NULL,   -- upper-case, spaces removed
  paid_on           TEXT NOT NULL,   -- YYYY-MM-DD, as given
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  rejection_reason  TEXT,
  submitted_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  submitted_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  reviewed_by       TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at       TEXT,
  is_demo           INTEGER NOT NULL DEFAULT 0,
  CHECK (status != 'rejected' OR rejection_reason IS NOT NULL)
);
CREATE INDEX idx_payments_student ON payments(student_id, semester_id, status);
CREATE INDEX idx_payments_status ON payments(status, submitted_at);
-- The same reference cannot be used twice by one student (issue 1); a rejected
-- payment frees its reference so a corrected one can be submitted.
CREATE UNIQUE INDEX payments_unique_reference ON payments(student_id, reference) WHERE status != 'rejected';
