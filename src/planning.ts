import type { Entry } from './finance.ts';

export interface Account {
  name: string;
  kind: 'conta' | 'cartao';
  closing: number | null;
  due: number | null;
}

export interface LedgerEntry extends Entry {
  id: number;
  account: string;
  card: string | null;
  invoice: string | null;
  category: string | null;
  transfer: string | null;
}

export type PlanKind = 'orcamento' | 'meta' | 'compromisso' | 'investimento';

export interface Plan {
  id: number;
  kind: PlanKind;
  name: string;
  cents: number;
  date: string;
  source: string;
}

function dateInMonth(year: number, month: number, day: number) {
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, last))).toISOString().slice(0, 10);
}

export function invoiceDue(date: string, closing: number, due: number, installment = 0) {
  const [year, month, day] = date.split('-').map(Number);
  const clampedClose = Number(dateInMonth(year, month - 1, closing).slice(-2));
  const offset = Number(day > clampedClose) + Number(due <= closing) + installment;
  return dateInMonth(year, month - 1 + offset, due);
}

export function installments(cents: number, count: number) {
  if (!Number.isSafeInteger(cents) || !Number.isInteger(count) || count < 1 || count > 48) {
    throw new Error('Informe entre 1 e 48 parcelas.');
  }
  const base = Math.trunc(cents / count);
  const remainder = cents - base * count;
  return Array.from({ length: count }, (_, index) => base + (index < Math.abs(remainder) ? Math.sign(remainder) : 0));
}

export function installmentDate(date: string, index: number) {
  const [year, month, day] = date.split('-').map(Number);
  return dateInMonth(year, month - 1 + index, day);
}

export function invoices(entries: LedgerEntry[]) {
  const balances = new Map<string, { card: string; due: string; cents: number; entries: LedgerEntry[] }>();
  for (const entry of entries) {
    if (!entry.card || !entry.invoice || !['compra', 'estorno', 'pagamento'].includes(entry.kind)) continue;
    const key = JSON.stringify([entry.card, entry.invoice]);
    const balance = balances.get(key) ?? { card: entry.card, due: entry.invoice, cents: 0, entries: [] };
    balance.cents += entry.kind === 'pagamento' ? entry.cents : -entry.cents;
    balance.entries.push(entry);
    balances.set(key, balance);
  }
  return [...balances.values()].sort((left, right) => left.due.localeCompare(right.due));
}

export function categoryKey(description: string) {
  return description.trim().toLocaleLowerCase('pt-BR').normalize('NFKC');
}

export function suggestCategory(description: string) {
  const normalized = categoryKey(description);
  if (/mercado|padaria|açougue|café|restaurante/.test(normalized)) return 'Alimentação';
  if (/ônibus|metrô|combustível/.test(normalized)) return 'Transporte';
  if (/farmácia|clínica/.test(normalized)) return 'Saúde';
  return null;
}
