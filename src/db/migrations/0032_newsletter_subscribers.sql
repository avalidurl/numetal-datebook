-- Ishtar newsletter list. Replaces the Resend audience. Emails are sealed; email_hash dedupes.
CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  email_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
