export type AdvisoryGuardrailReason =
  | 'transaction_initiation_scheme'
  | 'unsupported_deep_link'
  | 'missing_share_payload';

export interface AdvisoryGuardrailDecision {
  allowed: boolean;
  reason: AdvisoryGuardrailReason | null;
  normalizedScheme: string | null;
}

const BLOCKED_SCHEMES = new Set([
  'upi',
  'intent',
  'tez',
  'gpay',
  'phonepe',
  'paytmmp',
  'bhim',
]);

const ALLOWED_APP_SCHEMES = new Set([
  'cardcopilot',
  'exp',
  'https',
  'http',
]);

function extractScheme(url: string): string | null {
  const match = url.trim().match(/^([a-zA-Z][a-zA-Z0-9+\-.]*):/);
  if (!match) return null;
  return match[1].toLowerCase();
}

export function assessInboundUrlForAdvisoryMode(url: string): AdvisoryGuardrailDecision {
  const scheme = extractScheme(url);
  if (!scheme) {
    return { allowed: false, reason: 'unsupported_deep_link', normalizedScheme: null };
  }
  if (BLOCKED_SCHEMES.has(scheme)) {
    return { allowed: false, reason: 'transaction_initiation_scheme', normalizedScheme: scheme };
  }
  if (!ALLOWED_APP_SCHEMES.has(scheme)) {
    return { allowed: false, reason: 'unsupported_deep_link', normalizedScheme: scheme };
  }
  return { allowed: true, reason: null, normalizedScheme: scheme };
}

