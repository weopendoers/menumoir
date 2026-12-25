-- Apply after schema.sql and yummary.sql, including on existing installations.
-- The latest receipt doubles as the fence for all previous grant generations.
CREATE TABLE IF NOT EXISTS account_deletions (
  account_hash TEXT PRIMARY KEY NOT NULL CHECK(length(account_hash)=64),
  generation INTEGER NOT NULL CHECK(generation>0),
  operation_id TEXT NOT NULL CHECK(length(operation_id)=36),
  mode TEXT NOT NULL CHECK(mode IN ('data','account')),
  step TEXT NOT NULL CHECK(step IN ('revoke-old','reauthorize','revoke','complete')),
  lease TEXT,
  lease_until INTEGER,
  CHECK ((lease IS NULL) = (lease_until IS NULL))
) STRICT;

-- Keep ownership for new claims and exact legacy matches made by a verified account.
-- Unmapped claims keep their existing retention. A separate cleanup policy needs
-- review because dropping old claims can permit a duplicate automatic AI charge.
CREATE TABLE IF NOT EXISTS yummary_claim_accounts (
  claim_hash TEXT PRIMARY KEY NOT NULL REFERENCES yummary_claims(claim_hash) ON DELETE CASCADE,
  account_hash TEXT NOT NULL CHECK(length(account_hash)=64)
) STRICT;
CREATE INDEX IF NOT EXISTS yummary_claim_accounts_by_account ON yummary_claim_accounts(account_hash);

-- A spent invitation hash prevents reuse without retaining its previous owner.
CREATE TABLE IF NOT EXISTS spent_invitations (
  code_hash TEXT PRIMARY KEY NOT NULL CHECK(length(code_hash)=64)
) STRICT;
CREATE TRIGGER IF NOT EXISTS refuse_spent_invitation
  BEFORE INSERT ON invitations FOR EACH ROW
  WHEN EXISTS (SELECT 1 FROM spent_invitations WHERE code_hash=NEW.code_hash)
  BEGIN SELECT RAISE(ABORT, 'Invitation already spent'); END;
