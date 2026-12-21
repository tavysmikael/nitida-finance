import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import type { Entry } from './finance.ts';
import type { Statement } from './statements.ts';

export type Mode = 'demo' | 'personal';
export type StoredEntry = Entry & { id: number };
type Candidate = Statement['rows'][number] & { status: 'new' | 'duplicate' | 'review' };
export type Preview = { rows: Candidate[]; errors: Statement['errors']; digest: string;
  format: 'csv' | 'ofx'; account: string; alreadyImported: boolean };

const databases = new Map<Mode, Promise<SQLiteDatabase>>();

export const database = (mode: Mode) => {
  const cached = databases.get(mode);
  if (cached) return cached;
  const opening = openDatabaseAsync('nitida-' + mode + '.db').then(async (db) => {
    await db.execAsync('PRAGMA foreign_keys = ON');
    const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    if (version?.user_version === 0) {
      await db.withExclusiveTransactionAsync(async (tx) => {
        await tx.execAsync(`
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
          PRAGMA user_version = 1;
        `);
      });
    }
    return db;
  }).catch((error: unknown) => {
    databases.delete(mode);
    throw error;
  });
  databases.set(mode, opening);
  return opening;
};

export async function readEntries(mode: Mode) {
  const db = await database(mode);
  return db.getAllAsync<StoredEntry>('SELECT * FROM entries ORDER BY date DESC, id DESC');
}

export async function previewStatement(mode: Mode, statement: Statement, digest: string,
  format: 'csv' | 'ofx', account: string): Promise<Preview> {
  const db = await database(mode);
  const batch = await db.getFirstAsync('SELECT id FROM batches WHERE account = ? AND digest = ?', account, digest);
  const previous = await db.getAllAsync<Entry>('SELECT * FROM entries WHERE account = ?', account);
  const ids = new Map(previous.filter((entry) => entry.externalId).map((entry) => [entry.externalId, entry]));
  const visualKey = (entry: Entry) => JSON.stringify([entry.date, entry.description, entry.cents]);
  const visualKeys = new Set(previous.map(visualKey));
  const rows = statement.rows.map((row): Candidate => {
    const existing = ids.get(row.entry.externalId);
    const status = batch ? 'duplicate'
      : existing ? (visualKey(existing) === visualKey(row.entry) ? 'duplicate' : 'review')
      : visualKeys.has(visualKey(row.entry)) && (!row.entry.externalId ||
          previous.some((entry) => !entry.externalId && visualKey(entry) === visualKey(row.entry)))
        ? 'review' : 'new';
    return { ...row, status };
  });
  return { rows, digest, errors: statement.errors, format, account, alreadyImported: !!batch };
}

export async function confirmImport(mode: Mode, preview: Preview, entries: Entry[]) {
  if (!entries.length) return;
  const db = await database(mode);
  await db.withExclusiveTransactionAsync(async (tx) => {
    const batch = await tx.runAsync(
      'INSERT INTO batches (digest, format, account, created_at) VALUES (?, ?, ?, ?)',
      preview.digest, preview.format, preview.account, new Date().toISOString(),
    );
    for (const entry of entries) {
      await tx.runAsync(`
        INSERT INTO entries (batch_id, date, description, cents, kind, externalId, account)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `, batch.lastInsertRowId, entry.date, entry.description, entry.cents, entry.kind, entry.externalId, preview.account);
    }
  });
}

export async function undoLatest(mode: Mode) {
  const db = await database(mode);
  await db.withExclusiveTransactionAsync(async (tx) => {
    const batch = await tx.getFirstAsync<{ id: number }>('SELECT MAX(id) AS id FROM batches');
    if (batch?.id == null) return;
    await tx.runAsync('DELETE FROM entries WHERE batch_id = ?', batch.id);
    await tx.runAsync('DELETE FROM batches WHERE id = ?', batch.id);
  });
}

export async function clearData(mode: Mode) {
  const db = await database(mode);
  await db.withExclusiveTransactionAsync(async (tx) => {
    await tx.execAsync('DELETE FROM entries; DELETE FROM batches;');
  });
}
