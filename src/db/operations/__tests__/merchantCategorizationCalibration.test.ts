import { buildMerchantCategorizationCalibrationReport, type MerchantCategorizationCalibrationSample } from '@/db/operations/merchantCategorizationCalibration';

function sample(overrides: Partial<MerchantCategorizationCalibrationSample>): MerchantCategorizationCalibrationSample {
  return {
    merchantLabel: 'Swiggy',
    predictedCategory: 'dining',
    expectedCategory: 'dining',
    confidence: 0.92,
    method: 'exact_name',
    categorySource: 'merchant_db',
    ...overrides,
  };
}

describe('merchantCategorizationCalibration', () => {
  it('summarizes accuracy by method/source and confidence buckets', () => {
    const report = buildMerchantCategorizationCalibrationReport([
      sample({ merchantLabel: 'Swiggy', method: 'exact_name', confidence: 0.99 }),
      sample({ merchantLabel: 'Amazon', predictedCategory: 'online-shopping', expectedCategory: 'online-shopping', method: 'exact_alias', confidence: 0.95 }),
      sample({ merchantLabel: 'Utility bill', predictedCategory: 'fuel', expectedCategory: 'utilities', method: 'keyword', categorySource: 'keyword', confidence: 0.6 }),
      sample({ merchantLabel: 'Mystery', predictedCategory: 'online-shopping', expectedCategory: 'travel-hotels', method: 'fallback', categorySource: 'fallback', confidence: 0.25 }),
    ]);

    expect(report.samples).toBe(4);
    expect(report.correct).toBe(2);
    expect(report.overallAccuracy).toBe(0.5);
    expect(report.byMethod.exact_name.accuracy).toBe(1);
    expect(report.bySource.merchant_db.accuracy).toBe(1);
    expect(report.fallbackShare).toBe(0.25);
    expect(report.confidenceBuckets.find((b) => b.bucket === 'high')?.samples).toBe(2);
    expect(report.topMismatches[0].merchantLabel).toBe('Utility bill');
    expect(report.status).toBe('fail');
  });

  it('returns pass when sample set is strong and fallback usage is low', () => {
    const report = buildMerchantCategorizationCalibrationReport([
      sample({ merchantLabel: 'Swiggy' }),
      sample({ merchantLabel: 'Instamart', predictedCategory: 'groceries', expectedCategory: 'groceries', method: 'keyword', categorySource: 'keyword', confidence: 0.82 }),
      sample({ merchantLabel: 'Amazon', predictedCategory: 'online-shopping', expectedCategory: 'online-shopping', method: 'fuzzy', categorySource: 'merchant_db', confidence: 0.84 }),
      sample({ merchantLabel: 'Airtel', predictedCategory: 'telecom', expectedCategory: 'telecom', method: 'mcc', categorySource: 'mcc', confidence: 0.9 }),
    ], { overallWarnBelow: 0.7 });

    expect(report.status).toBe('pass');
    expect(report.issues).toHaveLength(0);
  });
});
