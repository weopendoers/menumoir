CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('bug', 'suggestion', 'other')),
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 2000),
  email TEXT CHECK (length(email) BETWEEN 1 AND 254),
  build TEXT NOT NULL CHECK (length(build) = 20),
  submitted_at INTEGER NOT NULL,
  alert_state TEXT NOT NULL DEFAULT 'pending'
    CHECK (alert_state IN ('pending', 'sending', 'sent', 'failed', 'unconfirmed')),
  alert_attempts INTEGER NOT NULL DEFAULT 0,
  alert_due_at INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE INDEX IF NOT EXISTS feedback_submitted_at ON feedback (submitted_at);
CREATE INDEX IF NOT EXISTS feedback_alert_queue ON feedback (alert_state, alert_due_at, submitted_at);
