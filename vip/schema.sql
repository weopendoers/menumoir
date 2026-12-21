CREATE TABLE IF NOT EXISTS invitations (
  code_hash TEXT PRIMARY KEY NOT NULL CHECK(length(code_hash)=64),
  account_hash TEXT UNIQUE CHECK(account_hash IS NULL OR length(account_hash)=64),
  redeemed_at INTEGER,
  CHECK ((account_hash IS NULL) = (redeemed_at IS NULL))
) STRICT;
