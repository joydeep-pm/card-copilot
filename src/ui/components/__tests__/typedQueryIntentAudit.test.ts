import { buildTypedQueryIntentAuditReport } from '@/ui/components/typedQueryIntentAudit';

describe('ui/components/typedQueryIntentAudit', () => {
  it('passes for healthy mixed typed queries', () => {
    const report = buildTypedQueryIntentAuditReport([
      'swiggy 1000 online',
      'amazon pay 500 upi',
      'zomato',
      'zepto 2500',
      'uber app 300',
    ]);
    expect(report.status).toBe('pass');
    expect(report.counts.merchantPlusSignal).toBeGreaterThan(0);
  });

  it('fails when merchant-missing dominates', () => {
    const report = buildTypedQueryIntentAuditReport([
      '',
      '1000 online',
      '₹500',
      'upi',
      '2000 pos',
      '100',
    ], { merchantMissingWarnAbove: 0.2, merchantMissingFailAbove: 0.5 });
    expect(report.status).toBe('fail');
    expect(report.issues.map((issue) => issue.message).join(' ')).toContain('Merchant-missing');
  });
});
