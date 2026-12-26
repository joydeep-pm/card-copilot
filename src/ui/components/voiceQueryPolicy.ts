import { parseMerchantSearchIntent } from '@/ui/components/merchantSearchIntent';

const VOICE_PREFIX_PATTERNS = [
  /^hey\s+(?:card\s+co\s*pilot|copilot)\s+/i,
  /^(?:show|tell|find|recommend|suggest)\s+me\s+/i,
  /^(?:what(?:'s| is)\s+the\s+best\s+card\s+for)\s+/i,
  /^(?:which\s+card(?:\s+should\s+i\s+use)?\s+for)\s+/i,
  /^(?:best\s+card\s+for)\s+/i,
  /^(?:i\s+(?:want\s+to\s+pay|need\s+to\s+pay))\s+/i,
];

const VOICE_SUFFIX_PATTERNS = [
  /\s+(?:please|pls)\s*$/i,
  /\s+(?:right\s+now)\s*$/i,
];

export type VoiceQueryReadiness = 'empty' | 'merchant_missing' | 'ready';

export interface VoiceQueryDraftAssessment {
  rawInput: string;
  normalizedInput: string;
  suggestedQuery: string;
  readiness: VoiceQueryReadiness;
  parsedIntent: ReturnType<typeof parseMerchantSearchIntent>;
  reasons: string[];
}

export function normalizeVoiceQueryDraft(input: string): string {
  let next = input
    .replace(/[“”]/g, '"')
    .replace(/[’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

  for (const pattern of VOICE_PREFIX_PATTERNS) {
    next = next.replace(pattern, '');
  }
  for (const pattern of VOICE_SUFFIX_PATTERNS) {
    next = next.replace(pattern, '');
  }

  return next.replace(/\s+/g, ' ').trim();
}

export function assessVoiceQueryDraft(input: string): VoiceQueryDraftAssessment {
  const normalizedInput = normalizeVoiceQueryDraft(input);
  const parsedIntent = parseMerchantSearchIntent(normalizedInput);
  const reasons: string[] = [];

  let readiness: VoiceQueryReadiness = 'ready';
  if (!normalizedInput) {
    readiness = 'empty';
    reasons.push('empty_input');
  } else if (!parsedIntent.merchantQuery || parsedIntent.merchantQuery.trim().length < 2) {
    readiness = 'merchant_missing';
    reasons.push('merchant_missing');
  }

  if (parsedIntent.amount !== null) reasons.push('has_amount');
  if (parsedIntent.channel !== null) reasons.push('has_channel');
  if (normalizedInput !== input.trim()) reasons.push('normalized_voice_filler');

  return {
    rawInput: input,
    normalizedInput,
    suggestedQuery: normalizedInput,
    readiness,
    parsedIntent,
    reasons,
  };
}

