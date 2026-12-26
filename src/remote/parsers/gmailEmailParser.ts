import type { IngestionParseStatus } from '@/db/operations/ingestionEvents';
import { normalizeMerchantKey } from '@/recommendation/merchantKey';
import { finalizeStructuredExtraction } from '@/remote/parsers/structuredExtractionPipeline';

export type GmailParsedEventKind = 'transaction' | 'statement' | 'promo' | 'unknown';
export type GmailParsedChannel = 'online' | 'offline' | 'upi' | 'any';

export interface GmailParseInput {
  subject: string;
  snippet: string;
  from: string;
}

export interface GmailParseResult {
  parseStatus: IngestionParseStatus;
  eventKind: GmailParsedEventKind;
  channel: GmailParsedChannel;
  amount: number | null;
  currency: string;
  merchantLabel: string;
  merchantKey: string | null;
  confidence: number;
  parseError: string | null;
  parseNotes: string;
  reasons: string[];
}

const TRANSACTION_KEYWORDS = [
  'debited',
  'spent',
  'transaction',
  'purchase',
  'charged',
  'credited',
  'payment received',
  'txn',
];

const STATEMENT_KEYWORDS = ['statement', 'bill', 'due date', 'outstanding', 'minimum due', 'total due'];
const PROMO_KEYWORDS = ['offer', 'cashback', 'bonus', 'discount', 'welcome benefit', 'limited period'];
const FINANCIAL_CONTEXT_PATTERN =
  /\b(card|credit|debit|a\/c|account|bank|pos|terminal|ecom|upi\s*ref|utr|txn\s*(id|ref)?|transaction\s*(id|ref)?|available\s+balance|avl\s+bal|limit)\b/i;
const PERSONAL_EMAIL_DOMAIN_PATTERN =
  /@(gmail|googlemail|yahoo|outlook|hotmail|live|icloud|proton|aol|gmx)\./i;
const PERSONAL_CONVERSATION_PATTERN =
  /\b(friend|dinner|lunch|movie|party|weekend|yesterday|tomorrow|split|share)\b/i;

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
    .replace(/[\n\r\t]+/g, ' ')
    .replace(/^(?:your|my|the)\s+/i, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[^\w&.,+\- ]+/g, '')
    .replace(/[.,:;|\-]+$/g, '')
    .trim();
}

function inferMerchantFromText(source: string): string | null {
  const patterns = [
    /\b(?:transaction|txn|spent|debited|charged|paid)\b[^.]{0,140}?\b(?:at|to)\s+([A-Za-z0-9&.,+\- ]{2,60}?)(?=\s+(?:on|via|using|by|for|ref|utr|txn|transaction|avl|available|with|from)\b|$)/i,
    /\bat\b\s+([A-Za-z0-9&.,+\- ]{2,60}?)(?=\s+(?:on|via|using|by|for|ref|utr|txn|transaction|avl|available|with|from)\b|$)/i,
    /(?:merchant|mcc)\s*[:\-]\s*([A-Za-z0-9&.,+\- ]{2,60})/i,
  ];

  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (!match) continue;
    const merchant = cleanupMerchantLabel(match[1]).replace(/^(?:to|at)\s+/i, '');
    if (!merchant) continue;
    if (/^(?:inform|view|check|know|help|your|you|dear|the|a)\b/i.test(merchant)) continue;
    if (/\b(?:inform you|wish to|details?|click|tap|login|otp|link)\b/i.test(merchant)) continue;
    if (
      /hdfc|icici|axis|sbi|kotak|bank|credit card|debit card|statement|transaction alert|successful|success|order|payment|your card|account|inr|rs\.?|spent|debited|credited/i.test(
        merchant
      )
    ) {
      continue;
    }
    return merchant;
  }

  return null;
}

function inferMerchantFromFromHeader(fromHeader: string): string | null {
  const emailMatch = fromHeader.match(/<([^>]+)>/);
  const sender = emailMatch?.[1] ?? fromHeader;
  const localPart = sender.split('@')[0]?.replace(/[^a-zA-Z0-9]+/g, ' ').trim();
  if (!localPart || localPart.length < 3) return null;
  if (/alert|noreply|no reply|support|mail/i.test(localPart)) return null;
  return cleanupMerchantLabel(localPart);
}

function inferChannel(raw: string): GmailParsedChannel {
  if (/upi|vpa|@oksbi|@okhdfcbank|@ybl/i.test(raw)) return 'upi';
  if (/pos|swipe|terminal|offline/i.test(raw)) return 'offline';
  if (/online|ecom|app|wallet/i.test(raw)) return 'online';
  return 'any';
}

function includesKeyword(text: string, keywords: string[]) {
  return keywords.some((keyword) => text.includes(keyword));
}

function classifyEventKind(text: string): GmailParsedEventKind {
  if (includesKeyword(text, TRANSACTION_KEYWORDS)) return 'transaction';
  if (includesKeyword(text, STATEMENT_KEYWORDS)) return 'statement';
  if (includesKeyword(text, PROMO_KEYWORDS)) return 'promo';
  return 'unknown';
}

function buildConfidence(input: {
  eventKind: GmailParsedEventKind;
  amount: number | null;
  merchantKey: string | null;
  channel: GmailParsedChannel;
  lowerText: string;
}) {
  let score = 0.15;
  if (input.eventKind === 'transaction') score += 0.35;
  if (input.eventKind === 'statement') score += 0.2;
  if (input.amount) score += 0.3;
  if (input.merchantKey) score += 0.12;
  if (input.channel !== 'any') score += 0.05;
  if (/txn|debited|credited|spent/.test(input.lowerText)) score += 0.08;
  return Math.min(0.99, Math.max(0.01, Math.round(score * 100) / 100));
}

function hasStrongTransactionContext(text: string, fromHeader: string): boolean {
  if (FINANCIAL_CONTEXT_PATTERN.test(text)) return true;
  const normalizedFrom = fromHeader.toLowerCase();
  return /bank|cards?|credit|debit|payments?|alerts?|statement|noreply|support/.test(normalizedFrom);
}

function isLikelyPersonalFromHeader(fromHeader: string): boolean {
  const normalized = fromHeader.toLowerCase();
  if (PERSONAL_EMAIL_DOMAIN_PATTERN.test(normalized)) return true;
  return /"[^"]+"\s*</.test(fromHeader) && !/bank|card|statement|payment|alert|support/i.test(normalized);
}

export function parseGmailEmail(input: GmailParseInput): GmailParseResult {
  const subject = input.subject?.trim() ?? '';
  const snippet = input.snippet?.trim() ?? '';
  const from = input.from?.trim() ?? '';
  const fullText = [subject, snippet].join(' ').replace(/\s+/g, ' ').trim();
  const lowerText = fullText.toLowerCase();

  const amount = extractAmount(fullText);
  const merchantLabel = inferMerchantFromText(fullText) ?? inferMerchantFromFromHeader(from) ?? 'Unknown Merchant';
  const merchantKey = merchantLabel === 'Unknown Merchant' ? null : normalizeMerchantKey(merchantLabel);
  const eventKind = classifyEventKind(lowerText);
  const channel = inferChannel(lowerText);
  const confidence = buildConfidence({ eventKind, amount, merchantKey, channel, lowerText });

  const reasons: string[] = [];
  if (amount) reasons.push('amount_detected');
  if (merchantKey) reasons.push('merchant_detected');
  if (channel !== 'any') reasons.push('channel_detected');
  reasons.push(`event_kind:${eventKind}`);

  if (eventKind === 'unknown' && !amount) {
    return finalizeStructuredExtraction({
      source: 'gmail',
      text: fullText,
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
        parseNotes: 'Parser could not identify transaction/statement/promo signals from this email.',
        reasons,
      },
    });
  }

  if (eventKind === 'transaction' && amount && merchantKey && confidence >= 0.65) {
    if (!hasStrongTransactionContext(fullText, from)) {
      if (isLikelyPersonalFromHeader(from) || PERSONAL_CONVERSATION_PATTERN.test(lowerText)) {
        return finalizeStructuredExtraction({
          source: 'gmail',
          text: fullText,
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
              'Transaction-like email appears to be personal/conversational noise and is excluded from ingestion review.',
            reasons: [...reasons, 'weak_transaction_context', 'non_financial_message'],
          },
        });
      }
      return finalizeStructuredExtraction({
        source: 'gmail',
        text: fullText,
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
            'Transaction-like email detected but lacks strong financial/account context and is queued for review.',
          reasons: [...reasons, 'weak_transaction_context'],
        },
      });
    }
    return finalizeStructuredExtraction({
      source: 'gmail',
      text: fullText,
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
        parseNotes: 'High-confidence transaction email parsed successfully.',
        reasons,
      },
    });
  }

  return finalizeStructuredExtraction({
    source: 'gmail',
    text: fullText,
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
      parseNotes:
        eventKind === 'transaction'
          ? 'Transaction-like email needs review due to missing amount/merchant or low confidence.'
          : `${eventKind} email captured but excluded from scoring until reviewed.`,
      reasons,
    },
  });
}
