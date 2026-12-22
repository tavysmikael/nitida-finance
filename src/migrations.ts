export const migrations = [
  `
    CREATE TABLE batches (
      id INTEGER PRIMARY KEY, digest TEXT NOT NULL, format TEXT NOT NULL,
      account TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(account, digest)
    );
    CREATE TABLE entries (
      id INTEGER PRIMARY KEY, batch_id INTEGER REFERENCES batches(id) ON DELETE CASCADE,
      date TEXT NOT NULL, description TEXT NOT NULL, cents INTEGER NOT NULL,
      kind TEXT NOT NULL, externalId TEXT, account TEXT NOT NULL,
      UNIQUE(account, externalId)
    );
  `,
  `
    CREATE TABLE accounts (
      name TEXT PRIMARY KEY, kind TEXT NOT NULL, closing INTEGER, due INTEGER
    );
    INSERT INTO accounts (name, kind) SELECT DISTINCT account, 'conta' FROM entries;
    CREATE TABLE plans (
      id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL,
      cents INTEGER NOT NULL, date TEXT NOT NULL, source TEXT NOT NULL
    );
    CREATE TABLE category_rules (
      description TEXT PRIMARY KEY, category TEXT NOT NULL
    );
    ALTER TABLE entries ADD COLUMN card TEXT;
    ALTER TABLE entries ADD COLUMN invoice TEXT;
    ALTER TABLE entries ADD COLUMN category TEXT;
    ALTER TABLE entries ADD COLUMN transfer TEXT;
    ALTER TABLE entries ADD COLUMN series TEXT;
  `,
  `
    CREATE TABLE consents (
      id INTEGER PRIMARY KEY, institution TEXT NOT NULL, accounts INTEGER NOT NULL,
      transactions INTEGER NOT NULL, granted_at TEXT NOT NULL, expires_at TEXT NOT NULL,
      revoked_at TEXT, refreshed_at TEXT
    );
    ALTER TABLE accounts ADD COLUMN consent_id INTEGER REFERENCES consents(id);
    ALTER TABLE entries ADD COLUMN consent_id INTEGER REFERENCES consents(id);
  `,
];
