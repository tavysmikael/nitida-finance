import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { consentStatus, institutions, type Consent, type Institution } from './connection-domain';
import { closeConsent, grantConsent, listConsents, removeConsentData, syncConsent } from './connections';
import type { WorkspaceUI } from './workspace-ui';

const timestamp = (value: string) => new Date(value).toLocaleString('pt-BR');
const scopes = (accounts: boolean, transactions: boolean) =>
  [accounts ? 'Contas' : '', transactions ? 'Movimentações' : ''].filter(Boolean).join(' e ');

export function ConnectionsPanel({ ui, reload }: { ui: WorkspaceUI; reload: () => Promise<void> }) {
  const [consents, setConsents] = useState<Consent[]>([]);
  const [institution, setInstitution] = useState<Institution>();
  const [accounts, setAccounts] = useState(true);
  const [transactions, setTransactions] = useState(true);
  const [days, setDays] = useState(7);
  const [now, setNow] = useState(() => new Date().toISOString());
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    listConsents().then((rows) => { if (active) setConsents(rows); },
      () => { if (active) setNotice('Não foi possível abrir as autorizações simuladas.'); });
    const timer = setInterval(() => setNow(new Date().toISOString()), 1000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  async function refresh() {
    setConsents(await listConsents());
    setNow(new Date().toISOString());
    await reload();
  }

  return <>
    {ui.copy('Simulação · instituições e dados fictícios. O Nítida não se conecta a bancos e não pede credenciais.', true)}
    {notice ? ui.card(ui.copy(notice)) : null}
    {ui.card(<>
      {ui.copy('Escolher instituição fictícia')}
      {institutions.map((item) => <View key={item}>
        {ui.button(item + (institution === item ? ' (selecionada)' : ''), () => setInstitution(item), institution === item)}
      </View>)}
      {institution && <>
        {ui.copy('Dados que esta simulação pode consultar')}
        {ui.button('Contas: ' + (accounts ? 'permitido' : 'não permitido'), () => setAccounts(!accounts))}
        {ui.button('Movimentações: ' + (transactions ? 'permitido' : 'não permitido'), () => setTransactions(!transactions))}
        {ui.copy('Prazo de autorização simulada')}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {[1, 7, 30].map((item) => <View key={item}>
            {ui.button(item + (item === 1 ? ' dia' : ' dias'), () => setDays(item), days === item)}
          </View>)}
        </View>
        {ui.button('Autorizar simulação', () => void ui.run(async () => {
          await grantConsent(institution, { accounts, transactions }, days);
          await refresh();
          setInstitution(undefined);
          setNotice('Autorização simulada registrada. Nenhum banco foi consultado.');
        }), true, ui.busy || (!accounts && !transactions))}
      </>}
    </>)}
    {consents.map((consent) => {
      const status = consentStatus(consent, now);
      return <View key={consent.id}>{ui.card(<>
        {ui.copy(consent.institution + ' · consentimento simulado ' + status)}
        {ui.copy('Dados: ' + scopes(!!consent.accounts, !!consent.transactions), true)}
        {ui.copy('Expira em ' + timestamp(consent.expires_at), true)}
        {ui.copy(consent.refreshed_at ? 'Última atualização simulada: ' + timestamp(consent.refreshed_at)
          : 'Nenhuma atualização simulada ainda.', true)}
        {ui.button('Atualizar dados simulados', () => void ui.run(async () => {
          await syncConsent(consent.id);
          await refresh();
          setNotice('Dados fictícios atualizados na demonstração.');
        }), false, ui.busy || status !== 'ativo')}
        {status === 'ativo' && ui.button('Simular expiração', () => void ui.run(async () => {
          await closeConsent(consent.id, 'expire');
          await refresh();
          setNotice('Prazo simulado encerrado; novas atualizações foram bloqueadas.');
        }))}
        {status !== 'revogado' && ui.button('Revogar autorização simulada', () => Alert.alert(
          'Revogar simulação?', 'Isso bloqueia atualizações futuras, mas preserva os dados fictícios já importados.',
          [{ text: 'Cancelar', style: 'cancel' }, { text: 'Revogar', style: 'destructive', onPress: () => void ui.run(async () => {
            await closeConsent(consent.id, 'revoke');
            await refresh();
            setNotice('Autorização simulada revogada; novas atualizações foram bloqueadas.');
          }) }],
        ))}
        {ui.button('Remover dados fictícios importados', () => Alert.alert(
          'Remover dados da simulação?', 'Remove os registros associados a esta autorização. Não muda o estado do consentimento.',
          [{ text: 'Cancelar', style: 'cancel' }, { text: 'Remover', style: 'destructive', onPress: () => void ui.run(async () => {
            await removeConsentData(consent.id);
            await refresh();
            setNotice('Dados fictícios desta autorização removidos.');
          }) }],
        ))}
      </>)}</View>;
    })}
  </>;
}
