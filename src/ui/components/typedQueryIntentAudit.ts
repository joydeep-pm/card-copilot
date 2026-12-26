import { parseMerchantSearchIntent } from '@/ui/components/merchantSearchIntent';

export interface TypedQueryIntentAuditEntry {
  rawQuery: string;
  merchantQuery: string;
  amount: number | null;
  channel: string | null;
  quality: 'empty' | 'merchant_missing' | 'merchant_only' | 'merchant_plus_signal';
  reasonCodes: string[];
}

export interface TypedQueryIntentAuditReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  sampleCount: number;
  counts: {
    empty: number;
    merchantMissing: number;
    merchantOnly: number;
    merchantPlusSignal: number;
  };
  shares: {
    merchantMissing: number;
    merchantPlusSignal: number;
    amountDetected: number;
    channelDetected: number;
  };
  topMerchantMissingPatterns: { pattern: string; count: number }[];
  issues: { severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
  sampleAudit: TypedQueryIntentAuditEntry[];
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function safeShare(count: number, total: number): number {
  if (total <= 0) return 0;
  return round2(count / total);
}

function fingerprintMerchantMissing(rawQuery: string): string {
  const normalized = rawQuery
    .toLowerCase()
    .replace(/[0-9]+/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized || '(empty)';
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildTypedQueryIntentAuditReport(
  queries: string[],
  options?: { merchantMissingWarnAbove?: number; merchantMissingFailAbove?: number; sampleLimit?: number; now?: Date }
): TypedQueryIntentAuditReport {
  const now = options?.now ?? new Date();
  const merchantMissingWarnAbove = Math.max(0, Math.min(options?.merchantMissingWarnAbove ?? 0.2, 1));
  const merchantMissingFailAbove = Math.max(merchantMissingWarnAbove, Math.min(options?.merchantMissingFailAbove ?? 0.5, 1));
  const sampleLimit = Math.max(1, Math.min(options?.sampleLimit ?? 50, 200));

  const entries: TypedQueryIntentAuditEntry[] = [];
  const merchantMissingCounts = new Map<string, number>();
  let amountDetected = 0;
  let channelDetected = 0;
  let empty = 0;
  let merchantMissing = 0;
  let merchantOnly = 0;
  let merchantPlusSignal = 0;

  for (const query of queries) {
    const parsed = parseMerchantSearchIntent(query);
    const reasonCodes: string[] = [];
    let quality: TypedQueryIntentAuditEntry['quality'];

    if (!parsed.rawQuery.trim()) {
      quality = 'empty';
      reasonCodes.push('empty_query');
      empty += 1;
    } else if (!parsed.merchantQuery || parsed.merchantQuery.trim().length < 2) {
      quality = 'merchant_missing';
      reasonCodes.push('merchant_missing');
      merchantMissing += 1;
      const key = fingerprintMerchantMissing(parsed.rawQuery);
      merchantMissingCounts.set(key, (merchantMissingCounts.get(key) ?? 0) + 1);
    } else if (parsed.amount != null || parsed.channel != null) {
      quality = 'merchant_plus_signal';
      reasonCodes.push('merchant_present');
      merchantPlusSignal += 1;
    } else {
      quality = 'merchant_only';
      reasonCodes.push('merchant_present');
      merchantOnly += 1;
    }

    if (parsed.amount != null) {
      amountDetected += 1;
      reasonCodes.push('has_amount');
    }
    if (parsed.channel != null) {
      channelDetected += 1;
      reasonCodes.push('has_channel');
    }

    if (entries.length < sampleLimit) {
      entries.push({
        rawQuery: parsed.rawQuery,
        merchantQuery: parsed.merchantQuery,
        amount: parsed.amount,
        channel: parsed.channel,
        quality,
        reasonCodes,
      });
    }
  }

  const sampleCount = queries.length;
  const merchantMissingShare = safeShare(merchantMissing, sampleCount);
  const merchantPlusSignalShare = safeShare(merchantPlusSignal, sampleCount);
  const amountShare = safeShare(amountDetected, sampleCount);
  const channelShare = safeShare(channelDetected, sampleCount);

  const issues: TypedQueryIntentAuditReport['issues'] = [];
  if (sampleCount === 0) {
    issues.push({ severity: 'warning', message: 'Typed-query audit received no samples.' });
  }
  if (merchantMissingShare >= merchantMissingFailAbove) {
    issues.push({ severity: 'error', message: `Merchant-missing queries are too high (${Math.round(merchantMissingShare * 100)}%).` });
  } else if (merchantMissingShare >= merchantMissingWarnAbove) {
    issues.push({ severity: 'warning', message: `Merchant-missing queries are elevated (${Math.round(merchantMissingShare * 100)}%).` });
  }
  if (sampleCount >= 10 && merchantPlusSignalShare < 0.25) {
    issues.push({ severity: 'warning', message: 'Low typed-query structured-signal share (amount/channel rarely parsed).' });
  }

  const status: TypedQueryIntentAuditReport['status'] =
    issues.some((i) => i.severity === 'error') ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  const topMerchantMissingPatterns = [...merchantMissingCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([pattern, count]) => ({ pattern, count }));

  const recommendedActions = unique([
    ...(sampleCount === 0 ? ['Collect typed-query samples from Search input telemetry before parser tuning.'] : []),
    ...(merchantMissingShare >= merchantMissingWarnAbove ? ['Improve typed-query parsing hints/UX for missing merchant names (helper copy + examples).'] : []),
    ...(merchantPlusSignalShare < 0.25 && sampleCount >= 10 ? ['Add more typed-query examples/tests for amount and channel extraction.'] : []),
  ]);

  return {
    generatedAt: now.toISOString(),
    status,
    sampleCount,
    counts: { empty, merchantMissing, merchantOnly, merchantPlusSignal },
    shares: {
      merchantMissing: merchantMissingShare,
      merchantPlusSignal: merchantPlusSignalShare,
      amountDetected: amountShare,
      channelDetected: channelShare,
    },
    topMerchantMissingPatterns,
    issues,
    recommendedActions,
    sampleAudit: entries,
  };
}
