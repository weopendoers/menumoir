CREATE TABLE IF NOT EXISTS password_recovery (
  account TEXT NOT NULL,
  version TEXT NOT NULL,
  revision TEXT NOT NULL,
  owner TEXT NOT NULL,
  questions TEXT NOT NULL,
  capsule TEXT,
  successor TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  cooldown INTEGER NOT NULL DEFAULT 0,
  capability TEXT,
  expires INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account, version)
);

CREATE TABLE IF NOT EXISTS password_recovery_generations (
  account TEXT PRIMARY KEY NOT NULL,
  generation INTEGER NOT NULL CHECK (generation > 0)
);

CREATE TABLE IF NOT EXISTS password_recovery_retired (
  account TEXT NOT NULL,
  version TEXT NOT NULL,
  PRIMARY KEY (account, version)
);
