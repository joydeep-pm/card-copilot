import { buildShareIntentIntakeAuditReport } from '@/ui/components/shareIntentIntakeAudit';
import type { ShareIntentAssessment } from '@/ui/components/shareIntentPolicy';

function share(overrides?: Partial<ShareIntentAssessment>): ShareIntentAssessment {
  return {
    sourceText: 'Swiggy order INR 1000',
    parsedIntent: { merchantQuery: 'swiggy', amount: 1000, channel: null, originalInput: 'Swiggy order INR 1000' },
    merchantHint: null,
    quality: 'medium',
    reasonCodes: ['merchant_query_parsed', 'has_amount'],
    prefillQuery: 'swiggy',
    ...overrides,
  } as ShareIntentAssessment;
}

describe('ui/components/shareIntentIntakeAudit', () => {
  it('passes for healthy share-intent quality mix', () => {
    const report = buildShareIntentIntakeAuditReport([
      share({ quality: 'high', reasonCodes: ['merchant_alias_match'] }),
      share({ quality: 'medium' }),
      share({ quality: 'low', reasonCodes: ['no_merchant_signal'] }),
    ]);
    expect(report.status).toBe('pass');
    expect(report.qualityCounts.high).toBe(1);
  });

  it('fails when rejection rate is high', () => {
    const report = buildShareIntentIntakeAuditReport([
      share({ quality: 'reject', reasonCodes: ['otp_like_noise'] }),
      share({ quality: 'reject', reasonCodes: ['too_short'] }),
      share({ quality: 'reject', reasonCodes: ['otp_like_noise'] }),
      share({ quality: 'low', reasonCodes: ['no_merchant_signal'] }),
    ], { rejectWarnAbove: 0.25, rejectFailAbove: 0.5 });
    expect(report.status).toBe('fail');
    expect(report.issues.join(' ')).toContain('rejection rate is high');
  });
});

