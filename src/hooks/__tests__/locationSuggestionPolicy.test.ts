import { inferMetroProfile, rankLocationSuggestions, type MetroProfile } from '@/hooks/locationSuggestionPolicy';
import type { Merchant } from '@/db/schema';

function merchant(partial: Partial<Merchant> & Pick<Merchant, 'id' | 'name' | 'primaryCategory'>): Merchant {
  return {
    id: partial.id,
    name: partial.name,
    metadata: partial.metadata ?? null,
    primaryCategory: partial.primaryCategory,
    secondaryCategories: partial.secondaryCategories ?? [],
    channelSupport: partial.channelSupport ?? { online: true },
    defaultChannel: partial.defaultChannel ?? 'online',
    searchAliases: partial.searchAliases ?? [],
  } as Merchant;
}

describe('locationSuggestionPolicy', () => {
  it('infers metro profile for Bengaluru coordinates', () => {
    const profile = inferMetroProfile(12.97, 77.59);
    expect(profile?.label).toBe('Bengaluru');
  });

  it('ranks priority-category merchants ahead of generic fallback merchants', () => {
    const profile: MetroProfile = {
      label: 'Test City',
      latitude: 0,
      longitude: 0,
      radiusKm: 10,
      priorityCategories: ['dining', 'groceries'],
    };

    const merchants = [
      merchant({ id: 1, name: 'TravelCo', primaryCategory: 'travel', channelSupport: { online: true } }),
      merchant({ id: 2, name: 'FoodBox', primaryCategory: 'dining', channelSupport: { online: true, upi: true } }),
      merchant({ id: 3, name: 'FreshKart', primaryCategory: 'groceries', channelSupport: { online: true } }),
    ];

    const result = rankLocationSuggestions(merchants, profile, 3);
    expect(result.suggestions.map((item) => item.id)).toEqual([2, 3, 1]);
    expect(result.ranked[0].reasons).toContain('priority_category_1');
    expect(result.usedFallback).toBe(true);
  });

  it('returns empty result for non-positive limit', () => {
    const result = rankLocationSuggestions([], null, 0);
    expect(result.suggestions).toEqual([]);
    expect(result.ranked).toEqual([]);
  });
});
