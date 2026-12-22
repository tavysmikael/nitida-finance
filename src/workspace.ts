import { database, type Mode } from './database.ts';
import { validDate, type Kind } from './finance.ts';
import { categoryKey, installmentDate, installments, invoiceDue, suggestCategory, type Account, type Plan } from './planning.ts';

export async function readWorkspace(mode: Mode) {
  const db = await database(mode);
  return {
    accounts: await db.getAllAsync<Account>('SELECT * FROM accounts ORDER BY kind, name'),
    plans: await db.getAllAsync<Plan>('SELECT * FROM plans ORDER BY date, id'),
    rules: await db.getAllAsync<{ description: string; category: string }>('SELECT * FROM category_rules ORDER BY description'),
  };
}

export async function addAccount(mode: Mode, account: Account) {
  const name = account.name.trim();
  if (!name || (account.kind === 'cartao' && ![account.closing, account.due].every(
    (day) => day != null && Number.isInteger(day) && day >= 1 && day <= 31,
  ))) throw new Error('Informe nome, fechamento e vencimento válidos.');
  const db = await database(mode);
  await db.runAsync('INSERT INTO accounts (name, kind, closing, due) VALUES (?, ?, ?, ?)',
    name, account.kind, account.closing, account.due);
}

export async function addPlan(mode: Mode, plan: Omit<Plan, 'id'>) {
  if (!plan.name.trim() || !validDate(plan.date) || !Number.isSafeInteger(plan.cents) || plan.cents <= 0 ||
      (plan.kind === 'investimento' && !plan.source.trim())) {
    throw new Error('Informe nome, data, valor positivo e, para investimentos, a origem do valor.');
  }
  const db = await database(mode);
  await db.runAsync('INSERT INTO plans (kind, name, cents, date, source) VALUES (?, ?, ?, ?, ?)',
    plan.kind, plan.name.trim(), plan.cents, plan.date, plan.source.trim());
}

interface Draft {
  id?: number;
  description: string;
  date: string;
  cents: number;
  kind: Kind;
  account: string;
  target: string;
  card: string;
  invoice: string;
  count: number;
  category: string;
  remember: boolean;
}

export async function saveEntry(mode: Mode, draft: Draft) {
  if (!draft.description.trim() || !validDate(draft.date) || !Number.isSafeInteger(draft.cents)
      || draft.cents < 1 || !draft.account) throw new Error('Informe descrição, data, conta e valor positivo.');
  const db = await database(mode);
  await db.withExclusiveTransactionAsync(async (tx) => {
    const cashAccount = await tx.getFirstAsync<Account>(
      "SELECT * FROM accounts WHERE name = ? AND kind = 'conta'", draft.account);
    if (!cashAccount) throw new Error('Cadastre ou selecione uma conta.');
    const prior = draft.id ? await tx.getFirstAsync<{ transfer: string | null; kind: Kind; series: string | null }>(
      'SELECT transfer, kind, series FROM entries WHERE id = ?', draft.id,
    ) : null;
    if (draft.id && !prior) throw new Error('O lançamento não está mais disponível.');
    if (prior?.transfer || (prior?.series && draft.kind !== prior.kind)) {
      throw new Error('O tipo e o vínculo deste lançamento não podem ser alterados por aqui.');
    }
    const kind = draft.kind;
    const isCard = ['compra', 'estorno', 'pagamento'].includes(kind);
    const card = isCard ? await tx.getFirstAsync<Account>(
      "SELECT * FROM accounts WHERE name = ? AND kind = 'cartao'", draft.card) : null;
    if (isCard && (!card?.closing || !card.due)) throw new Error('Cadastre ou selecione um cartão.');
    if (['estorno', 'pagamento'].includes(kind) && !validDate(draft.invoice)) {
      throw new Error('Informe a data de vencimento da fatura.');
    }
    const description = draft.description.trim();
    const category = draft.category.trim() ||
      (await tx.getFirstAsync<{ category: string }>('SELECT category FROM category_rules WHERE description = ?',
        categoryKey(description)))?.category || suggestCategory(description);
    if (draft.remember && category) {
      await tx.runAsync('INSERT OR REPLACE INTO category_rules (description, category) VALUES (?, ?)',
        categoryKey(description), category);
    }
    if (kind === 'transferencia' && !draft.id) {
      const target = await tx.getFirstAsync<Account>(
        "SELECT * FROM accounts WHERE name = ? AND kind = 'conta'", draft.target);
      if (!target || target.name === cashAccount.name) throw new Error('Escolha duas contas diferentes.');
      const outgoing = await tx.runAsync(`
        INSERT INTO entries (date, description, cents, kind, account) VALUES (?, ?, ?, ?, ?)
      `, draft.date, description, -draft.cents, kind, cashAccount.name);
      const key = 'transferencia-' + outgoing.lastInsertRowId;
      await tx.runAsync('UPDATE entries SET transfer = ? WHERE id = ?', key, outgoing.lastInsertRowId);
      await tx.runAsync(`
        INSERT INTO entries (date, description, cents, kind, account, transfer) VALUES (?, ?, ?, ?, ?, ?)
      `, draft.date, description, draft.cents, kind, target.name, key);
      return;
    }
    if (kind === 'transferencia') throw new Error('Associe as pontas na lista de movimentações.');
    const cents = ['receita', 'estorno'].includes(kind) ? draft.cents : -draft.cents;
    const due = (index: number) => kind === 'compra' && card?.closing && card.due
      ? (draft.id && validDate(draft.invoice) ? draft.invoice : invoiceDue(draft.date, card.closing, card.due, index))
      : card ? draft.invoice : null;
    if (draft.id) {
      await tx.runAsync(`
        UPDATE entries SET date = ?, description = ?, cents = ?, kind = ?, account = ?, card = ?, invoice = ?, category = ?
        WHERE id = ?
      `, draft.date, description, cents, kind, cashAccount.name, card?.name ?? null, due(0), category, draft.id);
      return;
    }
    const parts = installments(cents, kind === 'compra' ? draft.count : 1);
    if (parts.some((part) => part === 0)) throw new Error('O valor não permite tantas parcelas.');
    let series: string | null = null;
    for (const [index, part] of parts.entries()) {
      const label = parts.length === 1 ? description : description + ' · ' + (index + 1) + '/' + parts.length;
      const result: { lastInsertRowId: number } = await tx.runAsync(`
        INSERT INTO entries (date, description, cents, kind, account, card, invoice, category, series)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, installmentDate(draft.date, index), label, part, kind, cashAccount.name, card?.name ?? null, due(index), category, series);
      if (index === 0 && parts.length > 1) {
        series = 'parcelamento-' + result.lastInsertRowId;
        await tx.runAsync('UPDATE entries SET series = ? WHERE id = ?', series, result.lastInsertRowId);
      }
    }
  });
}

export async function linkTransfer(mode: Mode, firstId: number, secondId: number) {
  const db = await database(mode);
  await db.withExclusiveTransactionAsync(async (tx) => {
    const rows = await tx.getAllAsync<{ id: number; account: string; cents: number }>(`
      SELECT id, account, cents FROM entries
      WHERE id IN (?, ?) AND kind = 'transferencia' AND transfer IS NULL
    `, firstId, secondId);
    if (rows.length !== 2 || rows[0].account === rows[1].account || rows[0].cents !== -rows[1].cents) {
      throw new Error('Selecione pontas de mesmo valor, sinais opostos e contas diferentes.');
    }
    await tx.runAsync('UPDATE entries SET transfer = ? WHERE id IN (?, ?)',
      'transferencia-' + Math.min(firstId, secondId), firstId, secondId);
  });
}
