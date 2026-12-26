/**
 * Pure-function ranking logic for the search landing explore surface.
 * Extracted from MerchantSearch.tsx for testability (ICO-44).
 */

import type { Merchant } from '@/db/schema';

export interface RankedMerchant {
  merchant: Merchant;
  score: number;
}

/**
 * Build a category affinity map from user behavior signals.
 * Favorites weight 3, recents 2, nearby 1.
 */
export function buildCategoryAffinity(
  favorites: Merchant[],
  recents: Merchant[],
  nearby: Merchant[]
): Map<string, number> {
  const weights = new Map<string, number>();
  for (const merchant of favorites) {
    const key = merchant.primaryCategory.toLowerCase();
    weights.set(key, (weights.get(key) ?? 0) + 3);
  }
  for (const merchant of recents) {
    const key = merchant.primaryCategory.toLowerCase();
    weights.set(key, (weights.get(key) ?? 0) + 2);
  }
  for (const merchant of nearby) {
    const key = merchant.primaryCategory.toLowerCase();
    weights.set(key, (weights.get(key) ?? 0) + 1);
  }
  return weights;
}

function parseChannelKeys(channelSupport: unknown): string[] {
  if (!channelSupport) return [];
  let parsed = channelSupport;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { return []; }
  }
  if (typeof parsed === 'object' && parsed !== null) {
    return Object.keys(parsed);
  }
  return [];
}

const EVERGREEN_CATEGORIES = new Set(['dining', 'groceries', 'shopping', 'travel', 'fuel', 'utilities']);

/**
 * Score and rank explore candidates.
 * Suppresses merchants already shown in favorites/recents/nearby.
 */
export function rankExploreCandidates(
  allMerchants: Merchant[],
  suppressedIds: Set<number>,
  categoryAffinity: Map<string, number>,
  defaultChannel: string
): RankedMerchant[] {
  return allMerchants
    .filter((merchant) => !suppressedIds.has(merchant.id))
    .map((merchant) => {
      const categoryKey = merchant.primaryCategory.toLowerCase();
      const channels = parseChannelKeys(merchant.channelSupport);
      const channelMatch = channels.includes(defaultChannel) ? 1.2 : 0;
      const categoryScore = categoryAffinity.get(categoryKey) ?? 0;
      const evergreenScore = EVERGREEN_CATEGORIES.has(categoryKey) ? 0.6 : 0;
      const varietyScore = channels.length > 1 ? 0.25 : 0;
      const score = categoryScore * 1.5 + channelMatch + evergreenScore + varietyScore;
      return { merchant, score };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.merchant.name.localeCompare(b.merchant.name);
    });
}

/**
 * Derive trending category chips from combined merchant pools.
 */
export function deriveCategoryChips(
  favorites: Merchant[],
  recents: Merchant[],
  nearby: Merchant[],
  explore: Merchant[],
  maxChips = 5
): string[] {
  const counts = new Map<string, number>();
  for (const merchant of [...favorites, ...recents, ...nearby, ...explore]) {
    const key = merchant.primaryCategory.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const trending = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([category]) => category);

  const fallback = ['dining', 'groceries', 'shopping', 'travel'];
  const merged = [...trending, ...fallback];
  const seen = new Set<string>();
  const chips: string[] = [];
  for (const item of merged) {
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    chips.push(key);
    if (chips.length >= maxChips) break;
  }
  return chips;
}

/**
 * Deduplicate merchants by ID, preserving order.
 */
export function dedupeMerchantsById<T extends { id: number }>(items: T[]): T[] {
  const seen = new Set<number>();
  const deduped: T[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    deduped.push(item);
  }
  return deduped;
}
