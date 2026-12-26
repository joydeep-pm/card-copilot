import { buildPostTransactionFeedbackSubtitle } from '@/experiments/postTransactionFeedbackCopy';

describe('experiments/postTransactionFeedbackCopy', () => {
  it('builds compact default subtitle', () => {
    const subtitle = buildPostTransactionFeedbackSubtitle({
      variant: 'compact',
      cardName: 'Atlas',
      estimatedCashValue: 126.2,
    });

    expect(subtitle).toBe('Use Atlas next time · saves ~₹126');
  });

  it('builds delta-first subtitle for treatment variant', () => {
    const subtitle = buildPostTransactionFeedbackSubtitle({
      variant: 'delta_first',
      cardName: 'Infinia',
      estimatedCashValue: 341,
    });

    expect(subtitle).toBe('Save ~₹341 next time with Infinia.');
  });

  it('returns no-card fallback copy', () => {
    const subtitle = buildPostTransactionFeedbackSubtitle({
      variant: 'delta_first',
      hasNoCards: true,
    });

    expect(subtitle).toContain('Add a card');
  });
});
