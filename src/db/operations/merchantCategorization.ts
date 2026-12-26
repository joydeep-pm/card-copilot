import Fuse from 'fuse.js';
import type { Merchant } from '@/db/schema';
import { normalizeMerchantKey } from '@/recommendation/merchantKey';

export type MerchantCategoryMethod =
  | 'manual_override'
  | 'exact_name'
  | 'exact_alias'
  | 'contains'
  | 'mcc'
  | 'external_hint'
  | 'fuzzy'
  | 'llm_hint'
  | 'keyword'
  | 'fallback';

export type MerchantCategorySource =
  | 'manual_override'
  | 'merchant_db'
  | 'mcc'
  | 'external_hint'
  | 'llm_hint'
  | 'keyword'
  | 'fallback';

export interface MerchantCategoryMatch {
  merchantId: number | null;
  merchantName: string | null;
  merchantCategory: string;
  confidence: number;
  method: MerchantCategoryMethod;
  categorySource: MerchantCategorySource;
  matchedSignals?: string[];
}

export interface CategorizeMerchantInput {
  merchantLabel: string;
  contextText?: string;
  merchantsList: Merchant[];
  merchantMcc?: string | number | null;
  mccCategoryMap?: Record<string, string> | null;
  externalCategoryHints?: string[] | null;
  llmCategoryHints?: string[] | null;
  manualCategoryOverride?: string | null;
}

type MerchantCandidate = {
  merchant: Merchant;
  normalizedName: string;
  normalizedAliases: string[];
};

const KEYWORD_CATEGORY_RULES: { category: string; keywords: string[] }[] = [
  { category: 'dining', keywords: ['swiggy', 'zomato', 'restaurant', 'cafe', 'domino', 'pizza'] },
  { category: 'groceries', keywords: ['grocery', 'instamart', 'blinkit', 'zepto', 'bigbasket', 'jiomart'] },
  { category: 'fuel', keywords: ['petrol', 'diesel', 'fuel', 'iocl', 'bpcl', 'hpcl', 'shell'] },
  { category: 'travel-airlines', keywords: ['airline', 'flight', 'indigo', 'air india', 'vistara', 'spicejet'] },
  { category: 'travel-hotels', keywords: ['hotel', 'resort', 'oyo', 'booking', 'agoda'] },
  { category: 'travel-cabs', keywords: ['uber', 'ola', 'rapido', 'cab', 'taxi'] },
  { category: 'utilities', keywords: ['electricity', 'water', 'gas', 'broadband', 'utility'] },
  { category: 'telecom', keywords: ['recharge', 'airtel', 'jio', 'vi', 'bsnl', 'dth'] },
  { category: 'entertainment', keywords: ['netflix', 'prime video', 'hotstar', 'spotify', 'bookmyshow'] },
  { category: 'electronics', keywords: ['croma', 'reliance digital', 'vijay sales', 'apple', 'samsung'] },
  { category: 'fashion', keywords: ['myntra', 'nykaa', 'zara', 'h&m', 'pantaloons', 'westside'] },
  { category: 'online-shopping', keywords: ['amazon', 'flipkart', 'shopping', 'ecom', 'e-commerce'] },
];

function parseAliases(searchAliases: unknown): string[] {
  if (Array.isArray(searchAliases)) {
    return searchAliases.filter((alias): alias is string => typeof alias === 'string' && alias.trim().length > 0);
  }
  if (typeof searchAliases === 'string') {
    try {
      const parsed = JSON.parse(searchAliases);
      if (Array.isArray(parsed)) {
        return parsed.filter((alias): alias is string => typeof alias === 'string' && alias.trim().length > 0);
      }
    } catch {
      if (searchAliases.trim().length > 0) return [searchAliases];
    }
  }
  return [];
}

function toCandidates(merchantsList: Merchant[]): MerchantCandidate[] {
  return merchantsList.map((merchant) => ({
    merchant,
    normalizedName: normalizeMerchantKey(merchant.name),
    normalizedAliases: parseAliases(merchant.searchAliases).map((alias) => normalizeMerchantKey(alias)),
  }));
}

function keywordCategory(text: string): string | null {
  for (const rule of KEYWORD_CATEGORY_RULES) {
    if (rule.keywords.some((keyword) => text.includes(keyword))) {
      return rule.category;
    }
  }
  return null;
}

function normalizeCategory(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeCategoryHints(values: string[] | null | undefined): string[] {
  if (!Array.isArray(values)) return [];
  const unique = new Set<string>();
  values.forEach((value) => {
    const normalized = normalizeCategory(value);
    if (normalized) unique.add(normalized);
  });
  return [...unique];
}

function normalizeMcc(raw: string | number | null | undefined): string | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const value = String(Math.trunc(raw));
    return value.length > 0 ? value : null;
  }
  if (typeof raw === 'string') {
    const digits = raw.trim().replace(/[^\d]/g, '');
    return digits.length > 0 ? digits : null;
  }
  return null;
}

function scoreToConfidence(score: number | undefined) {
  const raw = 1 - (score ?? 1);
  return Math.max(0.01, Math.min(0.99, Math.round(raw * 100) / 100));
}

export function categorizeMerchantHybrid(input: CategorizeMerchantInput): MerchantCategoryMatch {
  const candidates = toCandidates(input.merchantsList);
  const normalizedLabel = normalizeMerchantKey(input.merchantLabel || '');
  const contextText = `${input.merchantLabel || ''} ${input.contextText || ''}`.toLowerCase();
  const normalizedContext = normalizeMerchantKey(contextText);
  const mcc = normalizeMcc(input.merchantMcc);
  const externalHints = normalizeCategoryHints(input.externalCategoryHints);
  const llmHints = normalizeCategoryHints(input.llmCategoryHints);
  const manualOverride = normalizeCategory(input.manualCategoryOverride);

  if (manualOverride) {
    return {
      merchantId: null,
      merchantName: null,
      merchantCategory: manualOverride,
      confidence: 0.99,
      method: 'manual_override',
      categorySource: 'manual_override',
      matchedSignals: ['manualCategoryOverride'],
    };
  }

  if (normalizedLabel) {
    const exactName = candidates.find((candidate) => candidate.normalizedName === normalizedLabel);
    if (exactName) {
      return {
        merchantId: exactName.merchant.id,
        merchantName: exactName.merchant.name,
        merchantCategory: exactName.merchant.primaryCategory,
        confidence: 0.99,
        method: 'exact_name',
        categorySource: 'merchant_db',
        matchedSignals: ['merchantLabel'],
      };
    }

    const exactAlias = candidates.find((candidate) => candidate.normalizedAliases.includes(normalizedLabel));
    if (exactAlias) {
      return {
        merchantId: exactAlias.merchant.id,
        merchantName: exactAlias.merchant.name,
        merchantCategory: exactAlias.merchant.primaryCategory,
        confidence: 0.95,
        method: 'exact_alias',
        categorySource: 'merchant_db',
        matchedSignals: ['merchantAlias'],
      };
    }

    const contains = candidates.find((candidate) => {
      if (candidate.normalizedName.length < 4) return false;
      return (
        normalizedLabel.includes(candidate.normalizedName) || candidate.normalizedName.includes(normalizedLabel)
      );
    });

    if (contains) {
      return {
        merchantId: contains.merchant.id,
        merchantName: contains.merchant.name,
        merchantCategory: contains.merchant.primaryCategory,
        confidence: 0.88,
        method: 'contains',
        categorySource: 'merchant_db',
        matchedSignals: ['merchantLabel', 'contains'],
      };
    }
  }

  if (mcc && input.mccCategoryMap) {
    const mccCategory = normalizeCategory(input.mccCategoryMap[mcc]);
    if (mccCategory) {
      return {
        merchantId: null,
        merchantName: null,
        merchantCategory: mccCategory,
        confidence: 0.9,
        method: 'mcc',
        categorySource: 'mcc',
        matchedSignals: [`mcc:${mcc}`],
      };
    }
  }

  if (externalHints.length > 0) {
    return {
      merchantId: null,
      merchantName: null,
      merchantCategory: externalHints[0],
      confidence: 0.84,
      method: 'external_hint',
      categorySource: 'external_hint',
      matchedSignals: externalHints.map((hint) => `external:${hint}`),
    };
  }

  if (candidates.length > 0) {
    const fuse = new Fuse(candidates, {
      keys: [
        { name: 'normalizedName', weight: 2 },
        { name: 'normalizedAliases', weight: 1.3 },
      ],
      includeScore: true,
      shouldSort: true,
      threshold: 0.35,
      distance: 80,
      minMatchCharLength: 2,
    });

    const searchTerm = normalizedLabel || normalizedContext;
    if (searchTerm.length >= 2) {
      const [best] = fuse.search(searchTerm);
      if (best && (best.score ?? 1) <= 0.35) {
        return {
          merchantId: best.item.merchant.id,
          merchantName: best.item.merchant.name,
          merchantCategory: best.item.merchant.primaryCategory,
          confidence: scoreToConfidence(best.score),
          method: 'fuzzy',
          categorySource: 'merchant_db',
          matchedSignals: ['merchantLabel', 'fuzzy'],
        };
      }
    }
  }

  if (llmHints.length > 0) {
    return {
      merchantId: null,
      merchantName: null,
      merchantCategory: llmHints[0],
      confidence: 0.68,
      method: 'llm_hint',
      categorySource: 'llm_hint',
      matchedSignals: llmHints.map((hint) => `llm:${hint}`),
    };
  }

  const keyword = keywordCategory(contextText);
  if (keyword) {
    return {
      merchantId: null,
      merchantName: null,
      merchantCategory: keyword,
      confidence: 0.55,
      method: 'keyword',
      categorySource: 'keyword',
      matchedSignals: ['keyword'],
    };
  }

  return {
    merchantId: null,
    merchantName: null,
    merchantCategory: 'online-shopping',
    confidence: 0.25,
    method: 'fallback',
    categorySource: 'fallback',
    matchedSignals: [],
  };
}
