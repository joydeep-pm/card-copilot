import {
  buildCategoryAffinity,
  rankExploreCandidates,
  deriveCategoryChips,
  dedupeMerchantsById,
} from '../searchLandingRanking';
import type { Merchant } from '@/db/schema';

function makeMerchant(id: number, name: string, category: string, channels?: Record<string, unknown>): Merchant {
  return {
    id,
    name,
    primaryCategory: category,
    channelSupport: channels ? JSON.stringify(channels) : null,
    defaultChannel: channels ? Object.keys(channels)[0] : 'online',
  } as Merchant;
}

const swiggy = makeMerchant(1, 'Swiggy', 'Dining', { online: true, upi: true });
const amazon = makeMerchant(2, 'Amazon', 'Shopping', { online: true });
const shell = makeMerchant(3, 'Shell', 'Fuel', { pos: true, upi: true });
const flipkart = makeMerchant(4, 'Flipkart', 'Shopping', { online: true, app: true });
const bigBasket = makeMerchant(5, 'BigBasket', 'Groceries', { online: true });
const uber = makeMerchant(6, 'Uber', 'Travel', { app: true });
const reliance = makeMerchant(7, 'Reliance Fresh', 'Groceries', { pos: true });
const unknown = makeMerchant(8, 'Acme Corp', 'Widgets', { online: true });

describe('buildCategoryAffinity', () => {
  it('weights favorites x3, recents x2, nearby x1', () => {
    const affinity = buildCategoryAffinity([swiggy], [amazon], [shell]);
    expect(affinity.get('dining')).toBe(3);
    expect(affinity.get('shopping')).toBe(2);
    expect(affinity.get('fuel')).toBe(1);
  });

  it('accumulates across sources', () => {
    const affinity = buildCategoryAffinity([swiggy], [swiggy], [swiggy]);
    expect(affinity.get('dining')).toBe(6); // 3 + 2 + 1
  });

  it('returns empty map for no inputs', () => {
    const affinity = buildCategoryAffinity([], [], []);
    expect(affinity.size).toBe(0);
  });
});

describe('rankExploreCandidates', () => {
  it('suppresses merchants in the suppressed set', () => {
    const ranked = rankExploreCandidates(
      [swiggy, amazon, shell],
      new Set([1, 2]),
      new Map(),
      'online'
    );
    expect(ranked).toHaveLength(1);
    expect(ranked[0].merchant.id).toBe(3);
  });

  it('ranks higher when category affinity is present', () => {
    const affinity = new Map([['dining', 5]]);
    const ranked = rankExploreCandidates(
      [swiggy, amazon, shell],
      new Set(),
      affinity,
      'pos'
    );
    // Swiggy (dining) should rank first due to category affinity score = 5 * 1.5 = 7.5
    expect(ranked[0].merchant.id).toBe(swiggy.id);
  });

  it('gives channel match bonus', () => {
    const ranked = rankExploreCandidates(
      [amazon, shell], // amazon=online, shell=pos+upi
      new Set(),
      new Map(),
      'online'
    );
    // Amazon has channel match (online), Shell does not
    // Amazon: channelMatch=1.2 + evergreen(shopping)=0.6 = 1.8
    // Shell: channelMatch=0 + evergreen(fuel)=0.6 + variety=0.25 = 0.85
    expect(ranked[0].merchant.id).toBe(amazon.id);
  });

  it('gives evergreen category bonus', () => {
    const ranked = rankExploreCandidates(
      [unknown, bigBasket],
      new Set(),
      new Map(),
      'pos'
    );
    // BigBasket (groceries=evergreen) vs unknown (widgets=not)
    expect(ranked[0].merchant.id).toBe(bigBasket.id);
  });

  it('gives variety bonus for multi-channel merchants', () => {
    const singleChannel = makeMerchant(10, 'SingleCo', 'Widgets', { online: true });
    const multiChannel = makeMerchant(11, 'MultiCo', 'Widgets', { online: true, upi: true });
    const ranked = rankExploreCandidates(
      [singleChannel, multiChannel],
      new Set(),
      new Map(),
      'pos'
    );
    // MultiCo gets variety bonus 0.25
    expect(ranked[0].merchant.id).toBe(multiChannel.id);
  });

  it('breaks ties alphabetically', () => {
    const a = makeMerchant(10, 'Alpha', 'Widgets', { online: true });
    const b = makeMerchant(11, 'Beta', 'Widgets', { online: true });
    const ranked = rankExploreCandidates(
      [b, a],
      new Set(),
      new Map(),
      'pos'
    );
    expect(ranked[0].merchant.name).toBe('Alpha');
    expect(ranked[1].merchant.name).toBe('Beta');
  });
});

describe('deriveCategoryChips', () => {
  it('returns trending categories first, then fallbacks', () => {
    const chips = deriveCategoryChips([swiggy, swiggy], [amazon], [], [shell]);
    expect(chips[0]).toBe('dining'); // 2 from favorites
    expect(chips).toContain('shopping');
    expect(chips).toContain('fuel');
    // Fallbacks fill remaining slots
    expect(chips.length).toBeLessThanOrEqual(5);
  });

  it('deduplicates categories', () => {
    const chips = deriveCategoryChips([swiggy], [swiggy], [swiggy], [swiggy]);
    const diningCount = chips.filter((c) => c === 'dining').length;
    expect(diningCount).toBe(1);
  });

  it('falls back when no merchants provided', () => {
    const chips = deriveCategoryChips([], [], [], []);
    expect(chips).toEqual(['dining', 'groceries', 'shopping', 'travel']);
  });

  it('respects maxChips', () => {
    const chips = deriveCategoryChips(
      [swiggy, amazon, shell, bigBasket, uber, reliance, flipkart],
      [], [], [],
      3
    );
    expect(chips.length).toBe(3);
  });
});

describe('dedupeMerchantsById', () => {
  it('removes duplicates preserving first occurrence', () => {
    const result = dedupeMerchantsById([swiggy, amazon, swiggy, shell]);
    expect(result).toHaveLength(3);
    expect(result.map((m) => m.id)).toEqual([1, 2, 3]);
  });

  it('handles empty array', () => {
    expect(dedupeMerchantsById([])).toEqual([]);
  });
});
