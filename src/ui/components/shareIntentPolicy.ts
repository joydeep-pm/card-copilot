import {
  extractMerchantHintFromSharedText,
  type MerchantSearchCandidate,
  parseMerchantSearchIntent,
  type SharedMerchantHint,
} from '@/ui/components/merchantSearchIntent';

export type ShareIntentQuality = 'high' | 'medium' | 'low' | 'reject';

export interface ShareIntentAssessment {
  sourceText: string;
  parsedIntent: ReturnType<typeof parseMerchantSearchIntent>;
  merchantHint: SharedMerchantHint | null;
  quality: ShareIntentQuality;
  reasonCodes: string[];
  prefillQuery: string;
}

function normalizeWhitespace(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}

function isOtpLikeNoise(input: string): boolean {
  const lower = input.toLowerCase();
  const digitCount = (input.match(/\d/g) ?? []).length;
  if (lower.includes('otp') || lower.includes('one time password')) return true;
  if (digitCount >= 4 && lower.includes('code')) return true;
  return false;
}

function extractFirstUsefulLine(input: string): string {
  const lines = input
    .split(/\r?\n/)
    .map((line) => normalizeWhitespace(line))
    .filter((line) => line.length > 0);
  return lines[0] ?? '';
}

export function assessShareIntentText(
  input: string,
  merchants: MerchantSearchCandidate[]
): ShareIntentAssessment {
  const sourceText = normalizeWhitespace(input);
  const parsedIntent = parseMerchantSearchIntent(sourceText);
  const merchantHint = extractMerchantHintFromSharedText(sourceText, merchants);
  const reasonCodes: string[] = [];

  let quality: ShareIntentQuality = 'low';
  if (!sourceText || sourceText.length < 3) {
    quality = 'reject';
    reasonCodes.push('too_short');
  } else if (merchantHint) {
    quality = 'high';
    reasonCodes.push('merchant_alias_match');
  } else if (isOtpLikeNoise(sourceText)) {
    quality = 'reject';
    reasonCodes.push('otp_like_noise');
  } else if (parsedIntent.merchantQuery && parsedIntent.merchantQuery.length >= 2) {
    quality = 'medium';
    reasonCodes.push('merchant_query_parsed');
  } else {
    quality = 'low';
    reasonCodes.push('no_merchant_signal');
  }

  if (parsedIntent.amount !== null) reasonCodes.push('has_amount');
  if (parsedIntent.channel !== null) reasonCodes.push('has_channel');

  const prefillQuery = merchantHint?.merchantName
    ?? parsedIntent.merchantQuery
    ?? extractFirstUsefulLine(sourceText);

  return {
    sourceText,
    parsedIntent,
    merchantHint,
    quality,
    reasonCodes,
    prefillQuery: normalizeWhitespace(prefillQuery).slice(0, 120),
  };
}
