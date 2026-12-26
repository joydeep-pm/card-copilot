import { normalizeMerchantKey } from '@/recommendation/merchantKey';
import { canonicalIssuerKey } from './matrixCardIdentity';

/**
 * Reward terms for the pilot cards, taken only from issuer documents.
 * Rewards are in the card's own unit. Rupee values appear only where the issuer states one.
 * Merchants carry no MCC, so ranking applies these through the inferred types in merchantSpend.ts.
 */

export type SpendGroup =
  | 'fuel' | 'utilities' | 'telecom' | 'tax' | 'rent' | 'property' | 'insurance' | 'jewellery'
  | 'government' | 'education' | 'wallet' | 'grocery' | 'financial' | 'cash' | 'department' | 'transport' | 'streaming'
  | 'retail';

export type SpendRoute =
  | 'issuer_travel_portal' | 'airline_direct' | 'hotel_direct' | 'travel_agent' | 'foreign_currency' | 'other';

export type CapPeriod = 'calendar_month' | 'statement_cycle' | 'month_basis_unstated';

interface RewardCap {
  unit: 'points' | 'spend';
  amount: number;
  period: CapPeriod;
}

export interface PilotTerms {
  id: string;
  issuer: string;
  cardName: string;
  /** Catalogue entries that are this same product under another spelling. */
  catalogueNames: string[];
  unit: 'points' | 'miles';
  base: { points: number; per: number };
  /** Spend below one block: carried to the next transaction, or not stated by the issuer. */
  remainder: 'carried_forward' | 'not_stated';
  accelerated: { routes: SpendRoute[]; points: number; per: number; cap: RewardCap } | null;
  excluded: SpendGroup[];
  /** Groups the issuer text does not settle. No estimate is given for them. */
  unsettled: SpendGroup[];
  /** Spend the issuer leaves out of its spend milestones. null: the documents in hand do not say. */
  milestoneExcluded: SpendGroup[] | null;
  /**
   * Annual milestones run from the card's issue date, not from 1 January. Atlas: the milestone section
   * gives no period, but Axis counts the same spend levels for tiers "in an anniversary year".
   */
  milestonesFollowCardYear?: true;
  mccGroups: Record<string, SpendGroup>;
  /** Groups this issuer codes together with another group. */
  sameAs: Partial<Record<SpendGroup, SpendGroup>>;
  /** `shared` caps pool the spend of every listed group. Otherwise each group has its own cap. */
  groupCaps: { groups: SpendGroup[]; shared: boolean; cap: RewardCap }[];
  statedPointValueInr: { value: number; basis: string } | null;
  annualFeeInr: number;
  sources: { url: string; retrieved: string; issuerDate: string | null }[];
  openPoints: string[];
}

const RETRIEVED = '2026-12-25';

function mccs(groups: Partial<Record<SpendGroup, string[]>>): Record<string, SpendGroup> {
  return Object.fromEntries(
    Object.entries(groups).flatMap(([group, codes]) => codes.map((code) => [code, group as SpendGroup]))
  );
}

const HSBC_MCCS = mccs({
  fuel: ['5541', '5983', '5172', '5542', '5552'],
  utilities: ['4900'],
  tax: ['9311'],
  rent: ['6513'],
  jewellery: ['5944', '5094'],
  insurance: ['6300', '5960'],
  financial: ['6051', '4829', '6011', '6012', '6010'],
  wallet: ['6540'],
  government: ['9223', '9399', '9222', '9402', '9211', '9405'],
  education: ['8299', '8220', '8211', '8241', '8244', '8249'],
});
const HSBC_RESTRICTED: SpendGroup[] = [
  'utilities', 'tax', 'rent', 'jewellery', 'insurance', 'financial', 'wallet', 'government', 'education',
];
const HSBC_REWARDS_TERMS = {
  url: 'https://www.hsbc.bank.in/content/dam/hsbc/in/documents/hsbc-rewards-tcs.pdf',
  retrieved: RETRIEVED,
  issuerDate: null,
};

export const PILOT_TERMS: PilotTerms[] = [
  {
    id: 'hsbc-premier',
    issuer: 'HSBC',
    cardName: 'HSBC Premier',
    catalogueNames: ['Premier', 'HSBC Premier'],
    unit: 'points',
    base: { points: 3, per: 100 },
    remainder: 'carried_forward',
    accelerated: null,
    excluded: ['fuel'],
    unsettled: [],
    milestoneExcluded: null,
    mccGroups: HSBC_MCCS,
    sameAs: {},
    groupCaps: [{
      groups: HSBC_RESTRICTED,
      shared: true,
      cap: { unit: 'spend', amount: 100000, period: 'month_basis_unstated' },
    }],
    statedPointValueInr: { value: 1, basis: 'Travel with Points bookings and select Apple products' },
    annualFeeInr: 20000,
    sources: [HSBC_REWARDS_TERMS, {
      url: 'https://www.hsbc.bank.in/credit-cards/products/premier/', retrieved: RETRIEVED, issuerDate: null,
    }],
    openPoints: [
      'The written rule (3 points per ₹100) gives 9 points for ₹300, but the issuer\'s own example table shows 6. The rule is used.',
      'Travel with Points portal multipliers and their 18,000 point monthly cap are not modelled.',
      'Fee is waived for qualified Premier customers.',
    ],
  },
  {
    id: 'hsbc-travelone',
    issuer: 'HSBC',
    cardName: 'HSBC TravelOne',
    catalogueNames: ['TravelOne', 'HSBC TravelOne'],
    unit: 'points',
    base: { points: 1, per: 50 },
    remainder: 'carried_forward',
    accelerated: {
      routes: ['airline_direct', 'travel_agent', 'foreign_currency'],
      points: 2,
      per: 50,
      cap: { unit: 'points', amount: 50000, period: 'calendar_month' },
    },
    excluded: ['fuel', ...HSBC_RESTRICTED],
    unsettled: [],
    milestoneExcluded: null,
    mccGroups: HSBC_MCCS,
    sameAs: {},
    groupCaps: [],
    statedPointValueInr: null,
    annualFeeInr: 4999,
    sources: [HSBC_REWARDS_TERMS, {
      url: 'https://www.hsbc.bank.in/credit-cards/products/travelone/', retrieved: RETRIEVED, issuerDate: null,
    }],
    openPoints: [
      'Travel with Points portal multipliers and their separate 18,000 point cap are not modelled.',
      'Foreign currency spend must exclude dynamic currency conversion.',
    ],
  },
  {
    id: 'axis-atlas',
    issuer: 'Axis Bank',
    cardName: 'Atlas',
    catalogueNames: ['Atlas', 'Atlas Credit Card'],
    unit: 'miles',
    base: { points: 2, per: 100 },
    remainder: 'not_stated',
    accelerated: {
      routes: ['issuer_travel_portal', 'airline_direct', 'hotel_direct'],
      points: 5,
      per: 100,
      cap: { unit: 'spend', amount: 200000, period: 'month_basis_unstated' },
    },
    excluded: ['jewellery', 'rent', 'wallet', 'government', 'insurance', 'fuel', 'utilities', 'telecom'],
    unsettled: ['tax', 'streaming'],
    milestoneExcluded: ['jewellery', 'rent', 'wallet', 'government', 'insurance', 'fuel', 'utilities', 'telecom'],
    milestonesFollowCardYear: true,
    mccGroups: {},
    sameAs: {},
    groupCaps: [],
    statedPointValueInr: { value: 1, basis: 'Issuer states 1 EDGE Mile = INR 1' },
    annualFeeInr: 5000,
    sources: [
      {
        url: 'https://www.axis.bank.in/docs/default-source/default-document-library/credit-cards/terms-and-conditions-of-features-of-axis-bank-atlas-credit-card.pdf',
        retrieved: RETRIEVED,
        issuerDate: null,
      },
      { url: 'https://www.axis.bank.in/cards/credit-card/axis-bank-atlas-credit-card', retrieved: RETRIEVED, issuerDate: null },
      {
        url: 'https://www.axis.bank.in/docs/default-source/default-document-library/terms-and-conditions-for-revision-of-axis-atlas-credit-card.pdf',
        retrieved: RETRIEVED,
        issuerDate: null,
      },
    ],
    openPoints: [
      'Partner transfer ratios drop on 2027-01-01 (2:1 for Group A, 1:1 for Group B).',
      'Annual fee rises to INR 10,000 for renewals from 2027-07-01.',
      'Exclusions are listed by category name, with no MCC codes. Whether tax counts as government, or streaming as utilities, is not stated.',
    ],
  },
  {
    id: 'icici-emeralde-private-metal',
    issuer: 'ICICI Bank',
    cardName: 'ICICI Emeralde Private Metal',
    catalogueNames: ['Emeralde Private Metal', 'ICICI Emeralde Private Metal'],
    unit: 'points',
    base: { points: 6, per: 200 },
    remainder: 'not_stated',
    accelerated: null,
    excluded: ['rent', 'fuel', 'government', 'tax', 'wallet', 'property', 'cash'],
    unsettled: ['transport'],
    milestoneExcluded: null,
    mccGroups: mccs({
      government: ['9405', '9222', '9399', '9402', '9211', '6760'],
      fuel: ['5541', '5542', '1361', '3851', '5983', '9752', '5555', '5172'],
      property: ['1520', '1750', '1740', '1711', '1761', '1771', '1731'],
      rent: ['6513', '7014', '7407', '5271'],
      tax: ['9311', '9313', '7276'],
      wallet: ['6540'],
      utilities: [
        '4899', '4900', '4901', '3887', '4897', '5416', '5417', '4812', '4813', '4814', '4815', '4821', '4896', '4902', '3886',
      ],
      insurance: ['5960', '6300', '6381', '6399'],
      grocery: ['3333', '5411', '5412', '5441', '9751', '5311', '5331', '5499'],
      education: ['8211', '8220', '8241', '8244', '8249', '8299', '8493', '8494', '7911'],
      cash: ['6011', '6050', '6051', '6529', '6530', '6538', '6666', '7777', '9999', '6010', '3882', '6541', '6542'],
    }),
    sameAs: { telecom: 'utilities', streaming: 'utilities', department: 'grocery' },
    groupCaps: [
      { groups: ['grocery', 'education', 'utilities'], shared: false, cap: { unit: 'points', amount: 1000, period: 'statement_cycle' } },
      { groups: ['insurance'], shared: false, cap: { unit: 'points', amount: 5000, period: 'statement_cycle' } },
    ],
    statedPointValueInr: null,
    annualFeeInr: 12499,
    sources: [
      {
        url: 'https://www.icici.bank.in/content/dam/icicibank/india/managed-assets/revamp-page-images/docs/pdf/mitc_cc.pdf',
        retrieved: RETRIEVED,
        issuerDate: '2026-12-22',
      },
      {
        url: 'https://www.icici.bank.in/personal-banking/cards/credit-card/emeralde-private-metal-credit-card',
        retrieved: RETRIEVED,
        issuerDate: null,
      },
    ],
    openPoints: [
      'Base rate is read from the page layout: "every ₹200 spend" next to "6 On Retail Spend". Its footnote was not seen.',
      'iShop accelerated points are not modelled.',
      'A transport cap is listed for "Emeralde Private". Whether it covers Private Metal is not stated.',
      'Purchases converted to EMI earn nothing. The estimate assumes no EMI.',
      'The MCC list is described by the issuer as indicative, not exhaustive.',
    ],
  },
];

/** Pilot cards with no issuer document in hand. Their rates must not be presented as verified. */
export const PILOT_UNRESOLVED = [
  { issuer: 'HDFC Bank', cardName: 'Infinia Metal Edition', reason: 'Issuer pages refused automated access (HTTP 403) on 2026-12-25.' },
];

export function findPilotTerms(issuer: string | null, cardName: string | null): PilotTerms | null {
  if (!issuer || !cardName) return null;
  const issuerKey = canonicalIssuerKey(issuer);
  const nameKey = normalizeMerchantKey(cardName);
  return PILOT_TERMS.find((terms) =>
    canonicalIssuerKey(terms.issuer) === issuerKey &&
    terms.catalogueNames.some((name) => normalizeMerchantKey(name) === nameKey)
  ) ?? null;
}

export interface PilotSpend {
  amount: number;
  mcc?: string | null;
  group?: SpendGroup | null;
  route?: SpendRoute;
  /** Remainder carried in from the previous transaction. */
  carriedIn?: number;
  /** Already used in the current cap period, in the cap's own unit. Includes any carried-in spend. */
  acceleratedUsed?: number;
  groupUsed?: number;
}

export type PilotEstimate =
  | {
      status: 'earned';
      points: number;
      carriedOut: number;
      /** Spend took the accelerated route. */
      accelerated: boolean;
      /** The cap this spend counts towards, and whether it reduced the reward. */
      cap: RewardCap | null;
      limited: boolean;
      /** Points that count towards a points cap. */
      cappedPoints: number;
    }
  | { status: 'excluded'; points: 0; group: SpendGroup; carriedOut: number }
  | { status: 'unknown'; reason: 'spend_group_unknown' | 'terms_unsettled' };

export function estimatePilotReward(terms: PilotTerms, spend: PilotSpend): PilotEstimate {
  const mccGroup = spend.mcc ? terms.mccGroups[spend.mcc] : undefined;
  const group = mccGroup ?? spend.group;
  // Without a group an exclusion cannot be ruled out, so no reward is claimed.
  if (!group) return { status: 'unknown', reason: 'spend_group_unknown' };
  if (terms.unsettled.includes(group)) return { status: 'unknown', reason: 'terms_unsettled' };

  const { base, accelerated } = terms;
  const carriedIn = terms.remainder === 'carried_forward' ? spend.carriedIn ?? 0 : 0;
  if (terms.excluded.includes(group)) return { status: 'excluded', points: 0, group, carriedOut: carriedIn };

  const total = Math.max(0, spend.amount) + carriedIn;
  const blocks = (amount: number, per: number) => Math.floor(amount / per);
  const carryFrom = (amount: number) => (terms.remainder === 'carried_forward' ? amount % base.per : 0);

  if (accelerated && spend.route && accelerated.routes.includes(spend.route)) {
    const headroom = Math.max(0, accelerated.cap.amount - (spend.acceleratedUsed ?? 0));
    const allBlocks = blocks(total, accelerated.per);
    const bonusPerBlock = accelerated.points - (base.points * accelerated.per) / base.per;
    // The bonus sits on top of the base rate, so crossing a cap never earns less than base.
    // A block that straddles a spend cap earns base only.
    const bonus = accelerated.cap.unit === 'spend'
      ? Math.min(allBlocks, blocks(headroom, accelerated.per)) * bonusPerBlock
      : Math.min(allBlocks * bonusPerBlock, headroom);
    return {
      status: 'earned',
      points: blocks(total, base.per) * base.points + bonus,
      carriedOut: carryFrom(total),
      accelerated: true,
      cap: accelerated.cap,
      limited: bonus < allBlocks * bonusPerBlock,
      cappedPoints: bonus,
    };
  }

  const groupCap = terms.groupCaps.find((entry) => entry.groups.includes(group))?.cap;
  const headroom = groupCap ? Math.max(0, groupCap.amount - (spend.groupUsed ?? 0)) : Infinity;
  // Carried-in spend already counted towards a spend cap when it was made.
  const eligible = groupCap?.unit === 'spend' ? Math.min(total, headroom + carriedIn) : total;
  const earned = blocks(eligible, base.per) * base.points;
  const points = groupCap?.unit === 'points' ? Math.min(earned, headroom) : earned;
  return {
    status: 'earned',
    points,
    carriedOut: carryFrom(eligible),
    accelerated: false,
    cap: groupCap ?? null,
    limited: points < blocks(total, base.per) * base.points,
    cappedPoints: points,
  };
}
