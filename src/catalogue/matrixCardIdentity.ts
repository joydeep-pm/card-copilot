import { normalizeMerchantKey } from '@/recommendation/merchantKey';

export interface CatalogueCardRef {
  issuer: string;
  card_name: string;
}

export interface MatrixCardRef {
  issuer: string;
  card_name: string;
}

export type MatrixCardResolution =
  | { status: 'mapped'; cardIndex: number; via: 'exact_name' | 'issuer_prefix_stripped' }
  | {
      status: 'unresolved';
      reason: 'no_issuer_match' | 'no_exact_name_match' | 'ambiguous_name_match';
      candidates: string[];
    };

/** Issuer identity: "HDFC" and "HDFC Bank" are the same issuer; nothing else is merged. */
export function canonicalIssuerKey(issuer: string): string {
  return normalizeMerchantKey(issuer).replace(/ bank$/, '');
}

function nameKeys(issuer: string, cardName: string): string[] {
  const full = normalizeMerchantKey(cardName);
  const issuerKey = canonicalIssuerKey(issuer);
  const stripped = full.startsWith(`${issuerKey} `) ? full.slice(issuerKey.length + 1) : full;
  return Array.from(new Set([full, stripped]));
}

/**
 * Map one matrix card identity to at most one catalogue card. Exact normalized names only
 * (optionally after removing a leading issuer token). No substring or fuzzy joins, and
 * catalogue variants such as "Infinia" and "Infinia Metal Edition" stay distinct.
 * A name that matches more than one catalogue card is reported as ambiguous, never guessed.
 */
export function resolveMatrixCard(row: MatrixCardRef, catalogue: CatalogueCardRef[]): MatrixCardResolution {
  const issuerKey = canonicalIssuerKey(row.issuer);
  const sameIssuer = catalogue
    .map((card, cardIndex) => ({ card, cardIndex }))
    .filter(({ card }) => canonicalIssuerKey(card.issuer) === issuerKey);
  if (sameIssuer.length === 0) {
    return { status: 'unresolved', reason: 'no_issuer_match', candidates: [] };
  }

  const [full, stripped] = (() => {
    const keys = nameKeys(row.issuer, row.card_name);
    return [keys[0], keys[keys.length - 1]];
  })();

  for (const [key, via] of [
    [full, 'exact_name'],
    [stripped, 'issuer_prefix_stripped'],
  ] as const) {
    const hits = sameIssuer.filter(({ card }) => nameKeys(card.issuer, card.card_name).includes(key));
    if (hits.length === 1) return { status: 'mapped', cardIndex: hits[0].cardIndex, via };
    if (hits.length > 1) {
      return { status: 'unresolved', reason: 'ambiguous_name_match', candidates: hits.map(({ card }) => card.card_name) };
    }
  }

  const loose = sameIssuer
    .filter(({ card }) => {
      const cardKey = normalizeMerchantKey(card.card_name);
      return cardKey.includes(stripped) || stripped.includes(cardKey);
    })
    .map(({ card }) => card.card_name);
  return { status: 'unresolved', reason: 'no_exact_name_match', candidates: loose };
}
