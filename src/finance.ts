export type Kind = 'receita' | 'despesa' | 'transferencia' | 'compra' | 'pagamento' | 'estorno';

export interface Entry {
  date: string;
  description: string;
  cents: number;
  kind: Kind;
  externalId: string | null;
}

export const kinds: readonly Kind[] = [
  'receita', 'despesa', 'transferencia', 'compra', 'pagamento', 'estorno',
];

export function validDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(date);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

export function summarize<T extends Entry>(entries: T[], month: string) {
  const period = entries.filter((entry) => entry.date.startsWith(month + '-'));
  const incomeItems = period.filter((entry) => entry.kind === 'receita');
  const expenseItems = period.filter((entry) => ['despesa', 'compra', 'estorno'].includes(entry.kind));
  const balanceItems = entries.filter((entry) => !['compra', 'estorno'].includes(entry.kind));
  const sum = (items: Entry[]) => items.reduce((total, entry) => total + entry.cents, 0);
  return { incomeItems, expenseItems, balanceItems, income: sum(incomeItems),
    expense: expenseItems.reduce((total, entry) => total - entry.cents, 0), balance: sum(balanceItems) };
}
