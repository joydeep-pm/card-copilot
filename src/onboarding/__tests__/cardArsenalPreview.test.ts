import { buildOnboardingCardArsenalPreview } from '@/onboarding/cardArsenalPreview';

describe('onboarding/cardArsenalPreview', () => {
  it('builds preview cards from wallet cards with deterministic labels', () => {
    const result = buildOnboardingCardArsenalPreview([
      { id: 11, displayName: 'Axis Atlas', issuer: 'Axis', network: 'Visa' },
      { id: 12, cardName: 'Regalia Gold', issuer: 'HDFC', network: 'Visa' },
    ]);

    expect(result).toHaveLength(3);
    expect(result[0]).toMatchObject({ id: '11', title: 'Axis Atlas', subtitle: 'Axis • Visa', tint: 'primary' });
    expect(result[1]).toMatchObject({ id: '12', title: 'Regalia Gold', subtitle: 'HDFC • Visa', tint: 'coral' });
    expect(result[2].id).toContain('placeholder');
  });

  it('returns placeholders when no user cards are present', () => {
    const result = buildOnboardingCardArsenalPreview([]);
    expect(result).toHaveLength(3);
    expect(result.every((card) => card.id.includes('placeholder'))).toBe(true);
  });
});
