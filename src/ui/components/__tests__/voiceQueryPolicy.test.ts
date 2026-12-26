import { assessVoiceQueryDraft, normalizeVoiceQueryDraft } from '@/ui/components/voiceQueryPolicy';

describe('voiceQueryPolicy', () => {
  it('removes common voice filler prefixes/suffixes', () => {
    expect(normalizeVoiceQueryDraft('show me best card for swiggy 1000 upi please')).toBe('swiggy 1000 upi');
  });

  it('returns merchant_missing when only amount/channel are present', () => {
    const assessment = assessVoiceQueryDraft('₹500 upi');
    expect(assessment.readiness).toBe('merchant_missing');
    expect(assessment.reasons).toContain('merchant_missing');
    expect(assessment.reasons).toContain('has_amount');
    expect(assessment.reasons).toContain('has_channel');
  });

  it('returns ready with parsed amount and channel when merchant is present', () => {
    const assessment = assessVoiceQueryDraft('which card should i use for instamart 1.5k in app');
    expect(assessment.readiness).toBe('ready');
    expect(assessment.suggestedQuery).toBe('instamart 1.5k in app');
    expect(assessment.parsedIntent.merchantQuery).toBe('instamart');
    expect(assessment.parsedIntent.amount).toBe(1500);
    expect(assessment.parsedIntent.channel).toBe('app');
  });
});

