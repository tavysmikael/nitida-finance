import { consentStatus, institutions, type Consent, type Institution } from './connection-domain.ts';
import { database } from './database.ts';

const fixture = {
  [institutions[0]]: { account: 'Simulação · Conta Ipê', transaction: 'Padaria Ipê (fictícia)', cents: -2450 },
  [institutions[1]]: { account: 'Simulação · Conta Horizonte', transaction: 'Mercado Horizonte (fictício)', cents: -5800 },
};

export async function listConsents() {
  return (await database('demo')).getAllAsync<Consent>('SELECT * FROM consents ORDER BY id DESC');
}

export async function grantConsent(institution: Institution, scopes: { accounts: boolean; transactions: boolean }, days: number) {
  if (!institutions.includes(institution) || (!scopes.accounts && !scopes.transactions) || ![1, 7, 30].includes(days)) {
    throw new Error('Selecione a instituição, pelo menos um escopo e um prazo.');
  }
  const now = new Date();
  const expires = new Date(now.getTime() + days * 86_400_000);
  await (await database('demo')).runAsync(`
    INSERT INTO consents (institution, accounts, transactions, granted_at, expires_at)
    VALUES (?, ?, ?, ?, ?)
  `, institution, Number(scopes.accounts), Number(scopes.transactions), now.toISOString(), expires.toISOString());
}

export async function syncConsent(id: number, time = new Date()) {
  const now = time.toISOString();
  await (await database('demo')).withExclusiveTransactionAsync(async (tx) => {
    const consent = await tx.getFirstAsync<Consent>('SELECT * FROM consents WHERE id = ?', id);
    if (!consent || consentStatus(consent, now) !== 'ativo') {
      throw new Error('Simulação bloqueada: a autorização não está ativa.');
    }
    // Data is synthesized locally only after the authorization gate.
    const item = fixture[consent.institution];
    if (consent.accounts) {
      await tx.runAsync("INSERT OR IGNORE INTO accounts (name, kind, consent_id) VALUES (?, 'conta', ?)", item.account, id);
    }
    if (consent.transactions) {
      await tx.runAsync(`
        INSERT OR IGNORE INTO entries (date, description, cents, kind, externalId, account, consent_id)
        VALUES ('2026-12-16', ?, ?, 'despesa', 'open-finance-demo-1', ?, ?)
      `, item.transaction, item.cents, item.account, id);
    }
    await tx.runAsync('UPDATE consents SET refreshed_at = ? WHERE id = ?', now, id);
  });
}

export async function closeConsent(id: number, action: 'revoke' | 'expire') {
  const db = await database('demo');
  const now = new Date().toISOString();
  const sql = action === 'revoke'
    ? 'UPDATE consents SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL'
    : 'UPDATE consents SET expires_at = MIN(expires_at, ?) WHERE id = ? AND revoked_at IS NULL';
  await db.runAsync(sql, now, id);
}

export async function removeConsentData(id: number) {
  await (await database('demo')).withExclusiveTransactionAsync(async (tx) => {
    await tx.runAsync('DELETE FROM entries WHERE consent_id = ?', id);
    await tx.runAsync(`
      DELETE FROM accounts WHERE consent_id = ?
      AND NOT EXISTS (SELECT 1 FROM entries WHERE entries.account = accounts.name)
    `, id);
  });
}
