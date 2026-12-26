import merchantsData from '../../assets/data/merchants.json';
import { merchantKeyCandidates, normalizeMerchantKey } from '@/recommendation/merchantKey';
import type { SpendGroup, SpendRoute } from './pilotTerms';

/**
 * What kind of spend a merchant is, for applying issuer terms.
 * Inferred from the business, not from a merchant category code. The bank's own coding decides,
 * so every estimate built on this must say the type is assumed.
 * null means the merchant is not a shipped one, or its likely coding is unclear, so no estimate
 * should be given. The category passed around with a transaction is never used: parsed payments
 * fall back to a guessed category, which would hide an exclusion.
 */
export interface MerchantSpend {
  group: SpendGroup;
  route: SpendRoute;
}

const GROUP_BY_CATEGORY: Record<string, SpendGroup> = {
  'department-stores': 'department',
  dining: 'retail',
  education: 'education',
  electronics: 'retail',
  entertainment: 'retail',
  fashion: 'retail',
  fuel: 'fuel',
  groceries: 'grocery',
  health: 'retail',
  insurance: 'insurance',
  jewellery: 'jewellery',
  'online-shopping': 'retail',
  rent: 'rent',
  telecom: 'telecom',
  'travel-cabs': 'retail',
  utilities: 'utilities',
};

const tag = (names: string[], group: SpendGroup, route: SpendRoute = 'other') =>
  names.map((name) => [normalizeMerchantKey(name), { group, route }] as const);

const BY_MERCHANT = new Map<string, MerchantSpend>([
  ...tag(['IndiGo', 'Air India', 'Vistara', 'SpiceJet', 'Akasa Air'], 'retail', 'airline_direct'),
  ...tag(
    ['MakeMyTrip', 'Cleartrip', 'Goibibo', 'Ixigo', 'Yatra', 'EaseMyTrip', 'Booking.com', 'Agoda'],
    'retail',
    'travel_agent'
  ),
  // Hotel platforms that may be coded as hotels or agents. Base rate only.
  ...tag(['OYO', 'Treebo'], 'retail'),
  ...tag(['IRCTC', 'RedBus', 'AbhiBus'], 'transport'),
  // Clothing chains usually coded as department stores.
  ...tag(['Westside', 'Pantaloons', 'Lifestyle'], 'department'),
  ...tag(['IKEA India', 'Crossword'], 'retail'),
  ...tag(['ACT Fibernet', 'Hathway', 'Tata Play'], 'telecom'),
  // Often coded as pay TV, which some banks treat as a utility.
  ...tag(
    ['Netflix', 'Amazon Prime Video', 'Disney+ Hotstar', 'Zee5', 'SonyLiv', 'YouTube Premium', 'JioCinema', 'Airtel Xstream'],
    'streaming'
  ),
  ...tag(['Urban Company', 'Rentomojo', 'Furlenco', 'Ather Energy', 'Ola Electric'], 'retail'),
]);

/** Payment apps cover loads, bills and shop payments. App and game stores may be coded as gaming. */
export const UNCLEAR_MERCHANTS = [
  'Paytm', 'PhonePe', 'Google Pay', 'CRED', 'Google Play', 'Apple App Store', 'Epic Games', 'Steam',
];
const UNCLEAR = new Set(UNCLEAR_MERCHANTS.map(normalizeMerchantKey));

export const TAGGED_MERCHANT_KEYS = [...BY_MERCHANT.keys(), ...UNCLEAR];

const CATEGORY_BY_MERCHANT = new Map(
  merchantsData.merchants.map((merchant) => [normalizeMerchantKey(merchant.name), merchant.primary_category])
);

export function resolveMerchantSpend(merchantName: string): MerchantSpend | null {
  const key = merchantKeyCandidates(merchantName).find((candidate) => CATEGORY_BY_MERCHANT.has(candidate));
  if (!key || UNCLEAR.has(key)) return null;
  const named = BY_MERCHANT.get(key);
  if (named) return named;
  const group = GROUP_BY_CATEGORY[CATEGORY_BY_MERCHANT.get(key)!];
  return group ? { group, route: 'other' } : null;
}
