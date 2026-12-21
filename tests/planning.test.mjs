import assert from 'node:assert/strict';
import test from 'node:test';
import { invoiceDue, installments, invoices } from '../src/planning.ts';

test('purchases cross invoice closing and clamp due dates to the calendar', () => {
  assert.equal(invoiceDue('2026-12-20', 20, 5), '2027-01-05');
  assert.equal(invoiceDue('2026-12-21', 20, 5), '2027-02-05');
  assert.equal(invoiceDue('2027-02-28', 28, 31), '2027-02-28');
  assert.equal(invoiceDue('2027-02-28', 31, 5), '2027-03-05');
  assert.deepEqual(installments(-10000, 3), [-3334, -3333, -3333]);
});

test('refunds and payments settle a specific invoice without erasing its history', () => {
  const first = { card: 'Cartão fictício', invoice: '2027-01-05' };
  const second = { ...first, invoice: '2027-02-05' };
  const rows = [
    { ...first, kind: 'compra', cents: -12000 },
    { ...first, kind: 'estorno', cents: 3000 },
    { ...first, kind: 'pagamento', cents: -9000 },
    { ...second, kind: 'compra', cents: -12000 },
  ];
  assert.deepEqual(invoices(rows).map(({ cents }) => cents), [0, 12000]);
});
