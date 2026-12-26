const NON_ALNUM = /[^a-z0-9]+/g;
const SPACE_COLLAPSE = /\s+/g;

export function normalizeMerchantKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(NON_ALNUM, ' ')
    .replace(SPACE_COLLAPSE, ' ')
    .trim();
}

/**
 * Reviewed alias groups: spellings of the SAME merchant seen in the reward data.
 * Add a group only after confirming the entries are one merchant. Never add
 * prefix, category or parent-brand relationships here.
 */
const REVIEWED_ALIAS_GROUPS: string[][] = [
  ['cleartrip', 'cleatrip'],
  ['big basket', 'bigbasket'],
  // merchants.json lists both as search aliases of the one merchant "Amazon India".
  ['amazon', 'amazon india'],
];

function aliasGroupFor(normalizedKey: string): string[] {
  return REVIEWED_ALIAS_GROUPS.find((group) => group.includes(normalizedKey)) ?? [normalizedKey];
}

/**
 * Exact normalized identity plus reviewed aliases only. No first-token or
 * prefix expansion, so "Vijay Sales" can never resolve to "Vi".
 */
export function merchantKeyCandidates(value: string): string[] {
  const normalized = normalizeMerchantKey(value);
  if (!normalized) return [];
  return Array.from(new Set([normalized, ...aliasGroupFor(normalized)]));
}

export function merchantKeyMatches(rowMerchantKey: string, merchantName: string): boolean {
  const rowKey = normalizeMerchantKey(rowMerchantKey);
  if (!rowKey) return false;
  return merchantKeyCandidates(merchantName).includes(rowKey);
}
