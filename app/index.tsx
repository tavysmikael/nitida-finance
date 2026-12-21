import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useColorScheme, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import Storage from 'expo-sqlite/kv-store';
import { clearData, confirmImport, readEntries, undoLatest, type Mode, type Preview, type StoredEntry } from '../src/database';
import { chooseStatement, exportData, prepare } from '../src/files';
import { kinds, summarize, type Entry, type Kind } from '../src/finance';
import { demoStatement } from '../src/statements';
import { AccountsPanel, EntryPanel, LinkPanel, PlanningPanel, SpendingBreakdown, Upcoming, type WorkspaceUI } from '../src/workspace-ui';
import { readWorkspace } from '../src/workspace';
import { ConnectionsPanel } from '../src/connections-ui';

const tabs = ['Visão geral', 'Movimentações', 'Planejamento', 'Contas'] as const;
type Tab = typeof tabs[number];
type Detail = 'expense' | 'income' | 'balance';
const labels: Record<Kind, string> = {
  receita: 'Receita', despesa: 'Despesa', transferencia: 'Transferência própria',
  compra: 'Compra no cartão', pagamento: 'Pagamento de fatura', estorno: 'Estorno no cartão',
};
const detailTitles: Record<Detail, string> = {
  expense: 'Despesas do período', income: 'Receitas do período', balance: 'Saldo registrado',
};
const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dateLabel = (value: string) => value.split('-').reverse().join('/');
const monthLabel = (value: string) =>
  new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(value + '-01'));

export default function Home() {
  const dark = useColorScheme() === 'dark';
  const { width } = useWindowDimensions();
  const colors = dark
    ? { bg: '#111814', card: '#1b2620', ink: '#f0f6ef', muted: '#a8b9ae', accent: '#bde99d', onAccent: '#172910', line: '#3c4d43' }
    : { bg: '#f4f7f0', card: '#ffffff', ink: '#18271f', muted: '#4e6256', accent: '#28593e', onAccent: '#ffffff', line: '#d9e4da' };
  const [mode, setMode] = useState<Mode>('demo');
  const [tab, setTab] = useState<Tab>('Visão geral');
  const [entries, setEntries] = useState<StoredEntry[]>([]);
  const [preview, setPreview] = useState<Preview>();
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [overrides, setOverrides] = useState<Record<number, Entry>>({});
  const [typeLine, setTypeLine] = useState<number>();
  const [detail, setDetail] = useState<Detail>();
  const [hidden, setHidden] = useState(false);
  const [account, setAccount] = useState('Conta principal');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [workspace, setWorkspace] = useState<Awaited<ReturnType<typeof readWorkspace>>>({ accounts: [], plans: [], rules: [] });
  const [editor, setEditor] = useState<StoredEntry | 'new'>();
  const [showConnections, setShowConnections] = useState(false);
  const [monthOverride, setMonthOverride] = useState<string>();
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([Storage.getItem('mode'), Storage.getItem('hidden')]).then(([savedMode, savedHidden]) => {
      if (!active) return;
      if (savedMode === 'personal') setMode('personal');
      setHidden(savedHidden === 'true');
    }, () => {}).finally(() => { if (active) setPreferencesLoaded(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!preferencesLoaded) return;
    let active = true;
    Promise.all([readEntries(mode), readWorkspace(mode)]).then(([rows, data]) => {
      if (active) { setEntries(rows); setWorkspace(data); }
    },
      () => { if (active) setNotice('Não foi possível abrir a base local.'); });
    return () => { active = false; };
  }, [mode, preferencesLoaded]);

  const today = new Date();
  const localMonth = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0');
  const dateToday = localMonth + '-' + String(today.getDate()).padStart(2, '0');
  const month = monthOverride ?? (mode === 'demo' ? '2026-12' : localMonth);
  const totals = summarize(entries, month);
  const values = { expense: totals.expense, income: totals.income, balance: totals.balance };
  const items = { expense: totals.expenseItems, income: totals.incomeItems, balance: totals.balanceItems };
  const money = (value: number) => hidden ? '••••' : currency.format(value / 100);
  const copy = (value: ReactNode, muted = false) => <Text style={[styles.copy, { color: muted ? colors.muted : colors.ink }]}>{value}</Text>;
  const title = (value: string) => <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>{value}</Text>;
  const card = (value: ReactNode) => <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.line }]}>{value}</View>;
  const button = (label: string, action: () => void, primary = false, disabled = busy, accessibilityLabel?: string) => (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      onPress={action} style={[styles.button, { borderColor: colors.line,
        backgroundColor: primary ? colors.accent : colors.card, opacity: disabled ? 0.55 : 1 }]}>
      <Text style={[styles.buttonText, accessibilityLabel ? styles.iconButton : undefined,
        { color: primary ? colors.onAccent : colors.ink }]}>{label}</Text>
    </Pressable>
  );
  async function perform(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      await action();
    } catch (error) {
      setNotice(error instanceof Error && !/sqlite|constraint|database/i.test(error.message)
        ? error.message : 'Não foi possível concluir. Nenhuma alteração parcial foi aplicada ao lote.');
    } finally {
      setBusy(false);
    }
  }
  function openPreview(next: Preview | undefined) {
    if (!next) return;
    setOverrides({});
    setTypeLine(undefined);
    setExcluded(new Set(next.rows.filter((row) => row.status === 'review').map((row) => row.line)));
    setPreview(next);
  }
  function importDemo() {
    void perform(async () => openPreview(await prepare(mode, demoStatement, 'csv', 'Conta principal')));
  }
  function selectMode(next: Mode) {
    setEntries([]);
    setWorkspace({ accounts: [], plans: [], rules: [] });
    setMode(next);
    setMonthOverride(undefined);
    setAccount('Conta principal');
    setNotice('');
    setTab('Visão geral');
    void Storage.setItem('mode', next).catch(() => {});
  }
  async function reload() {
    const [rows, data] = await Promise.all([readEntries(mode), readWorkspace(mode)]);
    setEntries(rows);
    setWorkspace(data);
  }
  function changeMonth(offset: number) {
    const [year, current] = month.split('-').map(Number);
    setMonthOverride(new Date(Date.UTC(year, current - 1 + offset, 1)).toISOString().slice(0, 7));
  }
  const workspaceUI: WorkspaceUI = { copy, button, card, money, run: perform, colors, busy };
  function list(rows: StoredEntry[], displayCents = (entry: StoredEntry) => entry.cents, editable = false) {
    if (!rows.length) return copy('Nenhum lançamento neste recorte.', true);
    return rows.map((entry) => (
      <View key={entry.id} testID={'entry-' + entry.id} accessible={!editable}
        accessibilityLabel={!editable
          ? [entry.description, dateLabel(entry.date), labels[entry.kind], money(displayCents(entry))].join(', ')
          : undefined}
        style={[styles.row, { borderColor: colors.line }]}>
        <View style={styles.flex}>{copy(entry.description)}{copy(dateLabel(entry.date) + ' · ' + labels[entry.kind], true)}</View>
        {copy(money(displayCents(entry)))}
        {editable && entry.kind !== 'transferencia' && button('Editar', () => setEditor(entry))}
      </View>
    ));
  }
  const selected = preview?.rows.filter((row) => row.status !== 'duplicate' && !excluded.has(row.line)) ?? [];
  const selectedEntries = selected.map((row) => overrides[row.line] ?? row.entry);
  const invalidKind = selectedEntries.some(({ cents, kind }) =>
    (cents > 0 && ['despesa', 'compra', 'pagamento'].includes(kind)) ||
    (cents < 0 && ['receita', 'estorno'].includes(kind)));

  if (!preferencesLoaded) {
    return <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <View style={styles.content}>{title('Nítida')}{copy('Abrindo os dados locais…', true)}</View>
    </SafeAreaView>;
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <View style={styles.brandRow}>
        <Text style={[styles.brand, { color: colors.accent }]}>Nítida</Text>
        {button(hidden ? 'Mostrar valores' : 'Ocultar valores', () => {
          setHidden(!hidden);
          void Storage.setItem('hidden', String(!hidden)).catch(() => {});
        }, false, false)}
      </View>
      <ScrollView key={preview ? 'preview' : editor ? 'editor' : showConnections ? 'connections' : detail ?? tab}
        contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {copy(mode === 'demo' ? 'Demonstração · dados fictícios' : 'Base pessoal · neste aparelho', true)}
        {notice ? <Text accessibilityLiveRegion="polite" style={[styles.notice, { color: colors.ink, borderColor: colors.line }]}>{notice}</Text> : null}
        {preview ? <>
          {button('Cancelar revisão', () => setPreview(undefined))}
          {title('Revisar extrato')}
          {copy(preview.account + ' · ' + preview.format.toUpperCase(), true)}
          {preview.format === 'ofx' && copy('Confira o tipo atribuído. O OFX nem sempre distingue pagamentos, estornos e despesas.')}
          {preview.alreadyImported && copy('Este arquivo já foi importado nesta conta.')}
          {!!preview.errors.length && card(<>
            {copy('Importação parcial: linhas inválidas não serão incluídas.')}
            {preview.errors.map((error) => <Text key={error.line} style={{ color: colors.muted }}>Linha {error.line}: {error.reason}</Text>)}
          </>)}
          {preview.rows.map(({ line, entry: original, status }) => {
            const entry = overrides[line] ?? original;
            return <View key={line}>{card(<>
              {copy(entry.description + ' · ' + money(entry.cents))}
              {copy(dateLabel(entry.date) + ' · ' + labels[entry.kind], true)}
              {status === 'duplicate' ? copy('Já registrado; não será incluído.', true) : <>
                {status === 'review' && copy('Possível sobreposição. Inclua somente se for outro lançamento.')}
                {button(excluded.has(line) ? 'Incluir lançamento' : 'Ignorar lançamento', () => {
                  const next = new Set(excluded);
                  if (next.has(line)) next.delete(line); else next.add(line);
                  setExcluded(next);
                })}
                {button(typeLine === line ? 'Fechar opções de tipo' : 'Alterar tipo', () =>
                  setTypeLine(typeLine === line ? undefined : line))}
                {typeLine === line && kinds.filter((kind) => entry.cents > 0
                  ? ['receita', 'estorno', 'transferencia'].includes(kind)
                  : ['despesa', 'compra', 'pagamento', 'transferencia'].includes(kind)).map((kind) =>
                  <View key={kind}>{button(labels[kind], () => {
                    setOverrides({ ...overrides, [line]: { ...entry, kind } });
                    setTypeLine(undefined);
                  }, kind === entry.kind)}</View>)}
              </>}
            </>)}</View>;
          })}
          {button('Confirmar importação (' + selected.length + ')', () => void perform(async () => {
            await confirmImport(mode, preview, selected.map((row) => {
              const entry = overrides[row.line] ?? row.entry;
              return row.idConflict ? { ...entry, externalId: null } : entry;
            }));
            setPreview(undefined);
            await reload();
            if (mode === 'personal') {
              const mostRecent = selectedEntries.map((entry) => entry.date).sort().at(-1);
              if (mostRecent) setMonthOverride(mostRecent.slice(0, 7));
            }
            setTab('Visão geral');
            setNotice(selected.length + ' lançamentos importados.');
          }), true, busy || !selected.length || invalidKind)}
        </> : showConnections && mode === 'demo' ? <>
          {button('Voltar para Contas', () => setShowConnections(false))}
          {title('Open Finance simulado')}
          <ConnectionsPanel ui={workspaceUI} reload={reload} />
        </> : editor ? <>
          {title(editor === 'new' ? 'Nova movimentação' : 'Editar movimentação')}
          <EntryPanel ui={workspaceUI} accounts={workspace.accounts} mode={mode} today={dateToday}
            entry={editor === 'new' ? undefined : editor} close={() => setEditor(undefined)} reload={reload} />
        </> : detail ? <>
          {button('Voltar à visão geral', () => setDetail(undefined))}
          {title(detailTitles[detail])}
          {copy(money(values[detail]))}
          {copy(detail === 'balance' ? 'Todas as datas · entradas e saídas de caixa. Exclui compras e estornos no cartão.'
            : monthLabel(month) + (detail === 'expense'
              ? ' · despesas e compras, menos estornos. Exclui transferências e pagamentos de fatura.'
              : ' · apenas lançamentos classificados como receita.'), true)}
          {card(list(items[detail], detail === 'expense' ? (entry) => -entry.cents : undefined))}
          {detail === 'expense' && <SpendingBreakdown ui={workspaceUI} entries={totals.expenseItems} accent={colors.accent} />}
        </> : <>
          {title(tab)}
          {tab === 'Visão geral' && <>
            {mode === 'demo' && entries.length === 0 && button('Importar extrato fictício', importDemo, true)}
            {mode === 'demo' && entries.length === 0 && button('Abrir minha base pessoal', () => selectMode('personal'))}
            {card(<>
              {copy('Saldo registrado', true)}
              <Text style={[styles.amount, { color: colors.ink }]}>{money(totals.balance)}</Text>
              {copy(entries[0] ? 'Último lançamento em ' + dateLabel(entries[0].date) : 'Nenhum lançamento registrado', true)}
              {button('Ver composição do saldo', () => setDetail('balance'))}
            </>)}
            <View style={styles.period}>
              {button('‹', () => changeMonth(-1), false, busy, 'Mês anterior')}
              <Text style={[styles.periodLabel, { color: colors.muted }]}>{monthLabel(month)}</Text>
              {button('›', () => changeMonth(1), false, busy, 'Mês seguinte')}
            </View>
            <View style={styles.metrics}>
              <View style={styles.flex}>{button('Receitas\n' + money(totals.income), () => setDetail('income'))}</View>
              <View style={styles.flex}>{button('Despesas\n' + money(totals.expense), () => setDetail('expense'))}</View>
            </View>
            {mode === 'demo' && entries.length > 0 && button('Importar extrato fictício', importDemo, true)}
            {button('Importar CSV ou OFX', () => setTab('Contas'), mode === 'personal')}
            {button('Lançar movimentação', () => setEditor('new'))}
            <Upcoming ui={workspaceUI} plans={workspace.plans} entries={entries} today={dateToday} />
          </>}
          {tab === 'Movimentações' && <>
            {button('Lançar movimentação', () => setEditor('new'), true)}
            {card(list(entries, undefined, true))}
            <LinkPanel ui={workspaceUI} mode={mode} entries={entries} reload={reload} />
          </>}
          {tab === 'Planejamento' && <PlanningPanel ui={workspaceUI} mode={mode} plans={workspace.plans}
            entries={entries} month={month} today={dateToday} reload={reload} />}
          {tab === 'Contas' && <>
            {mode === 'demo' && button('Open Finance simulado', () => setShowConnections(true))}
            {card(<>
              {copy('Conta de destino')}
              {mode === 'demo' && copy('Use somente arquivos fictícios nesta base.', true)}
              <TextInput accessibilityLabel="Nome da conta de destino" value={account} onChangeText={setAccount} maxLength={80}
                style={[styles.input, { color: colors.ink, borderColor: colors.line }]} />
              {button('Escolher CSV ou OFX', () => void perform(async () => {
                openPreview(await chooseStatement(mode, account.trim()));
              }), true, busy || !account.trim())}
            </>)}
            <AccountsPanel ui={workspaceUI} accounts={workspace.accounts} mode={mode} reload={reload} />
            {button('Desfazer último lote', () => Alert.alert('Desfazer importação?', 'Apenas os lançamentos do último lote serão removidos.', [
              { text: 'Cancelar', style: 'cancel' },
              { text: 'Desfazer', style: 'destructive', onPress: () => void perform(async () => {
                await undoLatest(mode);
                await reload();
              }) },
            ]))}
            {button('Exportar dados locais', () => Alert.alert('Exportar dados?', 'O arquivo pode conter informações financeiras. Escolha com cuidado onde salvar ou compartilhar.', [
              { text: 'Cancelar', style: 'cancel' },
              { text: 'Exportar', onPress: () => void perform(async () => {
                if (await exportData(mode)) setNotice('Exportação salva na pasta selecionada.');
              }) },
            ]))}
            {button('Excluir dados desta base', () => Alert.alert('Excluir todos os lançamentos?', 'A outra base e as cópias exportadas não serão alteradas.', [
              { text: 'Cancelar', style: 'cancel' },
              { text: 'Excluir', style: 'destructive', onPress: () => void perform(async () => {
                await clearData(mode);
                await reload();
              }) },
            ]))}
            {button(mode === 'demo' ? 'Abrir minha base pessoal' : 'Voltar à demonstração',
              () => selectMode(mode === 'demo' ? 'personal' : 'demo'))}
          </>}
        </>}
      </ScrollView>
      {!preview && !detail && !editor && !showConnections && <View style={[styles.tabs, { borderColor: colors.line }]}>
        {tabs.map((name) => (
          <Pressable key={name} onPress={() => setTab(name)} disabled={busy} accessibilityRole="tab" accessibilityLabel={name}
            accessibilityState={{ selected: tab === name, disabled: busy }} style={styles.tab}>
            <Text style={{ color: tab === name ? colors.accent : colors.muted, textAlign: 'center', fontSize: 12,
              fontWeight: tab === name ? '800' : '500' }}>{name === 'Movimentações' && width < 450 ? 'Movimentos' : name}</Text>
          </Pressable>
        ))}
      </View>}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 20 },
  brand: { fontSize: 30, fontWeight: '800', letterSpacing: -1.3, flexShrink: 1 },
  title: { fontSize: 34, fontWeight: '800', letterSpacing: -1.1 },
  amount: { fontSize: 40, fontWeight: '800', letterSpacing: -1.5 },
  content: { padding: 20, gap: 14, maxWidth: 680, alignSelf: 'center', width: '100%' },
  copy: { fontSize: 15, lineHeight: 22 },
  card: { padding: 16, borderWidth: 1, borderRadius: 20, gap: 10 },
  button: { minHeight: 48, minWidth: 48, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderRadius: 14 },
  buttonText: { fontSize: 15, lineHeight: 22, fontWeight: '700' },
  iconButton: { textAlign: 'center', fontSize: 24 },
  notice: { fontSize: 15, padding: 12, borderWidth: 1, borderRadius: 12 },
  input: { minHeight: 48, padding: 10, borderWidth: 1, borderRadius: 10, fontSize: 16 },
  metrics: { flexDirection: 'row', gap: 12 },
  period: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  periodLabel: { flex: 1, textAlign: 'center', fontSize: 15, fontWeight: '600' },
  flex: { flex: 1 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  tabs: { flexDirection: 'row', borderTopWidth: 1, paddingHorizontal: 4 },
  tab: { flex: 1, minHeight: 54, padding: 4, alignItems: 'center', justifyContent: 'center' },
});
