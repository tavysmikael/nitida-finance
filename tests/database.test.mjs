import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { mock } from 'node:test';
import { demoStatement, parseStatement } from '../src/statements.ts';

test('SQLite: overlapping statements, mode isolation, atomic confirmation and undo', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nitida-test-'));
  const handles = [];
  // The adapter executes the production schema and statements with Node's SQLite.
  mock.module('expo-sqlite', { exports: { openDatabaseAsync: async (name) => {
    const database = new DatabaseSync(join(directory, name));
    handles.push(database);
    const adapter = {
      execAsync: async (sql) => database.exec(sql),
      getFirstAsync: async (sql, ...args) => database.prepare(sql).get(...args) ?? null,
      getAllAsync: async (sql, ...args) => database.prepare(sql).all(...args),
      runAsync: async (sql, ...args) => {
        const result = database.prepare(sql).run(...args);
        return { lastInsertRowId: Number(result.lastInsertRowid), changes: result.changes };
      },
      withExclusiveTransactionAsync: async (callback) => {
        database.exec('BEGIN IMMEDIATE');
        try {
          await callback(adapter);
          database.exec('COMMIT');
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
      },
    };
    return adapter;
  } } });
  try {
    const { previewStatement, confirmImport, readEntries, undoLatest } = await import('../src/database.ts');
    const preview = (source, mode = 'demo') => previewStatement(mode, parseStatement(source, 'csv'),
      createHash('sha256').update(source).digest('hex'), 'csv', 'Conta principal');
    const first = await preview(demoStatement);
    await confirmImport('demo', first, first.rows.map(({ entry }) => entry));
    assert.equal((await readEntries('demo')).length, 8);
    assert.equal((await readEntries('personal')).length, 0);
    assert.equal((await preview(demoStatement)).alreadyImported, true);
    const overlap = await preview('data;descricao;valor;tipo;id\n' +
      '2026-12-05;Café da Praça;-24,00;despesa;demo-3\n' +
      '2026-12-05;Café da Praça;-24,00;despesa;demo-9\n' +
      '2026-12-05;Café da Praça;-24,00;despesa;');
    assert.deepEqual(overlap.rows.map(({ status }) => status), ['duplicate', 'new', 'review']);
    await assert.rejects(confirmImport('demo', overlap, [overlap.rows[1].entry, overlap.rows[0].entry]));
    assert.equal((await readEntries('demo')).length, 8);
    await confirmImport('demo', overlap, [overlap.rows[1].entry]);
    assert.equal((await readEntries('demo')).length, 9);
    await undoLatest('demo');
    assert.equal((await readEntries('demo')).length, 8);
    const reopened = new DatabaseSync(join(directory, 'nitida-demo.db'));
    handles.push(reopened);
    assert.equal(reopened.prepare('SELECT COUNT(*) AS count FROM entries').get().count, 8);
  } finally {
    handles.forEach((handle) => handle.close());
    await rm(directory, { recursive: true });
  }
});
