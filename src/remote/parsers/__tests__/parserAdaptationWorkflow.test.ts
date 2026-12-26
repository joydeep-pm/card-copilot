import { buildParserAdaptationPlan } from '@/remote/parsers/parserAdaptationWorkflow';
import type { ParserAdaptationCandidate } from '@/remote/parsers/parserAdaptationSignals';

function makeCandidate(overrides: Partial<ParserAdaptationCandidate>): ParserAdaptationCandidate {
  return {
    key: 'gmail|swiggy|transaction',
    merchantKey: 'swiggy',
    merchantLabel: 'Swiggy',
    source: 'gmail',
    eventKind: 'transaction',
    totalReviewed: 4,
    accepted: 1,
    edited: 2,
    rejected: 0,
    ambiguousSeen: 2,
    failedSeen: 0,
    recentExamples: [1, 2, 3],
    commonParseNotes: ['merchant uncertain'],
    suggestedWorkflowAction: 'review_rule',
    score: 9,
    ...overrides,
  };
}

describe('parserAdaptationWorkflow', () => {
  it('generates merchant alias expansion plan when merchant uncertainty repeats', () => {
    const plan = buildParserAdaptationPlan([
      makeCandidate({ commonParseNotes: ['merchant uncertain', 'brand alias mismatch'] }),
    ]);

    expect(plan.length).toBe(1);
    expect(plan[0].action).toBe('merchant_alias_expansion');
    expect(plan[0].patchTemplate).toMatchObject({
      type: 'merchant_alias_expansion',
      merchantKey: 'swiggy',
    });
    expect(plan[0].priority).toBe('medium');
  });

  it('prioritizes parser pattern review for repeated failures/rejections', () => {
    const plan = buildParserAdaptationPlan([
      makeCandidate({
        key: 'sms|instamart|unknown',
        merchantKey: 'instamart',
        merchantLabel: 'Instamart',
        source: 'sms',
        eventKind: 'unknown',
        failedSeen: 3,
        rejected: 2,
        score: 18,
        commonParseNotes: ['unexpected parse structure'],
        suggestedWorkflowAction: 'improve_parser',
      }),
    ]);

    expect(plan[0].action).toBe('parser_pattern_review');
    expect(plan[0].priority).toBe('high');
    expect(plan[0].confidence).toBeGreaterThan(0.5);
  });

  it('returns observe-only for weak signals', () => {
    const plan = buildParserAdaptationPlan([
      makeCandidate({
        totalReviewed: 1,
        accepted: 1,
        edited: 0,
        ambiguousSeen: 0,
        failedSeen: 0,
        rejected: 0,
        score: 2,
        commonParseNotes: [],
        suggestedWorkflowAction: 'watch',
      }),
    ]);

    expect(plan[0].action).toBe('observe_only');
    expect(plan[0].priority).toBe('low');
    expect(plan[0].patchTemplate).toBeNull();
  });
});

