const ISSUER_PATTERNS: { issuer: string; patterns: RegExp[] }[] = [
  { issuer: 'HDFC', patterns: [/\bhdfc\b/i, /\bhdfc bank\b/i] },
  { issuer: 'ICICI', patterns: [/\bicici\b/i, /\bicici bank\b/i] },
  { issuer: 'SBI', patterns: [/\bsbi\b/i, /\bstate bank\b/i] },
  { issuer: 'Axis', patterns: [/\baxis\b/i, /\baxis bank\b/i] },
  { issuer: 'Kotak', patterns: [/\bkotak\b/i, /\bkotak mahindra\b/i] },
  { issuer: 'HSBC', patterns: [/\bhsbc\b/i] },
  { issuer: 'Amex', patterns: [/\bamex\b/i, /\bamerican express\b/i] },
  { issuer: 'Federal', patterns: [/\bfederal\b/i, /\bfederal bank\b/i] },
  { issuer: 'IDFC First', patterns: [/\bidfc\b/i, /\bidfc first\b/i] },
  { issuer: 'Yes Bank', patterns: [/\byes bank\b/i] },
  { issuer: 'RBL', patterns: [/\brbl\b/i, /\brbl bank\b/i] },
  { issuer: 'IndusInd', patterns: [/\bindusind\b/i] },
  { issuer: 'AU Bank', patterns: [/\bau bank\b/i, /\bau small finance\b/i] },
];

const CARD_CONTEXT_PATTERN = /\b(credit card|card|statement|bill|due|payment due|txn|transaction|spent)\b/i;
const SUBJECT_STRONG_SIGNAL_PATTERN = /\b(statement|bill|payment due|due date|card alert)\b/i;

const LAST4_PATTERNS: { reason: string; regex: RegExp }[] = [
  { reason: 'last4_masked_xx', regex: /\b(?:xx|x)[\s\-*]*([0-9]{4})\b/gi },
  { reason: 'last4_ending', regex: /\bending(?:\s+in)?[\s:#\-*]*([0-9]{4})\b/gi },
  { reason: 'last4_card_number', regex: /\bcard(?:\s+number)?[\s:#\-*]*([0-9]{4})\b/gi },
  { reason: 'last4_account_masked', regex: /\b(?:a\/c|account|ac)\s*(?:no\.?)?[\s:#\-*]*(?:xx|x)?[\s\-*]*([0-9]{4})\b/gi },
];

const NETWORK_HINTS: { network: string; regex: RegExp }[] = [
  { network: 'Visa', regex: /\bvisa\b/i },
  { network: 'Mastercard', regex: /\bmastercard\b/i },
  { network: 'RuPay', regex: /\brupay\b/i },
  { network: 'Amex', regex: /\bamex\b|\bamerican express\b/i },
];

const PRODUCT_HINT_PATTERNS: RegExp[] = [
  /\b(.+?)\s+credit card statement\b/i,
  /\b(.+?)\s+card monthly statement\b/i,
  /\b(.+?)\s+credit card monthly statement\b/i,
  /\b(.+?)\s+credit card ending\b/i,
  /\bcredit card statement\s*\(([^)]+)\)/i,
];

const PRODUCT_HINT_NOISE = new Set([
  'credit',
  'card',
  'statement',
  'monthly',
  'account',
  'alerts',
  'alert',
  'bank',
]);

export interface DetectedCardCandidate {
  issuerHint: string | null;
  last4Digits: string | null;
  confidence: number;
  sourceEventId: string;
  reasonCodes: string[];
  networkHint?: string | null;
  productHint?: string | null;
}

export interface GmailDetectedCardCandidatesResult {
  candidates: DetectedCardCandidate[];
  invalidCandidates: DetectedCardCandidate[];
}

export function normalizeIssuerHint(issuer: string | null | undefined): string | null {
  if (!issuer) return null;
  const normalized = issuer.toLowerCase().replace(/[^a-z0-9]+/g, '');
  return normalized.length > 0 ? normalized : null;
}

function collectIssuerMatches(text: string): string[] {
  const matches = new Set<string>();
  for (const issuerEntry of ISSUER_PATTERNS) {
    if (issuerEntry.patterns.some((pattern) => pattern.test(text))) {
      matches.add(issuerEntry.issuer);
    }
  }
  return [...matches];
}

function collectLast4Signals(text: string): { last4: string; reason: string }[] {
  const out: { last4: string; reason: string }[] = [];
  const seen = new Set<string>();

  for (const pattern of LAST4_PATTERNS) {
    pattern.regex.lastIndex = 0;
    let match = pattern.regex.exec(text);
    while (match) {
      const digits = (match[1] ?? '').trim();
      if (/^[0-9]{4}$/.test(digits) && !seen.has(digits)) {
        seen.add(digits);
        out.push({ last4: digits, reason: pattern.reason });
      }
      match = pattern.regex.exec(text);
    }
  }

  return out;
}

function inferNetworkHint(text: string): string | null {
  for (const network of NETWORK_HINTS) {
    if (network.regex.test(text)) return network.network;
  }
  return null;
}

function clampConfidence(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(1, Number(value.toFixed(2))));
}

function buildConfidence(input: {
  hasIssuer: boolean;
  hasLast4: boolean;
  hasCardContext: boolean;
  hasSubjectStrongSignal: boolean;
  issuerFoundInSender: boolean;
}): number {
  let score = 0.1;
  if (input.hasIssuer) score += 0.34;
  if (input.hasLast4) score += 0.34;
  if (input.hasCardContext) score += 0.12;
  if (input.hasSubjectStrongSignal) score += 0.06;
  if (input.issuerFoundInSender) score += 0.04;
  return clampConfidence(score);
}

function createInvalidCandidate(input: {
  sourceEventId: string;
  issuerHint: string | null;
  last4Digits: string | null;
  confidence: number;
  reasonCodes: string[];
  networkHint: string | null;
  productHint?: string | null;
}): DetectedCardCandidate {
  return {
    sourceEventId: input.sourceEventId,
    issuerHint: input.issuerHint,
    last4Digits: input.last4Digits,
    confidence: input.confidence,
    reasonCodes: input.reasonCodes,
    networkHint: input.networkHint,
    productHint: input.productHint ?? null,
  };
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanProductHint(raw: string, issuerHint: string | null): string | null {
  let value = raw
    .replace(/\byour\b/gi, '')
    .replace(/\bfor the (month|period)\b.*$/i, '')
    .replace(/\bfor the month of\b.*$/i, '')
    .replace(/\bplease find enclosed\b.*$/i, '')
    .replace(/\bstatement\b.*$/i, '')
    .replace(/\bending\b.*$/i, '')
    .replace(/[|–—-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (issuerHint) {
    const issuerPattern = new RegExp(`\\b${escapeRegExp(issuerHint)}\\b`, 'ig');
    value = value.replace(issuerPattern, ' ').replace(/\s+/g, ' ').trim();
  }

  value = value
    .replace(/\bcredit card\b/gi, '')
    .replace(/\bcard\b/gi, '')
    .replace(/\bbank\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!value) return null;
  const normalized = value.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!normalized) return null;
  if (normalized.length < 3) return null;
  if (PRODUCT_HINT_NOISE.has(normalized)) return null;
  if (/^[x0-9]+$/i.test(normalized)) return null;

  return value;
}

function extractProductHint(input: {
  subject: string;
  snippet: string;
  issuerHint: string | null;
}): string | null {
  const source = `${input.subject} ${input.snippet}`.trim();
  const candidates: string[] = [];

  for (const pattern of PRODUCT_HINT_PATTERNS) {
    const match = pattern.exec(input.subject);
    if (match?.[1]) {
      candidates.push(match[1]);
    }
  }

  const parentheticalMatch = /\(([^)]+)\)/.exec(source);
  if (parentheticalMatch?.[1]) {
    candidates.push(parentheticalMatch[1]);
  }

  for (const candidate of candidates) {
    const cleaned = cleanProductHint(candidate, input.issuerHint);
    if (cleaned) return cleaned;
  }
  return null;
}

export function resolveConfidenceBand(confidence: number): 'low' | 'medium' | 'high' {
  if (confidence >= 0.8) return 'high';
  if (confidence >= 0.55) return 'medium';
  return 'low';
}

export function detectCardCandidatesFromGmailMessage(input: {
  subject: string;
  snippet: string;
  from: string;
  sourceEventId: string;
}): GmailDetectedCardCandidatesResult {
  const subject = input.subject ?? '';
  const snippet = input.snippet ?? '';
  const from = input.from ?? '';
  const sourceText = `${subject} ${snippet}`.trim();
  const fullText = `${sourceText} ${from}`.trim();

  const issuerMatches = collectIssuerMatches(fullText);
  const last4Signals = collectLast4Signals(sourceText);
  const hasCardContext = CARD_CONTEXT_PATTERN.test(fullText);
  const hasSubjectStrongSignal = SUBJECT_STRONG_SIGNAL_PATTERN.test(subject);
  const networkHint = inferNetworkHint(fullText);
  const reasonsBase: string[] = [];

  if (hasCardContext) reasonsBase.push('card_context_present');
  if (hasSubjectStrongSignal) reasonsBase.push('subject_billing_signal');

  if (issuerMatches.length > 1) {
    return {
      candidates: [],
      invalidCandidates: [
        createInvalidCandidate({
          sourceEventId: input.sourceEventId,
          issuerHint: null,
          last4Digits: null,
          confidence: buildConfidence({
            hasIssuer: true,
            hasLast4: last4Signals.length > 0,
            hasCardContext,
            hasSubjectStrongSignal,
            issuerFoundInSender: false,
          }),
          reasonCodes: ['conflicting_issuer_hints', ...reasonsBase],
          networkHint,
        }),
      ],
    };
  }

  const issuerHint = issuerMatches[0] ?? null;
  const issuerFoundInSender = issuerHint
    ? from.toLowerCase().includes(issuerHint.toLowerCase())
    : false;
  const productHint = extractProductHint({
    subject,
    snippet,
    issuerHint,
  });
  const confidence = buildConfidence({
    hasIssuer: Boolean(issuerHint),
    hasLast4: last4Signals.length > 0,
    hasCardContext,
    hasSubjectStrongSignal,
    issuerFoundInSender,
  });
  if (productHint) reasonsBase.push('product_hint_present');

  const hasVariantOnlyCandidate = Boolean(productHint) && last4Signals.length === 0;

  if (!issuerHint || (!hasVariantOnlyCandidate && last4Signals.length === 0) || !hasCardContext) {
    return {
      candidates: [],
      invalidCandidates: [
        createInvalidCandidate({
          sourceEventId: input.sourceEventId,
          issuerHint,
          last4Digits: last4Signals[0]?.last4 ?? null,
          confidence,
          reasonCodes: [
            ...reasonsBase,
            ...(issuerHint ? [] : ['issuer_missing']),
            ...(last4Signals.length > 0 || hasVariantOnlyCandidate ? [] : ['last4_missing']),
            ...(hasCardContext ? [] : ['card_context_missing']),
          ],
          networkHint,
          productHint,
        }),
      ],
    };
  }

  const candidates = last4Signals.length > 0
    ? last4Signals.map((signal) => ({
      sourceEventId: input.sourceEventId,
      issuerHint,
      last4Digits: signal.last4,
      confidence,
      reasonCodes: [...reasonsBase, signal.reason, ...(issuerFoundInSender ? ['issuer_from_sender'] : ['issuer_from_content'])],
      networkHint,
      productHint,
    }))
    : [
      {
        sourceEventId: input.sourceEventId,
        issuerHint,
        last4Digits: null,
        confidence,
        reasonCodes: [
          ...reasonsBase,
          'variant_hint_without_last4',
          ...(issuerFoundInSender ? ['issuer_from_sender'] : ['issuer_from_content']),
        ],
        networkHint,
        productHint,
      },
    ];

  return {
    candidates,
    invalidCandidates: [],
  };
}
