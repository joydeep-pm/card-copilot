export type MerchantIntentChannel = 'online' | 'offline' | 'pos' | 'upi' | 'app';

export interface MerchantSearchIntent {
  rawQuery: string;
  merchantQuery: string;
  amount: number | null;
  channel: MerchantIntentChannel | null;
}

export interface MerchantSearchCandidate {
  id: number;
  name: string;
  searchAliases?: unknown;
}

export interface SharedMerchantHint {
  merchantId: number;
  merchantName: string;
  matchedAlias: string;
}

const CHANNEL_KEYWORDS: { channel: MerchantIntentChannel; keywords: string[] }[] = [
  { channel: 'online', keywords: ['online', 'ecom', 'e-commerce', 'web'] },
  { channel: 'offline', keywords: ['offline', 'store', 'instore', 'in-store'] },
  { channel: 'pos', keywords: ['pos', 'swipe', 'terminal'] },
  { channel: 'upi', keywords: ['upi', 'vpa', 'qr', 'scan'] },
  { channel: 'app', keywords: ['app', 'inapp', 'in-app', 'wallet'] },
];

const CHANNEL_PHRASES: { channel: MerchantIntentChannel; phrases: string[][] }[] = [
  { channel: 'app', phrases: [['in', 'app'], ['on', 'app']] },
  { channel: 'offline', phrases: [['in', 'store'], ['in', 'shop'], ['at', 'store'], ['at', 'shop']] },
  { channel: 'online', phrases: [['website'], ['web', 'site']] },
];

const QUERY_INTRO_PATTERNS = [
  /^(?:best|which|what)\s+card\s+(?:to\s+)?(?:use\s+)?(?:for|at|on)\s+/i,
  /^(?:use|using)\s+(?:which\s+)?card\s+(?:for|at|on)\s+/i,
  /^(?:suggest|recommend)\s+(?:a\s+)?card\s+(?:for|at|on)\s+/i,
  /^(?:spend|pay)\s+(?:at|on)\s+/i,
];

const QUERY_NOISE_WORDS = new Set([
  'for',
  'at',
  'on',
  'in',
  'via',
  'using',
  'use',
  'card',
]);

const AMOUNT_HINT_WORDS = [
  'under',
  'below',
  'less than',
  'max',
  'upto',
  'up to',
  'around',
  'about',
  'approx',
  'approximately',
  'above',
  'over',
  'more than',
  'min',
];

function toAmount(raw: string, suffix?: string | null): number | null {
  let amount = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(amount)) return null;
  const normalizedSuffix = (suffix ?? '').trim().toLowerCase();
  if (['k'].includes(normalizedSuffix)) amount *= 1_000;
  if (['l', 'lac', 'lakh', 'lakhs'].includes(normalizedSuffix)) amount *= 100_000;
  if (amount <= 0 || amount > 5_000_000) return null;
  return Math.round(amount);
}

function parseAmountToken(token: string): number | null {
  const cleaned = token.trim().toLowerCase();
  const match = cleaned.match(/^([0-9][0-9,]*(?:\.[0-9]+)?)(k|l|lac|lakh|lakhs)?$/i);
  if (!match) return null;
  return toAmount(match[1], match[2] ?? null);
}

function parseHintedAmount(input: string): { amount: number; matchedDigits: string; matchedSuffix: string } | null {
  const pattern = new RegExp(
    `(?:${AMOUNT_HINT_WORDS.map((hint) => hint.replace(/\s+/g, '\\s+')).join('|')})\\s*(?:₹|rs\\.?|inr)?\\s*([0-9][0-9,]*(?:\\.[0-9]+)?)\\s*(k|l|lac|lakh|lakhs)?`,
    'i'
  );
  const match = input.match(pattern);
  if (!match) return null;
  const amount = toAmount(match[1], match[2] ?? null);
  if (amount == null) return null;
  return {
    amount,
    matchedDigits: match[1].replace(/,/g, '').toLowerCase(),
    matchedSuffix: (match[2] ?? '').toLowerCase(),
  };
}

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAliases(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
      }
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeMerchantQuery(rawMerchantQuery: string): string {
  let normalized = rawMerchantQuery.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';

  for (const pattern of QUERY_INTRO_PATTERNS) {
    normalized = normalized.replace(pattern, '');
  }
  normalized = normalized.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';

  const tokens = normalized.split(' ').filter(Boolean);
  while (tokens.length > 1 && QUERY_NOISE_WORDS.has(tokens[0].toLowerCase())) {
    tokens.shift();
  }
  while (tokens.length > 1 && QUERY_NOISE_WORDS.has(tokens[tokens.length - 1].toLowerCase())) {
    tokens.pop();
  }
  return tokens.join(' ').trim();
}

export function parseMerchantSearchIntent(input: string): MerchantSearchIntent {
  const normalized = input.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return {
      rawQuery: input,
      merchantQuery: '',
      amount: null,
      channel: null,
    };
  }

  const lower = normalized.toLowerCase();
  const tokens = normalized.split(' ');
  const lowerTokens = lower.split(' ');

  let detectedChannel: MerchantIntentChannel | null = null;
  for (let i = 0; i < lowerTokens.length; i += 1) {
    if (!lowerTokens[i]) continue;
    const phraseMatch = CHANNEL_PHRASES.find((entry) =>
      entry.phrases.some((phrase) =>
        phrase.every((word, offset) => lowerTokens[i + offset] === word)
      )
    );
    if (!phraseMatch) continue;
    detectedChannel = detectedChannel ?? phraseMatch.channel;
    const phrase = phraseMatch.phrases.find((candidate) =>
      candidate.every((word, offset) => lowerTokens[i + offset] === word)
    );
    if (phrase) {
      for (let offset = 0; offset < phrase.length; offset += 1) {
        lowerTokens[i + offset] = '';
        tokens[i + offset] = '';
      }
    }
  }
  for (let i = 0; i < lowerTokens.length; i += 1) {
    const token = lowerTokens[i];
    const match = CHANNEL_KEYWORDS.find((entry) => entry.keywords.includes(token));
    if (match) {
      detectedChannel = match.channel;
      lowerTokens[i] = '';
      tokens[i] = '';
    }
  }

  let detectedAmount: number | null = null;
  const hintedAmount = parseHintedAmount(normalized);
  if (hintedAmount != null) {
    detectedAmount = hintedAmount.amount;
    for (let i = 0; i < tokens.length; i += 1) {
      const tokenLower = tokens[i].toLowerCase();
      const tokenDigits = tokenLower.replace(/[^0-9.]/g, '');
      if (
        /^(₹|rs\.?|inr)$/i.test(tokens[i]) ||
        tokenDigits === hintedAmount.matchedDigits ||
        (hintedAmount.matchedSuffix && tokenLower === hintedAmount.matchedSuffix) ||
        (hintedAmount.matchedSuffix &&
          tokenDigits === hintedAmount.matchedDigits &&
          tokenLower.endsWith(hintedAmount.matchedSuffix)) ||
        AMOUNT_HINT_WORDS.some((hint) => hint === tokenLower) ||
        AMOUNT_HINT_WORDS.some((hint) => hint.includes(' ') && hint.split(' ').includes(tokenLower))
      ) {
        lowerTokens[i] = '';
        tokens[i] = '';
      }
    }
  }
  const currencyAmountMatch = normalized.match(/(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*(k|l|lac|lakh|lakhs)?/i);
  if (currencyAmountMatch && detectedAmount == null) {
    detectedAmount = toAmount(currencyAmountMatch[1], currencyAmountMatch[2] ?? null);
    const matchedDigits = currencyAmountMatch[1].replace(/,/g, '').toLowerCase();
    const matchedSuffix = (currencyAmountMatch[2] ?? '').toLowerCase();
    for (let i = 0; i < tokens.length; i += 1) {
      const tokenLower = tokens[i].toLowerCase();
      const tokenDigits = tokenLower.replace(/[^0-9.]/g, '');
      if (
        tokenDigits === matchedDigits ||
        /^(₹|rs\.?|inr)$/i.test(tokens[i]) ||
        (matchedSuffix && tokenLower === matchedSuffix) ||
        (matchedSuffix && tokenDigits === matchedDigits && tokenLower.endsWith(matchedSuffix))
      ) {
        lowerTokens[i] = '';
        tokens[i] = '';
      }
    }
  } else if (detectedAmount == null) {
    for (let i = lowerTokens.length - 1; i >= 0; i -= 1) {
      const parsedInline = parseAmountToken(lowerTokens[i]);
      if (parsedInline && parsedInline >= 100) {
        detectedAmount = parsedInline;
        lowerTokens[i] = '';
        tokens[i] = '';
        break;
      }

      const token = lowerTokens[i].replace(/[^0-9.]/g, '');
      if (!token) continue;
      let parsed = toAmount(token);
      if (!parsed && i + 1 < lowerTokens.length) {
        const suffixToken = lowerTokens[i + 1].replace(/[^a-z]/g, '');
        parsed = toAmount(token, suffixToken);
        if (parsed && parsed >= 100) {
          lowerTokens[i + 1] = '';
          tokens[i + 1] = '';
        }
      }
      if (parsed && parsed >= 100) {
        detectedAmount = parsed;
        lowerTokens[i] = '';
        tokens[i] = '';
        break;
      }
    }
  }

  const merchantQuery = normalizeMerchantQuery(
    tokens.filter((token) => token.trim().length > 0).join(' ').trim()
  );

  return {
    rawQuery: input,
    merchantQuery,
    amount: detectedAmount,
    channel: detectedChannel,
  };
}

export function extractMerchantHintFromSharedText(
  input: string,
  merchants: MerchantSearchCandidate[]
): SharedMerchantHint | null {
  const normalizedInput = normalizeText(input);
  if (!normalizedInput || merchants.length === 0) return null;

  let bestMatch: SharedMerchantHint | null = null;
  let bestLength = 0;

  for (const merchant of merchants) {
    const candidates = [merchant.name, ...parseAliases(merchant.searchAliases)];

    for (const candidate of candidates) {
      const normalizedCandidate = normalizeText(candidate);
      if (normalizedCandidate.length < 2) continue;
      if (!normalizedInput.includes(normalizedCandidate)) continue;

      if (normalizedCandidate.length > bestLength) {
        bestLength = normalizedCandidate.length;
        bestMatch = {
          merchantId: merchant.id,
          merchantName: merchant.name,
          matchedAlias: candidate,
        };
      }
    }
  }

  return bestMatch;
}

export function resolvePreferredChannel(
  intentChannel: MerchantIntentChannel | null,
  availableChannels: string[],
  fallbackChannel: string | null
): string | null {
  if (availableChannels.length === 0) return fallbackChannel;
  if (!intentChannel) return fallbackChannel;
  if (availableChannels.includes(intentChannel)) return intentChannel;

  if (intentChannel === 'offline' && availableChannels.includes('pos')) return 'pos';
  if (intentChannel === 'pos' && availableChannels.includes('offline')) return 'offline';
  if (intentChannel === 'app' && availableChannels.includes('online')) return 'online';
  if (intentChannel === 'online' && availableChannels.includes('app')) return 'app';
  if (intentChannel === 'upi' && availableChannels.includes('online')) return 'online';

  return fallbackChannel;
}
