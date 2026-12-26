import { buildLocationSuggestionOpsHealthReport } from '@/hooks/locationSuggestionOpsHealth';
import type { LocationSuggestionRankingResult } from '@/hooks/locationSuggestionPolicy';

function result(overrides?: Partial<LocationSuggestionRankingResult>): LocationSuggestionRankingResult {
  return {
    suggestions: [{ id: 1, name: 'Swiggy' } as any, { id: 2, name: 'Blinkit' } as any],
    ranked: [
      { merchantId: 1, merchantName: 'Swiggy', score: 120, reasons: ['priority_category_1', 'has_default_channel'] },
      { merchantId: 2, merchantName: 'Blinkit', score: 90, reasons: ['priority_category_2', 'multi_channel'] },
    ],
    usedFallback: false,
    ...overrides,
  };
}

describe('hooks/locationSuggestionOpsHealth', () => {
  it('passes for healthy ranking outputs', () => {
    const report = buildLocationSuggestionOpsHealthReport([result(), result()]);
    expect(report.status).toBe('pass');
    expect(report.averageSuggestionCount).toBe(2);
  });

  it('warns/fails for fallback-heavy empty results', () => {
    const report = buildLocationSuggestionOpsHealthReport([
      result({ suggestions: [], ranked: [], usedFallback: true }),
      result({ suggestions: [], ranked: [], usedFallback: true }),
      result({ suggestions: [{ id: 3, name: 'Uber' } as any], ranked: [{ merchantId: 3, merchantName: 'Uber', score: 30, reasons: ['fallback_category'] }], usedFallback: true }),
    ], { fallbackWarnAbove: 0.5, emptyFailAbove: 0.5 });
    expect(report.status).toBe('fail');
    expect(report.issues.join(' ')).toContain('empty-result rate is high');
  });
});

