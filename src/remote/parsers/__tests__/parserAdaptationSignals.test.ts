import { buildParserAdaptationCandidatesFromEvents } from '@/remote/parsers/parserAdaptationSignals';

describe('parserAdaptationSignals', () => {
  it('aggregates review outcomes into ranked candidates', () => {
    const candidates = buildParserAdaptationCandidatesFromEvents([
      {
        id: 1,
        source: 'gmail',
        parseStatus: 'ambiguous',
        merchantLabel: 'Swiggy',
        parsedPayload: { eventKind: 'transaction' },
        parseNotes: 'merchant uncertain',
        metadata: { reviewLastAction: 'edit' },
      },
      {
        id: 2,
        source: 'gmail',
        parseStatus: 'failed',
        merchantLabel: 'Swiggy',
        parsedPayload: { eventKind: 'transaction' },
        parseNotes: 'merchant uncertain',
        metadata: { reviewLastAction: 'reject' },
      },
    ]);

    expect(candidates.length).toBe(1);
    expect(candidates[0].merchantKey).toBe('swiggy');
    expect(candidates[0].totalReviewed).toBe(2);
    expect(candidates[0].suggestedWorkflowAction).toBe('improve_parser');
  });
});

