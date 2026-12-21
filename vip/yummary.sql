-- A durable reservation survives a lost provider response or an interrupted upload.
CREATE TABLE IF NOT EXISTS yummary_claims (
  claim_hash TEXT PRIMARY KEY NOT NULL CHECK(length(claim_hash)=64),
  claimed_at INTEGER NOT NULL
) STRICT;
