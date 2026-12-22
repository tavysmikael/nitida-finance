import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { mock } from 'node:test';
import { demoStatement, parseStatement } from '../src/statements.ts';
import { invoices } from '../src/planning.ts';
import { summarize } from '../src/finance.ts';
import { migrations } from '../src/migrations.ts';
import { consentStatus, institutions } from '../src/connection-domain.ts';

test('SQLite: overlapping statements, mode isolation, atomic confirmation and undo', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nitida-test-'));
  const handles = [];
  const legacy = new DatabaseSync(join(directory, 'nitida-demo.db'));
  legacy.exec(migrations[0] + 'PRAGMA user_version = 1');
  legacy.prepare(`
    INSERT INTO entries (date, description, cents, kind, account) VALUES (?, ?, ?, ?, ?)
  `).run('2026-11-22', 'Registro fictício anterior à migração', 500, 'receita', 'Conta anterior');
  legacy.close();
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
    const { previewStatement, confirmImport, readEntries, undoLatest, clearData } = await import('../src/database.ts');
    const preview = (source, mode = 'demo') => previewStatement(mode, parseStatement(source, 'csv'),
      createHash('sha256').update(source).digest('hex'), 'csv', 'Conta principal');
    const first = await preview(demoStatement);
    await confirmImport('demo', first, first.rows.map(({ entry }) => entry));
    assert.equal((await readEntries('demo')).length, 9);
    assert.equal((await readEntries('personal')).length, 0);
    assert.equal((await preview(demoStatement)).alreadyImported, true);
    const overlap = await preview('data;descricao;valor;tipo;id\n' +
      '2026-12-05;Café da Praça;-24,00;despesa;demo-3\n' +
      '2026-12-05;Café da Praça;-24,00;despesa;demo-9\n' +
      '2026-12-05;Café da Praça;-24,00;despesa;');
    assert.deepEqual(overlap.rows.map(({ status }) => status), ['duplicate', 'new', 'review']);
    await assert.rejects(confirmImport('demo', overlap, [overlap.rows[1].entry, overlap.rows[0].entry]));
    assert.equal((await readEntries('demo')).length, 9);
    await confirmImport('demo', overlap, [overlap.rows[1].entry]);
    assert.equal((await readEntries('demo')).length, 10);
    await undoLatest('demo');
    assert.equal((await readEntries('demo')).length, 9);
    const reopened = new DatabaseSync(join(directory, 'nitida-demo.db'));
    handles.push(reopened);
    assert.equal(reopened.prepare('SELECT COUNT(*) AS count FROM entries').get().count, 9);
    assert.equal(reopened.prepare('SELECT kind FROM accounts WHERE name = ?').get('Conta anterior').kind, 'conta');

    const { addAccount, saveEntry } = await import('../src/workspace.ts');
    await addAccount('personal', { name: 'Conta fictícia A', kind: 'conta', closing: null, due: null });
    await addAccount('personal', { name: 'Conta fictícia B', kind: 'conta', closing: null, due: null });
    await addAccount('personal', { name: 'Cartão fictício', kind: 'cartao', closing: 20, due: 5 });
    const draft = { account: 'Conta fictícia A', target: 'Conta fictícia B', card: 'Cartão fictício',
      category: '', remember: false, date: '2026-12-20', invoice: '2027-01-05', count: 1 };
    await saveEntry('personal', { ...draft, kind: 'compra', description: 'Compra parcelada', cents: 36000, count: 3 });
    await saveEntry('personal', { ...draft, kind: 'estorno', description: 'Estorno', cents: 3000 });
    await saveEntry('personal', { ...draft, kind: 'transferencia', description: 'Aporte interno', cents: 50000 });
    await saveEntry('personal', { ...draft, date: '2027-01-04', kind: 'pagamento', description: 'Pagamento de janeiro', cents: 9000 });
    const personal = await readEntries('personal');
    assert.deepEqual(invoices(personal).map(({ cents }) => cents), [0, 12000, 12000]);
    assert.equal(summarize(personal, '2026-12').expense, 9000);
    assert.equal(summarize(personal, '2027-01').expense, 12000);
    assert.equal(summarize(personal, '2027-01').balance, -9000);
    assert.equal(new Set(personal.filter(({ kind }) => kind === 'transferencia').map(({ transfer }) => transfer)).size, 1);
    assert.equal((await readEntries('demo')).length, 9);

    const { grantConsent, listConsents, syncConsent, closeConsent, removeConsentData } =
      await import('../src/connections.ts');
    await grantConsent(institutions[0], { accounts: true, transactions: true }, 7);
    const [consent] = await listConsents();
    assert.equal(consentStatus(consent, consent.granted_at), 'ativo');
    await syncConsent(consent.id);
    await syncConsent(consent.id);
    assert.equal((await readEntries('demo')).length, 10);
    assert.equal((await readEntries('personal')).length, personal.length);
    await assert.rejects(syncConsent(consent.id, new Date(consent.expires_at)), /não está ativa/);
    await closeConsent(consent.id, 'revoke');
    await assert.rejects(syncConsent(consent.id), /não está ativa/);
    assert.equal((await readEntries('demo')).length, 10);
    await removeConsentData(consent.id);
    assert.equal((await readEntries('demo')).length, 9);

    await grantConsent(institutions[1], { accounts: true, transactions: false }, 1);
    const [accountConsent] = await listConsents();
    await syncConsent(accountConsent.id);
    assert.equal((await readEntries('demo')).length, 9);
    await closeConsent(accountConsent.id, 'expire');
    await assert.rejects(syncConsent(accountConsent.id), /não está ativa/);
    await clearData('demo');
    assert.equal((await listConsents()).length, 0);
    assert.equal((await readEntries('demo')).length, 0);
    assert.equal((await readEntries('personal')).length, personal.length);
  } finally {
    handles.forEach((handle) => handle.close());
    await rm(directory, { recursive: true });
  }
});
