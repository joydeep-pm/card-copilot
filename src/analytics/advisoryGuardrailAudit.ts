import type { AnalyticsEvent } from '@/analytics/events';

export interface AdvisoryGuardrailAuditReport {
  totalBlocked: number;
  byScheme: Record<string, number>;
  bySurface: Record<string, number>;
  byReason: Record<string, number>;
  unsafeSchemes: string[];
  missingPayloadDetails: number;
  repeatOffenders: { scheme: string; count: number }[];
  status: 'pass' | 'warn' | 'fail';
  issues: string[];
}

function parseString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function extractScheme(payload: Record<string, unknown>): string {
  const explicit =
    parseString(payload.scheme) ??
    parseString(payload.targetScheme) ??
    parseString(payload.blockedScheme) ??
    parseString(payload.actionScheme);
  if (explicit) return explicit.toLowerCase();

  const url = parseString(payload.url) ?? parseString(payload.href) ?? parseString(payload.targetUrl);
  if (url && url.includes(':')) {
    return url.split(':', 1)[0].toLowerCase();
  }
  return 'unknown';
}

const CRITICAL_SCHEMES = new Set(['upi', 'intent', 'tel', 'sms', 'bankapp', 'paytmmp']);

function increment(record: Record<string, number>, key: string) {
  record[key] = (record[key] ?? 0) + 1;
}

export function buildAdvisoryGuardrailAuditReport(
  events: AnalyticsEvent[],
  options?: { repeatOffenderThreshold?: number; criticalSchemeFailThreshold?: number }
): AdvisoryGuardrailAuditReport {
  const repeatOffenderThreshold = Math.max(2, options?.repeatOffenderThreshold ?? 3);
  const criticalSchemeFailThreshold = Math.max(2, options?.criticalSchemeFailThreshold ?? 5);

  const byScheme: Record<string, number> = {};
  const bySurface: Record<string, number> = {};
  const byReason: Record<string, number> = {};
  let missingPayloadDetails = 0;

  const blocked = events.filter((event) => event.name === 'advisory_guardrail_blocked');
  for (const event of blocked) {
    const payload = event.payload ?? {};
    const scheme = extractScheme(payload);
    const surface =
      parseString(payload.surface) ??
      parseString(payload.context) ??
      parseString(payload.source) ??
      'unknown';
    const reason =
      parseString(payload.reason) ??
      parseString(payload.violation) ??
      parseString(payload.blockReason) ??
      'unknown';

    increment(byScheme, scheme);
    increment(bySurface, surface);
    increment(byReason, reason);

    if (scheme === 'unknown' || surface === 'unknown' || reason === 'unknown') {
      missingPayloadDetails += 1;
    }
  }

  const repeatOffenders = Object.entries(byScheme)
    .filter(([, count]) => count >= repeatOffenderThreshold)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([scheme, count]) => ({ scheme, count }));

  const unsafeSchemes = Object.keys(byScheme)
    .filter((scheme) => CRITICAL_SCHEMES.has(scheme))
    .sort();

  const issues: string[] = [];
  const criticalSchemeBlocks = unsafeSchemes.reduce((sum, scheme) => sum + (byScheme[scheme] ?? 0), 0);
  if (criticalSchemeBlocks >= criticalSchemeFailThreshold) {
    issues.push(`High volume of blocked transaction-initiation schemes (${criticalSchemeBlocks} events).`);
  } else if (criticalSchemeBlocks > 0) {
    issues.push(`Blocked transaction-initiation schemes detected (${criticalSchemeBlocks} events).`);
  }
  if (missingPayloadDetails > 0) {
    issues.push(`Guardrail block analytics missing scheme/surface/reason details in ${missingPayloadDetails} event(s).`);
  }
  if (repeatOffenders.length > 0) {
    issues.push(`Repeated guardrail block schemes observed: ${repeatOffenders.map((x) => `${x.scheme} (${x.count})`).join(', ')}.`);
  }

  const status: AdvisoryGuardrailAuditReport['status'] =
    issues.some((issue) => issue.startsWith('High volume')) ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    totalBlocked: blocked.length,
    byScheme,
    bySurface,
    byReason,
    unsafeSchemes,
    missingPayloadDetails,
    repeatOffenders,
    status,
    issues,
  };
}
