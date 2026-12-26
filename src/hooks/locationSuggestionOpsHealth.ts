import type { LocationSuggestionRankingResult } from '@/hooks/locationSuggestionPolicy';

export interface LocationSuggestionOpsHealthReport {
  generatedAt: string;
  totalRequests: number;
  fallbackShare: number;
  averageSuggestionCount: number;
  emptyResultShare: number;
  topRankingReasons: { reason: string; count: number }[];
  status: 'pass' | 'warn' | 'fail';
  issues: string[];
}

function pct(value: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((value / total) * 100) / 100;
}

export function buildLocationSuggestionOpsHealthReport(
  results: LocationSuggestionRankingResult[],
  options?: { now?: Date; topReasonLimit?: number; fallbackWarnAbove?: number; emptyFailAbove?: number }
): LocationSuggestionOpsHealthReport {
  const now = options?.now ?? new Date();
  const topReasonLimit = Math.max(1, Math.min(options?.topReasonLimit ?? 8, 20));
  const fallbackWarnAbove = Math.max(0, Math.min(1, options?.fallbackWarnAbove ?? 0.5));
  const emptyFailAbove = Math.max(0, Math.min(1, options?.emptyFailAbove ?? 0.6));

  let fallbackCount = 0;
  let emptyCount = 0;
  let suggestionTotal = 0;
  const reasonCounts: Record<string, number> = {};

  for (const result of results) {
    if (result.usedFallback) fallbackCount += 1;
    if (result.suggestions.length === 0) emptyCount += 1;
    suggestionTotal += result.suggestions.length;
    for (const ranked of result.ranked) {
      for (const reason of ranked.reasons) {
        reasonCounts[reason] = (reasonCounts[reason] ?? 0) + 1;
      }
    }
  }

  const fallbackShare = pct(fallbackCount, results.length);
  const emptyResultShare = pct(emptyCount, results.length);
  const averageSuggestionCount = results.length === 0 ? 0 : Math.round((suggestionTotal / results.length) * 100) / 100;
  const issues: string[] = [];

  if (results.length === 0) issues.push('No location suggestion ranking results available.');
  if (fallbackShare > fallbackWarnAbove) issues.push(`Location suggestions use fallback ranking too often (${Math.round(fallbackShare * 100)}%).`);
  if (emptyResultShare > emptyFailAbove) issues.push(`Location suggestion empty-result rate is high (${Math.round(emptyResultShare * 100)}%).`);

  const status: LocationSuggestionOpsHealthReport['status'] =
    issues.some((x) => x.includes('empty-result rate is high')) ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    generatedAt: now.toISOString(),
    totalRequests: results.length,
    fallbackShare,
    averageSuggestionCount,
    emptyResultShare,
    topRankingReasons: Object.entries(reasonCounts)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, topReasonLimit)
      .map(([reason, count]) => ({ reason, count })),
    status,
    issues,
  };
}

