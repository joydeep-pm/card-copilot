import type { ParserAdaptationPlanItem } from '@/remote/parsers/parserAdaptationWorkflow';
import { buildParserAdaptationActivationPlan } from '@/remote/parsers/parserAdaptationActivation';

function item(overrides: Partial<ParserAdaptationPlanItem> = {}): ParserAdaptationPlanItem {
  return {
    id: 'gmail|swiggy|transaction|parser_pattern_review',
    candidateKey: 'swiggy:gmail:transaction',
    merchantKey: 'swiggy',
    merchantLabel: 'Swiggy',
    source: 'gmail',
    eventKind: 'transaction',
    action: 'parser_pattern_review',
    priority: 'high',
    score: 12,
    confidence: 0.78,
    rationale: 'needs review',
    sampleEventIds: [1, 2, 3],
    patchTemplate: { type: 'parser_pattern_review' },
    ...overrides,
  };
}

describe('remote/parsers/parserAdaptationActivation', () => {
  it('activates high-confidence items and defers observe-only/low-confidence items', () => {
    const plan = buildParserAdaptationActivationPlan([
      item(),
      item({ id: 'observe', action: 'observe_only', priority: 'low', confidence: 0.9 }),
      item({ id: 'low', confidence: 0.3, priority: 'medium' }),
      item({ id: 'medium', priority: 'medium', confidence: 0.55 }),
    ], { minConfidence: 0.45 });

    expect(plan.status).toBe('ready');
    expect(plan.activations.map((x) => x.planItemId)).toEqual(expect.arrayContaining(['gmail|swiggy|transaction|parser_pattern_review', 'medium']));
    expect(plan.activations.find((x) => x.planItemId === 'gmail|swiggy|transaction|parser_pattern_review')?.queue).toBe('immediate');
    expect(plan.deferred).toEqual(expect.arrayContaining([
      { planItemId: 'observe', reason: 'observe_only' },
      { planItemId: 'low', reason: 'low_confidence' },
    ]));
  });

  it('returns idle when nothing meets thresholds', () => {
    const plan = buildParserAdaptationActivationPlan([
      item({ id: 'o1', action: 'observe_only' }),
      item({ id: 'l1', confidence: 0.2 }),
    ], { minConfidence: 0.5 });

    expect(plan.status).toBe('idle');
    expect(plan.activations).toHaveLength(0);
    expect(plan.notes[0]).toMatch(/No adaptation plan items met activation thresholds/i);
  });
});

