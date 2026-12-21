export const institutions = ['Banco Ipê (fictício)', 'Cooperativa Horizonte (fictícia)'] as const;
export type Institution = typeof institutions[number];

export interface Consent {
  id: number;
  institution: Institution;
  accounts: number;
  transactions: number;
  granted_at: string;
  expires_at: string;
  revoked_at: string | null;
  refreshed_at: string | null;
}

export function consentStatus(consent: Consent, now: string) {
  if (consent.revoked_at) return 'revogado';
  return consent.expires_at <= now ? 'expirado' : 'ativo';
}
