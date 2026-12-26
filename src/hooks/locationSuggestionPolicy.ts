import type { Merchant } from '@/db/schema';

export interface MetroProfile {
  label: string;
  latitude: number;
  longitude: number;
  radiusKm: number;
  priorityCategories: string[];
}

export interface RankedLocationSuggestion {
  merchantId: number;
  merchantName: string;
  score: number;
  reasons: string[];
}

export interface LocationSuggestionRankingResult {
  suggestions: Merchant[];
  ranked: RankedLocationSuggestion[];
  usedFallback: boolean;
}

export const DEFAULT_LOCATION_SUGGESTION_LIMIT = 4;

export const METRO_PROFILES: MetroProfile[] = [
  {
    label: 'Bengaluru',
    latitude: 12.9716,
    longitude: 77.5946,
    radiusKm: 55,
    priorityCategories: ['travel-cabs', 'dining', 'groceries'],
  },
  {
    label: 'Mumbai',
    latitude: 19.076,
    longitude: 72.8777,
    radiusKm: 55,
    priorityCategories: ['travel', 'travel-cabs', 'dining'],
  },
  {
    label: 'Delhi NCR',
    latitude: 28.6139,
    longitude: 77.209,
    radiusKm: 65,
    priorityCategories: ['travel', 'dining', 'online-shopping'],
  },
  {
    label: 'Hyderabad',
    latitude: 17.385,
    longitude: 78.4867,
    radiusKm: 55,
    priorityCategories: ['dining', 'groceries', 'travel-cabs'],
  },
  {
    label: 'Chennai',
    latitude: 13.0827,
    longitude: 80.2707,
    radiusKm: 55,
    priorityCategories: ['travel', 'dining', 'groceries'],
  },
  {
    label: 'Pune',
    latitude: 18.5204,
    longitude: 73.8567,
    radiusKm: 50,
    priorityCategories: ['dining', 'travel-cabs', 'groceries'],
  },
];

function toRadians(value: number): number {
  return (value * Math.PI) / 180;
}

export function distanceKm(
  latitudeA: number,
  longitudeA: number,
  latitudeB: number,
  longitudeB: number
): number {
  const earthRadiusKm = 6371;
  const dLat = toRadians(latitudeB - latitudeA);
  const dLon = toRadians(longitudeB - longitudeA);
  const lat1 = toRadians(latitudeA);
  const lat2 = toRadians(latitudeB);

  const haversine =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);

  const angle = 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
  return earthRadiusKm * angle;
}

function parseStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === 'string' && item.length > 0);
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
      }
    } catch {
      return [];
    }
  }
  return [];
}

function parseObject(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

export function inferMetroProfile(latitude: number, longitude: number): MetroProfile | null {
  for (const profile of METRO_PROFILES) {
    const distance = distanceKm(latitude, longitude, profile.latitude, profile.longitude);
    if (distance <= profile.radiusKm) return profile;
  }
  return null;
}

function scoreMerchantForLocation(
  merchant: Merchant,
  profile: MetroProfile | null
): RankedLocationSuggestion {
  const reasons: string[] = [];
  const primaryCategory = merchant.primaryCategory?.toLowerCase?.() ?? '';
  const secondaryCategories = parseStringArray(merchant.secondaryCategories).map((item) => item.toLowerCase());
  const channelSupport = parseObject(merchant.channelSupport);
  const supportedChannelCount = Object.keys(channelSupport).length;

  let score = 10;
  const priorityIndex = profile?.priorityCategories.findIndex(
    (category) => category === primaryCategory || secondaryCategories.includes(category)
  ) ?? -1;

  if (priorityIndex >= 0) {
    score += 100 - priorityIndex * 15;
    reasons.push(`priority_category_${priorityIndex + 1}`);
  } else if (primaryCategory) {
    score += 20;
    reasons.push('fallback_category');
  }

  if (merchant.defaultChannel) {
    score += 8;
    reasons.push('has_default_channel');
  }
  if (supportedChannelCount >= 2) {
    score += 6;
    reasons.push('multi_channel');
  } else if (supportedChannelCount === 1) {
    score += 2;
    reasons.push('single_channel');
  }

  if (merchant.searchAliases) {
    const aliasCount = parseStringArray(merchant.searchAliases).length;
    if (aliasCount > 0) {
      score += Math.min(aliasCount, 3);
      reasons.push('has_aliases');
    }
  }

  const name = merchant.name?.trim() ?? '';
  if (name.length > 0 && name.length <= 14) {
    score += 2;
    reasons.push('compact_name');
  }

  return {
    merchantId: merchant.id,
    merchantName: merchant.name,
    score,
    reasons,
  };
}

export function rankLocationSuggestions(
  merchants: Merchant[],
  profile: MetroProfile | null,
  limit: number = DEFAULT_LOCATION_SUGGESTION_LIMIT
): LocationSuggestionRankingResult {
  if (limit <= 0 || merchants.length === 0) {
    return { suggestions: [], ranked: [], usedFallback: false };
  }

  const ranked = merchants
    .map((merchant) => ({
      merchant,
      rank: scoreMerchantForLocation(merchant, profile),
    }))
    .sort((a, b) => {
      if (b.rank.score !== a.rank.score) return b.rank.score - a.rank.score;
      return a.rank.merchantName.localeCompare(b.rank.merchantName);
    });

  const selected = ranked.slice(0, limit);
  const usedFallback = selected.some((item) => !item.rank.reasons.some((reason) => reason.startsWith('priority_category_')));

  return {
    suggestions: selected.map((item) => item.merchant),
    ranked: selected.map((item) => item.rank),
    usedFallback,
  };
}

