export interface MerchantCategorizationHintInput {
  merchantLabel?: string | null;
  contextText?: string | null;
  sender?: string | null;
  eventKind?: string | null;
}

export interface MerchantCategorizationHints {
  externalCategoryHints: string[];
  llmCategoryHints: string[];
}

const KEYWORD_HINT_RULES: { category: string; keywords: string[] }[] = [
  { category: 'dining', keywords: ['swiggy', 'zomato', 'restaurant', 'food', 'cafe'] },
  { category: 'groceries', keywords: ['grocery', 'instamart', 'blinkit', 'zepto', 'bigbasket'] },
  { category: 'fuel', keywords: ['fuel', 'petrol', 'diesel', 'iocl', 'bpcl', 'hpcl'] },
  { category: 'travel-airlines', keywords: ['flight', 'airline', 'indigo', 'air india'] },
  { category: 'travel-hotels', keywords: ['hotel', 'resort', 'booking', 'agoda'] },
  { category: 'travel-cabs', keywords: ['uber', 'ola', 'rapido', 'taxi', 'cab'] },
  { category: 'utilities', keywords: ['electricity', 'water bill', 'gas bill', 'utility'] },
  { category: 'telecom', keywords: ['recharge', 'airtel', 'jio', 'vi', 'dth'] },
  { category: 'online-shopping', keywords: ['amazon', 'flipkart', 'myntra', 'nykaa', 'shopping'] },
];

function normalizeText(input: MerchantCategorizationHintInput): string {
  return [input.merchantLabel, input.contextText, input.sender]
    .map((part) => (part ?? '').trim().toLowerCase())
    .filter(Boolean)
    .join(' ');
}

export function deriveMerchantCategorizationHints(input: MerchantCategorizationHintInput): MerchantCategorizationHints {
  const text = normalizeText(input);
  const matched = new Set<string>();

  for (const rule of KEYWORD_HINT_RULES) {
    if (rule.keywords.some((keyword) => text.includes(keyword))) {
      matched.add(rule.category);
    }
  }

  const eventKind = (input.eventKind ?? '').trim().toLowerCase();
  if (eventKind === 'promo' && matched.size === 0) {
    matched.add('online-shopping');
  }

  const hints = [...matched];
  return {
    externalCategoryHints: hints,
    llmCategoryHints: hints.slice(0, 2),
  };
}
