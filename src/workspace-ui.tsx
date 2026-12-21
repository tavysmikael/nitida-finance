import { useState, type ReactNode } from 'react';
import { Text, TextInput, View } from 'react-native';
import { kinds, type Kind } from './finance';
import { invoices, suggestCategory, type Account, type LedgerEntry, type Plan, type PlanKind } from './planning';
import { addAccount, addPlan, linkTransfer, saveEntry } from './workspace';
import type { Mode } from './database';

export interface WorkspaceUI {
  copy: (text: ReactNode, muted?: boolean) => ReactNode;
  button: (label: string, action: () => void, primary?: boolean, disabled?: boolean) => ReactNode;
  card: (body: ReactNode) => ReactNode;
  money: (cents: number) => string;
  run: (action: () => Promise<void>) => Promise<void>;
  colors: { ink: string; line: string };
  busy: boolean;
}

const labels: Record<Kind, string> = {
  receita: 'Receita', despesa: 'Despesa à vista', transferencia: 'Transferência própria',
  compra: 'Compra no cartão', estorno: 'Estorno no cartão', pagamento: 'Pagamento de fatura',
};
const plansLabels: Record<PlanKind, string> = {
  orcamento: 'Orçamento por categoria', meta: 'Meta de reserva', compromisso: 'Compromisso previsto', investimento: 'Posição de investimento',
};
const dateLabel = (value: string) => value.split('-').reverse().join('/');
function amount(input: string) {
  const match = /^(\d{1,10})(?:[,.](\d{1,2}))?$/.exec(input.trim());
  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : NaN;
}

function Field({ ui, label, value, change, numeric = false }: {
  ui: WorkspaceUI; label: string; value: string; change: (value: string) => void; numeric?: boolean;
}) {
  return <View style={{ gap: 4 }}>
    {ui.copy(label, true)}
    <TextInput accessibilityLabel={label} value={value} onChangeText={change} editable={!ui.busy}
      keyboardType={numeric ? 'decimal-pad' : 'default'} autoCapitalize="none"
      style={{ minHeight: 48, borderWidth: 1, borderColor: ui.colors.line, color: ui.colors.ink,
        borderRadius: 10, padding: 10, fontSize: 16 }} />
  </View>;
}

function Options({ ui, options, active, choose }: {
  ui: WorkspaceUI; options: string[]; active: string; choose: (option: string) => void;
}) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
    {options.map((option) => <View key={option}>
      {ui.button(option + (option === active ? ' (selecionado)' : ''), () => choose(option), option === active)}
    </View>)}
  </View>;
}

export function AccountsPanel({ ui, accounts, mode, reload }: {
  ui: WorkspaceUI; accounts: Account[]; mode: Mode; reload: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Account['kind']>('conta');
  const [closing, setClosing] = useState('20');
  const [due, setDue] = useState('5');
  return <>
    {accounts.length > 0 && ui.card(accounts.map((account) => <View key={account.name}>
      {ui.copy(account.name)}
      {ui.copy(account.kind === 'cartao' ? 'Cartão · fecha dia ' + account.closing + ' · vence dia ' + account.due : 'Conta', true)}
    </View>))}
    {ui.card(<>
      <Text accessibilityRole="header" style={{ color: ui.colors.ink, fontSize: 19, fontWeight: '700' }}>Nova conta ou cartão</Text>
      <Options ui={ui} options={['Conta', 'Cartão']} active={kind === 'conta' ? 'Conta' : 'Cartão'}
        choose={(option) => setKind(option === 'Conta' ? 'conta' : 'cartao')} />
      <Field ui={ui} label="Nome" value={name} change={setName} />
      {kind === 'cartao' && <>
        <Field ui={ui} label="Dia de fechamento" value={closing} change={setClosing} numeric />
        <Field ui={ui} label="Dia de vencimento" value={due} change={setDue} numeric />
      </>}
      {ui.button('Cadastrar', () => void ui.run(async () => {
        await addAccount(mode, { name, kind, closing: kind === 'cartao' ? Number(closing) : null,
          due: kind === 'cartao' ? Number(due) : null });
        setName('');
        await reload();
      }), true)}
    </>)}
  </>;
}

export function EntryPanel({ ui, accounts, mode, today, entry, close, reload }: {
  ui: WorkspaceUI; accounts: Account[]; mode: Mode; today: string; entry?: LedgerEntry;
  close: () => void; reload: () => Promise<void>;
}) {
  const cash = accounts.filter((account) => account.kind === 'conta').map((account) => account.name);
  const cards = accounts.filter((account) => account.kind === 'cartao').map((account) => account.name);
  const [kind, setKind] = useState<Kind>(entry?.kind ?? 'despesa');
  const [account, setAccount] = useState(entry?.account ?? cash[0] ?? '');
  const [target, setTarget] = useState('');
  const [card, setCard] = useState(entry?.card ?? cards[0] ?? '');
  const [invoice, setInvoice] = useState(entry?.invoice ?? '');
  const [description, setDescription] = useState(entry?.description ?? '');
  const [date, setDate] = useState(entry?.date ?? today);
  const [value, setValue] = useState(entry ? (Math.abs(entry.cents) / 100).toFixed(2).replace('.', ',') : '');
  const [count, setCount] = useState('1');
  const [category, setCategory] = useState(entry?.category ?? '');
  const [remember, setRemember] = useState(false);
  const suggestion = suggestCategory(description);
  return <>
    {ui.button('Cancelar edição', close)}
    {ui.card(<>
      <Options ui={ui} options={kinds.map((option) => labels[option])} active={labels[kind]}
        choose={(option) => setKind(kinds.find((key) => labels[key] === option) ?? kind)} />
      {ui.copy(cash.length ? 'Conta' : 'Cadastre uma conta na aba Contas antes de lançar.', true)}
      <Options ui={ui} options={cash} active={account} choose={setAccount} />
      {kind === 'transferencia' && <>
        {ui.copy('Conta de destino', true)}
        <Options ui={ui} options={cash.filter((name) => name !== account)} active={target} choose={setTarget} />
      </>}
      {['compra', 'estorno', 'pagamento'].includes(kind) && <>
        {ui.copy(cards.length ? 'Cartão' : 'Cadastre um cartão na aba Contas.', true)}
        <Options ui={ui} options={cards} active={card} choose={setCard} />
      </>}
      {['estorno', 'pagamento'].includes(kind) && <Field ui={ui} label="Vencimento da fatura (AAAA-MM-DD)"
        value={invoice} change={setInvoice} />}
      {kind === 'compra' && !entry && <Field ui={ui} label="Quantidade de parcelas" value={count} change={setCount} numeric />}
      <Field ui={ui} label="Descrição" value={description} change={setDescription} />
      <Field ui={ui} label="Data (AAAA-MM-DD)" value={date} change={setDate} />
      <Field ui={ui} label="Valor (R$)" value={value} change={setValue} numeric />
      <Field ui={ui} label="Categoria (opcional)" value={category} change={setCategory} />
      {!category && suggestion && ui.copy('Sugestão: ' + suggestion + ' (palavra na descrição).', true)}
      {ui.button(remember ? 'Aplicar a descrições iguais: sim' : 'Aplicar a descrições iguais: não', () => setRemember(!remember))}
      {ui.button('Salvar movimentação', () => void ui.run(async () => {
        await saveEntry(mode, { id: entry?.id, kind, account, target, card, invoice, description, date, cents: amount(value),
          count: Number(count), category, remember });
        await reload();
        close();
      }), true, ui.busy || !cash.length)}
    </>)}
  </>;
}

export function LinkPanel({ ui, mode, entries, reload }: {
  ui: WorkspaceUI; mode: Mode; entries: LedgerEntry[]; reload: () => Promise<void>;
}) {
  const [first, setFirst] = useState<LedgerEntry>();
  const unlinked = entries.filter((entry) => entry.kind === 'transferencia' && !entry.transfer);
  if (unlinked.length < 2) return null;
  const choices = first ? unlinked.filter((entry) => entry.account !== first.account && entry.cents === -first.cents) : unlinked;
  return ui.card(<>
    {ui.copy(first ? 'Escolha a outra ponta' : 'Associar pontas de transferência')}
    {first && ui.button('Cancelar associação', () => setFirst(undefined))}
    {!choices.length && ui.copy('Nenhuma ponta compatível nas outras contas.', true)}
    {choices.map((entry) => <View key={entry.id}>{ui.button(
      entry.description + ' · ' + entry.account + ' · ' + ui.money(entry.cents), () => {
        if (!first) { setFirst(entry); return; }
        void ui.run(async () => {
          await linkTransfer(mode, first.id, entry.id);
          setFirst(undefined);
          await reload();
        });
      })}</View>)}
  </>);
}

export function PlanningPanel({ ui, mode, plans, entries, month, today, reload }: {
  ui: WorkspaceUI; mode: Mode; plans: Plan[]; entries: LedgerEntry[]; month: string; today: string; reload: () => Promise<void>;
}) {
  const [kind, setKind] = useState<PlanKind>('orcamento');
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [date, setDate] = useState(today);
  const [source, setSource] = useState('');
  const planTypes = Object.keys(plansLabels) as PlanKind[];
  const investments = plans.filter((plan) => plan.kind === 'investimento');
  return <>
    {investments.length > 0 && ui.card(ui.copy('Patrimônio cadastrado em investimentos: ' +
      ui.money(investments.reduce((total, plan) => total + plan.cents, 0))))}
    {plans.filter((plan) => plan.kind !== 'orcamento' || plan.date.startsWith(month)).map((plan) => {
      const spent = entries.filter((entry) => entry.category === plan.name && entry.date.startsWith(month) &&
        ['despesa', 'compra', 'estorno'].includes(entry.kind)).reduce((sum, entry) => sum - entry.cents, 0);
      return <View key={plan.id}>{ui.card(<>
        {ui.copy(plan.name + ' · ' + ui.money(plan.cents))}
        {ui.copy(plansLabels[plan.kind] + ' · ' + dateLabel(plan.date), true)}
        {plan.kind === 'orcamento' && ui.copy(ui.money(spent) + ' utilizados no mês', true)}
        {plan.kind === 'investimento' && ui.copy('Origem: ' + plan.source, true)}
      </>)}</View>;
    })}
    {ui.card(<>
      <Options ui={ui} options={Object.values(plansLabels)} active={plansLabels[kind]}
        choose={(option) => setKind(planTypes.find((key) => plansLabels[key] === option) ?? kind)} />
      <Field ui={ui} label={kind === 'orcamento' ? 'Nome da categoria' : 'Nome'} value={name} change={setName} />
      <Field ui={ui} label="Valor (R$)" value={value} change={setValue} numeric />
      <Field ui={ui} label="Data de referência (AAAA-MM-DD)" value={date} change={setDate} />
      {kind === 'investimento' && <Field ui={ui} label="Origem do valor" value={source} change={setSource} />}
      {ui.button('Salvar planejamento', () => void ui.run(async () => {
        await addPlan(mode, { kind, name, cents: amount(value), date, source });
        setName('');
        setValue('');
        await reload();
      }), true)}
    </>)}
  </>;
}

export function Upcoming({ ui, plans, entries, today }: {
  ui: WorkspaceUI; plans: Plan[]; entries: LedgerEntry[]; today: string;
}) {
  const open = invoices(entries).filter((invoice) => invoice.cents > 0);
  const next = plans.filter((plan) => plan.kind === 'compromisso' && plan.date >= today).slice(0, 3);
  const [shown, setShown] = useState<string>();
  return <>
    {ui.card(<>
      {ui.copy('Faturas abertas', true)}
      {!open.length && ui.copy('Nenhuma fatura aberta.')}
      {open.map((invoice) => {
        const key = JSON.stringify([invoice.card, invoice.due]);
        return <View key={key} style={{ gap: 6 }}>
          {ui.button(invoice.card + ' · ' + dateLabel(invoice.due) + ' · ' + ui.money(invoice.cents),
            () => setShown(shown === key ? undefined : key))}
          {shown === key && <>
            {ui.copy('Compras menos estornos e pagamentos desta fatura.', true)}
            {invoice.entries.map((entry) => <View key={entry.id}>
              {ui.copy(entry.description + ' · ' + labels[entry.kind] + ' · ' +
                ui.money(entry.kind === 'pagamento' ? entry.cents : -entry.cents))}
            </View>)}
          </>}
        </View>;
      })}
    </>)}
    {ui.card(<>
      {ui.copy('Próximos compromissos · previsão', true)}
      {!next.length && ui.copy('Nenhum compromisso previsto.')}
      {next.map((plan) => <View key={plan.id}>
        {ui.copy(dateLabel(plan.date) + ' · ' + plan.name + ' · ' + ui.money(plan.cents))}
      </View>)}
    </>)}
  </>;
}

export function SpendingBreakdown({ ui, entries, accent }: {
  ui: WorkspaceUI; entries: LedgerEntry[]; accent: string;
}) {
  const groups = new Map<string, number>();
  for (const entry of entries) {
    const category = entry.category || 'Sem categoria';
    groups.set(category, (groups.get(category) ?? 0) - entry.cents);
  }
  if (!groups.size) return null;
  const limit = Math.max(1, ...Array.from(groups.values(), Math.abs));
  return ui.card(<>
    {ui.copy('Despesas por categoria', true)}
    {[...groups.entries()].sort(([, left], [, right]) => right - left).map(([category, cents]) => (
      <View key={category} style={{ gap: 3 }}>
        {ui.copy(category + ' · ' + ui.money(cents))}
        {!ui.money(cents).includes('•') && <View accessibilityElementsHidden importantForAccessibility="no"
          style={{ height: 4, borderRadius: 2, backgroundColor: accent, opacity: cents < 0 ? 0.42 : 1,
            width: (Math.abs(cents) / limit * 100) + '%' }} />}
      </View>
    ))}
  </>);
}
