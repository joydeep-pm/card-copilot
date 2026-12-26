import type { IngestionParseStatus } from '@/db/operations/ingestionEvents';
import { normalizeMerchantKey } from '@/recommendation/merchantKey';

export type StructuredParsedEventKind = 'transaction' | 'statement' | 'promo' | 'unknown';
export type StructuredParsedChannel = 'online' | 'offline' | 'upi' | 'any';

export interface StructuredExtractionDraft {
  parseStatus: IngestionParseStatus;
  eventKind: StructuredParsedEventKind;
  channel: StructuredParsedChannel;
  amount: number | null;
  currency: string;
  merchantLabel: string;
  merchantKey: string | null;
  confidence: number;
  parseError: string | null;
  parseNotes: string;
  reasons: string[];
}

const MAX_REASON_ITEMS = 12;
const MAX_REASON_LENGTH = 48;
const MAX_TRANSACTION_AMOUNT_INR = 500_000;
const MAX_STATEMENT_AMOUNT_INR = 2_000_000;
const MAX_NON_TRANSACTION_AMOUNT_INR = 250_000;
const GENERIC_MERCHANT_LABELS = new Set([
  'information',
  'notification',
  'transaction',
  'transaction alert',
  'alert',
  'statement',
  'cardstatement',
  'credit cards',
  'credit card',
  'debit card',
  'payment',
  'payments',
  'offer',
]);
const MERCHANT_NOISE_PATTERNS = [
  /\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/,
  /\b\d{1,2}[/-](?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[/-]\d{2,4}\b/i,
  /^your\b/,
  /\byour\s+(upi|card|account)\b/,
  /^get\s+(?:up\s*to|upto)\b/,
  /^\d{1,2}[/-](?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[/-]\d{2,4}\s+with$/i,
  /^(?:[A-Z]{1,3}\s+)?[A-Z0-9]{4,}(?:\s+[A-Z0-9]{1,3}){1,2}$/,
  /\b(card|upi|transaction|statement|bill|payment|alert|information)\b/,
  /\breserved\s+a\s+cab\b/i,
  /\bfriends?\s*(?:&|and)\s*family\b/i,
  /\brefer\s+.+\s+to\s+your\s+friends?\b/i,
  /^(information|notification|transaction alert|statement|bill|payment|transaction|alert|insufficient)$/,
];
const MERCHANT_PREFIX_NOISE_PATTERN =
  /^(?:amount|amt|inr|rs\.?|txn|transaction|payment|debited|credited|spent|charge|charged)\s+/i;

function uniqueReasons(values: string[]): string[] {
  return [...new Set(values.filter(Boolean).map((reason) => reason.slice(0, MAX_REASON_LENGTH)))].slice(0, MAX_REASON_ITEMS);
}

function looksLikeOtpNoise(text: string): boolean {
  const lower = text.toLowerCase();
  return /otp|one time password|verification code|cvv|do not share|login code|auth code/.test(lower);
}

function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) return 0.01;
  return Math.max(0.01, Math.min(0.99, Math.round(value * 100) / 100));
}

function resolveAmountThreshold(eventKind: StructuredParsedEventKind): number {
  if (eventKind === 'transaction') return MAX_TRANSACTION_AMOUNT_INR;
  if (eventKind === 'statement') return MAX_STATEMENT_AMOUNT_INR;
  return MAX_NON_TRANSACTION_AMOUNT_INR;
}

function looksLikeMerchantNoise(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized === 'unknown merchant') return true;
  const compact = normalized.replace(/\s+/g, ' ');
  if (GENERIC_MERCHANT_LABELS.has(compact)) return true;
  if (/^(?:credit|debit)\s+cards?$/.test(compact)) return true;
  if (normalized.length < 3) return true;
  if (!/[a-z]/.test(normalized)) return true;
  if (
    ['insufficient', 'successful', 'success', 'failed', 'pending', 'credited', 'debited', 'received'].includes(
      normalized
    )
  ) {
    return true;
  }
  if (MERCHANT_NOISE_PATTERNS.some((pattern) => pattern.test(normalized))) {
    const tokenCount = normalized.split(/\s+/).filter(Boolean).length;
    const lexicalChars = normalized.replace(/[^a-z]/g, '');
    // Allow branded names that happen to contain one generic term (for example, "Paytm"),
    // while still suppressing date-like and generic account phrases.
    return tokenCount > 1 || lexicalChars.length < 6;
  }
  return false;
}

function normalizeMerchantLabelCandidate(value: string): string {
  let normalized = value.trim().replace(/\s+/g, ' ');
  for (let i = 0; i < 3; i += 1) {
    const stripped = normalized.replace(MERCHANT_PREFIX_NOISE_PATTERN, '').trim();
    if (stripped === normalized) break;
    normalized = stripped;
  }
  return normalized.replace(/[.,:;|\-]+$/g, '').trim();
}

export function finalizeStructuredExtraction(input: {
  source: 'gmail' | 'sms';
  text: string;
  draft: StructuredExtractionDraft;
}): StructuredExtractionDraft {
  const reasons = uniqueReasons(input.draft.reasons);
  const currency = (input.draft.currency || 'INR').trim().toUpperCase().slice(0, 8) || 'INR';
  const draftMerchantLabel = (input.draft.merchantLabel || 'Unknown Merchant').trim() || 'Unknown Merchant';
  const normalizedMerchantLabel = normalizeMerchantLabelCandidate(draftMerchantLabel);
  const merchantNoise = looksLikeMerchantNoise(normalizedMerchantLabel);
  const merchantLabel = merchantNoise ? 'Unknown Merchant' : normalizedMerchantLabel;
  const merchantKey = merchantLabel === 'Unknown Merchant' ? null : normalizeMerchantKey(merchantLabel);
  const normalizedReasons = merchantNoise ? uniqueReasons([...reasons, 'merchant_noise']) : reasons;

  if (looksLikeOtpNoise(input.text)) {
    return {
      ...input.draft,
      parseStatus: 'failed',
      amount: null,
      merchantLabel: 'Unknown Merchant',
      merchantKey: null,
      confidence: clampConfidence(Math.min(input.draft.confidence, 0.2)),
      parseError: 'otp_noise',
      parseNotes: 'Message appears to be OTP/authentication noise and is excluded from transaction parsing.',
      reasons: uniqueReasons([...normalizedReasons, 'otp_noise']),
      currency,
    };
  }

  if (input.draft.amount && input.draft.amount > resolveAmountThreshold(input.draft.eventKind)) {
    const shouldRedactAmount = input.draft.eventKind !== 'transaction';
    return {
      ...input.draft,
      parseStatus: 'ambiguous',
      amount: shouldRedactAmount ? null : input.draft.amount,
      confidence: clampConfidence(Math.min(input.draft.confidence, 0.45)),
      parseError: 'amount_out_of_bounds',
      parseNotes: shouldRedactAmount
        ? 'Detected amount exceeds parser safety threshold and was redacted pending manual review.'
        : 'Detected amount exceeds parser safety threshold and requires manual review.',
      reasons: uniqueReasons([...normalizedReasons, 'amount_out_of_bounds']),
      currency,
      merchantLabel,
      merchantKey,
    };
  }

  if (input.draft.eventKind === 'transaction' && input.draft.amount && !merchantKey) {
    return {
      ...input.draft,
      parseStatus: 'ambiguous',
      confidence: clampConfidence(Math.min(input.draft.confidence, 0.58)),
      parseError: 'merchant_missing',
      parseNotes: 'Transaction amount detected but merchant identification is missing.',
      reasons: uniqueReasons([...normalizedReasons, 'merchant_missing']),
      currency,
      merchantLabel,
      merchantKey,
    };
  }

  return {
    ...input.draft,
    confidence: clampConfidence(input.draft.confidence),
    reasons: normalizedReasons,
    currency,
    merchantLabel,
    merchantKey,
  };
}
