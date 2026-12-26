import type { IngestionParseStatus } from '@/db/operations/ingestionEvents';
import { normalizeMerchantKey } from '@/recommendation/merchantKey';
import { finalizeStructuredExtraction } from '@/remote/parsers/structuredExtractionPipeline';
import {
  matchesRulePackPatterns,
  resolveSmsParserRulePack,
} from '@/remote/parsers/smsParserRuleRegistry';

export type SmsParsedEventKind = 'transaction' | 'statement' | 'promo' | 'unknown';
export type SmsParsedChannel = 'online' | 'offline' | 'upi' | 'any';

export interface SmsParseInput {
  body: string;
  sender?: string;
}

export interface SmsParseResult {
  parseStatus: IngestionParseStatus;
  eventKind: SmsParsedEventKind;
  channel: SmsParsedChannel;
  amount: number | null;
  currency: string;
  merchantLabel: string;
  merchantKey: string | null;
  confidence: number;
  parseError: string | null;
  parseNotes: string;
  reasons: string[];
}

const TRANSACTION_KEYWORDS = ['debited', 'spent', 'purchase', 'txn', 'paid'];
const STATEMENT_KEYWORDS = ['statement', 'bill', 'due'];
const PROMO_KEYWORDS = ['offer', 'cashback', 'discount', 'coupon'];
const FINANCIAL_CONTEXT_PATTERN =
  /\b(card|credit|debit|a\/c|account|bank|pos|terminal|ecom|upi\s*ref|utr|txn\s*(id|ref)?|transaction\s*(id|ref)?|available\s+balance|avl\s+bal|limit)\b/i;
const ENTERPRISE_SENDER_PATTERN = /^[A-Z0-9]{5,10}$/;
const PERSONAL_CONVERSATION_PATTERN =
  /\b(friend|bro|dude|dinner|lunch|movie|party|weekend|yesterday|tomorrow|split|share)\b/i;
const PROMOTIONAL_RECHARGE_PATTERN =
  /\b(recharge\s+now|enjoy\s+(?:special\s+)?benefits?|worth\s+rs\.?\s*[\d,]+|free\s+(?:pro|premium|subscription)|bonus\s+data|unlimited\s+(?:calls|data)|validity\s+\d+\s+days?)\b/i;

function normalizeAmount(rawAmount: string): number | null {
  const value = Number(rawAmount.replace(/,/g, ''));
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100) / 100;
}

function extractAmount(source: string): number | null {
  const amountMatch = source.match(/(?:₹|INR|Rs\.?)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
  if (!amountMatch) return null;
  return normalizeAmount(amountMatch[1]);
}

function cleanupMerchantLabel(value: string): string {
  return value
    .replace(/[@+,/]+/g, ' ')
    .replace(/\bUPI[-\s]?\d{6,}(?:[-\s])?/gi, '')
    .replace(/\b(?:ptyb|ybl|oksbi|okhdfcbank|okaxis|ibl)\b/gi, '')
    .replace(/[\n\r\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/[^\w&.\- ]+/g, '')
    .trim();
}

function normalizeSenderMerchantLabel(senderName: string): string {
  const tokens = senderName.split(/\s+/).filter(Boolean);
  if (tokens.length >= 2 && tokens[tokens.length - 1].length === 1) {
    return cleanupMerchantLabel(tokens.slice(0, -1).join(' '));
  }
  return cleanupMerchantLabel(senderName);
}

function normalizeExtractedMerchantLabel(rawMerchant: string): string {
  let merchant = cleanupMerchantLabel(rawMerchant);
  const upiIdMatch = merchant.match(/\bUPI[-\s]?\d{6,}[-\s]*([A-Za-z][A-Za-z0-9&.\- ]{1,40})$/i);
  if (upiIdMatch) {
    merchant = cleanupMerchantLabel(upiIdMatch[1]);
  }
  return merchant;
}

function inferMerchant(text: string, sender?: string): string | null {
  const patterns = [
    /\btrf\s+to\s+([A-Za-z0-9&.,+@\-\/ ]{2,96}?)(?:\s+(?:ref|refno|utr|on|if|for|avl|balance|new\s+bal|$))/i,
    /\bto\s+([A-Za-z][A-Za-z0-9&.,+@\-\/ ]{1,95}?)\s+on\s+\d{1,2}(?:[/-](?:[A-Za-z]{3}|\d{1,2}))[/-]\d{2,4}\b/i,
    /\b(?:at|to)\b\s+([A-Za-z][A-Za-z0-9&.,+@\-\/ ]{1,89}?)(?:\s(?:on|with|for|via|using|by|ref|inr|rs|₹|avl|balance|new\s+bal|$))/i,
    /\bon\b\s+([A-Za-z][A-Za-z0-9&.,+@\-\/ ]{1,89}?)(?:\s(?:via|using|by|ref|inr|rs|₹|$))/i,
  ];

  for (const pattern of patterns) {
    const fromText = text.match(pattern);
    if (!fromText) continue;
    let merchant = normalizeExtractedMerchantLabel(fromText[1]);
    if (/ card /i.test(` ${merchant} `) && /\bat\b/i.test(merchant)) {
      merchant = cleanupMerchantLabel(merchant.split(/\bat\b/i).pop() ?? merchant);
    }
    if (/would you like to/i.test(merchant) || /thanks app/i.test(merchant)) {
      continue;
    }
    if (/\b(avl|available|new)\s+bal(?:ance)?\b/i.test(merchant) || /\bbalance\b/i.test(merchant)) {
      continue;
    }
    if (merchant && !/bank|card|account|txn|transaction/i.test(merchant)) return merchant;
  }

  if (!sender) return null;
  const senderName = sender.replace(/[^a-zA-Z0-9]+/g, ' ').trim();
  if (!senderName || senderName.length < 3) return null;
  const senderTokens = senderName.split(/\s+/).filter(Boolean);
  if (
    senderTokens.length > 1 &&
    senderTokens.every((token) => /^[A-Z0-9]+$/.test(token)) &&
    senderTokens.some((token) => token.length <= 3)
  ) {
    return null;
  }
  if (/^[A-Z0-9]{4,8}$/.test(sender.trim())) return null;
  if (/alert|bank|txn|payment/i.test(senderName)) return null;
  return normalizeSenderMerchantLabel(senderName);
}

function inferChannel(text: string): SmsParsedChannel {
  if (/upi|vpa|@oksbi|@okhdfcbank|@ybl|utr/i.test(text)) return 'upi';
  if (/pos|swipe|terminal|offline|store/i.test(text)) return 'offline';
  if (/online|ecom|app|wallet/i.test(text)) return 'online';
  return 'any';
}

function classifyEventKind(
  text: string,
  body: string,
  senderRuleSignals?: {
    isPromo?: boolean;
    isTransaction?: boolean;
  }
): SmsParsedEventKind {
  if (senderRuleSignals?.isPromo) return 'promo';
  if (/\b(?:a\/c|account)\s+(?:credit(?:ed)?|debit(?:ed)?)\b/i.test(body)) return 'transaction';
  if (TRANSACTION_KEYWORDS.some((keyword) => text.includes(keyword))) return 'transaction';
  if (STATEMENT_KEYWORDS.some((keyword) => text.includes(keyword))) return 'statement';
  if (PROMO_KEYWORDS.some((keyword) => text.includes(keyword))) return 'promo';
  // Sender patterns are broad ("card", "a/c"), so they must not override statement or promo wording.
  if (senderRuleSignals?.isTransaction) return 'transaction';
  return 'unknown';
}

function hasStrongTransactionContext(text: string, sender?: string): boolean {
  if (FINANCIAL_CONTEXT_PATTERN.test(text)) return true;
  const rawSender = (sender ?? '').trim();
  if (!rawSender) return false;
  const normalizedSender = rawSender.toUpperCase();
  // Short-code sender IDs in SMS gateways are typically uppercase; avoid treating
  // mixed-case personal contact names as enterprise senders.
  if (rawSender !== normalizedSender) return false;
  return ENTERPRISE_SENDER_PATTERN.test(normalizedSender);
}

function isLikelyPersonalSender(sender?: string): boolean {
  const rawSender = (sender ?? '').trim();
  if (!rawSender) return true;
  if (ENTERPRISE_SENDER_PATTERN.test(rawSender.toUpperCase()) && rawSender === rawSender.toUpperCase()) {
    return false;
  }
  if (/^\+?\d{8,15}$/.test(rawSender)) return true;
  if (/[a-z]/.test(rawSender)) return true;
  if (/\s/.test(rawSender)) return true;
  return false;
}

export function parseSmsTransaction(input: SmsParseInput): SmsParseResult {
  const body = input.body?.trim() ?? '';
  const sender = input.sender?.trim() ?? '';
  const lower = body.toLowerCase();
  const senderRulePack = resolveSmsParserRulePack(sender);
  const senderSuggestsPromo = matchesRulePackPatterns(body, senderRulePack?.promoPatterns);
  const senderSuggestsTransaction = matchesRulePackPatterns(
    body,
    senderRulePack?.transactionPatterns
  );
  const strongContext =
    hasStrongTransactionContext(body, sender) ||
    matchesRulePackPatterns(body, senderRulePack?.strongContextPatterns);

  if (PROMOTIONAL_RECHARGE_PATTERN.test(lower) || (!strongContext && senderSuggestsPromo)) {
    return finalizeStructuredExtraction({
      source: 'sms',
      text: body,
      draft: {
        parseStatus: 'failed',
        eventKind: 'promo',
        channel: 'any',
        amount: null,
        currency: 'INR',
        merchantLabel: 'Unknown Merchant',
        merchantKey: null,
        confidence: 0.15,
        parseError: 'promotional_message',
        parseNotes: 'Promotional recharge/plan offer SMS excluded from transaction parsing.',
        reasons: ['promotional_message'],
      },
    });
  }

  const amount = extractAmount(body);
  const eventKind = classifyEventKind(lower, body, {
    isPromo: senderSuggestsPromo,
    isTransaction: senderSuggestsTransaction,
  });
  const channel = inferChannel(lower);
  const merchantLabel = inferMerchant(body, sender) ?? 'Unknown Merchant';
  const merchantKey = merchantLabel === 'Unknown Merchant' ? null : normalizeMerchantKey(merchantLabel);

  let confidence = 0.2;
  const reasons: string[] = [];
  if (amount) {
    confidence += 0.3;
    reasons.push('amount_detected');
  }
  if (merchantKey) {
    confidence += 0.2;
    reasons.push('merchant_detected');
  }
  if (channel !== 'any') {
    confidence += 0.08;
    reasons.push('channel_detected');
  }
  if (eventKind === 'transaction') {
    confidence += 0.3;
    reasons.push('transaction_keyword_match');
  }
  if (eventKind === 'statement') {
    confidence += 0.15;
  }

  confidence = Math.max(0.01, Math.min(0.99, Math.round(confidence * 100) / 100));

  if (eventKind === 'unknown' && !amount) {
    return finalizeStructuredExtraction({
      source: 'sms',
      text: body,
      draft: {
        parseStatus: 'failed',
        eventKind,
        channel,
        amount: null,
        currency: 'INR',
        merchantLabel: 'Unknown Merchant',
        merchantKey: null,
        confidence,
        parseError: 'insufficient_transaction_signals',
        parseNotes: 'SMS parser could not identify transaction signals.',
        reasons,
      },
    });
  }

  if (eventKind === 'transaction' && amount && merchantKey && confidence >= 0.65) {
    if (!strongContext) {
      if (isLikelyPersonalSender(sender) || PERSONAL_CONVERSATION_PATTERN.test(lower)) {
        return finalizeStructuredExtraction({
          source: 'sms',
          text: body,
          draft: {
            parseStatus: 'failed',
            eventKind,
            channel,
            amount: null,
            currency: 'INR',
            merchantLabel: 'Unknown Merchant',
            merchantKey: null,
            confidence: Math.min(confidence, 0.35),
            parseError: 'non_financial_message',
            parseNotes:
              'Transaction-like SMS appears to be personal conversation noise and is excluded from ingestion review.',
            reasons: [...reasons, 'weak_transaction_context', 'non_financial_message'],
          },
        });
      }
      return finalizeStructuredExtraction({
        source: 'sms',
        text: body,
        draft: {
          parseStatus: 'ambiguous',
          eventKind,
          channel,
          amount,
          currency: 'INR',
          merchantLabel,
          merchantKey,
          confidence: Math.min(confidence, 0.6),
          parseError: 'weak_transaction_context',
          parseNotes:
            'Transaction-like keywords detected but message lacks strong financial/bank context and is queued for review.',
          reasons: [...reasons, 'weak_transaction_context'],
        },
      });
    }

    return finalizeStructuredExtraction({
      source: 'sms',
      text: body,
      draft: {
        parseStatus: 'parsed',
        eventKind,
        channel,
        amount,
        currency: 'INR',
        merchantLabel,
        merchantKey,
        confidence,
        parseError: null,
        parseNotes: 'High-confidence SMS transaction parsed.',
        reasons,
      },
    });
  }

  return finalizeStructuredExtraction({
    source: 'sms',
    text: body,
    draft: {
      parseStatus: 'ambiguous',
      eventKind,
      channel,
      amount,
      currency: 'INR',
      merchantLabel,
      merchantKey,
      confidence,
      parseError: eventKind === 'transaction' ? 'transaction_needs_review' : null,
      parseNotes: 'SMS captured for verification before scoring.',
      reasons,
    },
  });
}
