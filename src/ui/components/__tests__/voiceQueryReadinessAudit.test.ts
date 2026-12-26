import { buildVoiceQueryReadinessAuditReport } from '@/ui/components/voiceQueryReadinessAudit';
import type { VoiceQueryDraftAssessment } from '@/ui/components/voiceQueryPolicy';

function voice(overrides?: Partial<VoiceQueryDraftAssessment>): VoiceQueryDraftAssessment {
  return {
    rawInput: 'best card for swiggy 1000 online please',
    normalizedInput: 'swiggy 1000 online',
    suggestedQuery: 'swiggy 1000 online',
    readiness: 'ready',
    parsedIntent: { merchantQuery: 'swiggy', amount: 1000, channel: 'online', originalInput: 'swiggy 1000 online' },
    reasons: ['has_amount', 'has_channel', 'normalized_voice_filler'],
    ...overrides,
  } as VoiceQueryDraftAssessment;
}

describe('ui/components/voiceQueryReadinessAudit', () => {
  it('summarizes healthy voice readiness inputs', () => {
    const report = buildVoiceQueryReadinessAuditReport([voice(), voice({ rawInput: 'swiggy', normalizedInput: 'swiggy', reasons: [] })]);
    expect(report.status).toBe('pass');
    expect(report.readinessCounts.ready).toBe(2);
    expect(report.normalizedShare).toBe(0.5);
  });

  it('warns/fails when merchant missing dominates', () => {
    const report = buildVoiceQueryReadinessAuditReport([
      voice({ readiness: 'merchant_missing', parsedIntent: { rawQuery: '', merchantQuery: '', amount: null, channel: null }, reasons: ['merchant_missing'] }),
      voice({ readiness: 'merchant_missing', parsedIntent: { rawQuery: '', merchantQuery: '', amount: 500, channel: null }, reasons: ['merchant_missing', 'has_amount'] }),
      voice({ readiness: 'merchant_missing', parsedIntent: { rawQuery: '', merchantQuery: '', amount: null, channel: 'upi' }, reasons: ['merchant_missing', 'has_channel'] }),
    ], { merchantMissingWarnAbove: 0.3, merchantMissingFailAbove: 0.6 });
    expect(report.status).toBe('fail');
    expect(report.issues.join(' ')).toContain('merchant-missing');
  });
});
