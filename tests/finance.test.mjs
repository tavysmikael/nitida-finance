import assert from 'node:assert/strict';
import test from 'node:test';
import { summarize } from '../src/finance.ts';
import { demoStatement, parseStatement } from '../src/statements.ts';

test('the December demo excludes internal transfers and card bill payments from expenses', () => {
  const parsed = parseStatement(demoStatement, 'csv');
  assert.deepEqual(parsed.errors, []);
  const entries = parsed.rows.map(({ entry }) => entry);
  const result = summarize(entries, '2026-12');
  assert.equal(result.income, 480000);
  assert.equal(result.expense, 32490);
  assert.equal(result.balance, 397510);
  assert.deepEqual(result.expenseItems.map(({ externalId }) => externalId),
    ['demo-2', 'demo-3', 'demo-4', 'demo-5', 'demo-6']);
  assert.equal(result.expense, -result.expenseItems.reduce((sum, item) => sum + item.cents, 0));
  assert.equal(summarize(entries, '2027-01').expense, 0);
});

test('CSV accepts quoted descriptions and reports invalid dates and repeated source IDs', () => {
  const csv = 'data;descricao;valor;tipo;id\n2026-02-28;"Café; ""especial""";-12,00;despesa;1\n' +
    '2026-02-30;Inválido;-12,00;despesa;2\n2026-02-28;Repetido;-12,00;despesa;1';
  const parsed = parseStatement(csv, 'csv');
  assert.equal(parsed.rows[0].entry.description, 'Café; "especial"');
  assert.deepEqual(parsed.errors.map(({ line }) => line), [3, 4]);
  assert.throws(() => parseStatement('data,valor\n12/12,10', 'csv'), /Cabeçalho/);
});

test('OFX reads signed amounts, FITID, and YYYYMMDD with timezone suffix', () => {
  const ofx = '<OFX><BANKTRANLIST>' +
    '<STMTTRN><TRNTYPE>DEBIT\n<DTPOSTED>20261203100000[-3:BRT]\n<TRNAMT>-25.00\n<FITID>ABC\n<NAME>Lanche\n</STMTTRN>' +
    '</BANKTRANLIST></OFX>';
  const parsed = parseStatement(ofx, 'ofx');
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.rows[0].entry,
    { date: '2026-12-03', cents: -2500, externalId: 'ABC', description: 'Lanche', kind: 'despesa' });
  assert.throws(() => parseStatement(ofx.replace('</STMTTRN>', ''), 'ofx'), /incompleto/);
});
