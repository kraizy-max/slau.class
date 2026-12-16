-- Accounts created or reset by an administrator start with the university's
-- default password and must choose their own before using the portal.
ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
