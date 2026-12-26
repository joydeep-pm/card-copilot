import { buildParserAdaptationWorkflowTrendReport } from '@/remote/parsers/parserAdaptationWorkflowTrend';
import type { ParserAdaptationPlanItem } from '@/remote/parsers/parserAdaptationWorkflow';

function item(overrides: Partial<ParserAdaptationPlanItem>): ParserAdaptationPlanItem {
  return {
    id: 'x',
    candidateKey: 'c1',
    merchantKey: 'swiggy',
    merchantLabel: 'Swiggy',
    source: 'gmail',
    eventKind: 'transaction',
    action: 'parser_pattern_review',
    priority: 'medium',
    score: 5,
    confidence: 0.6,
    rationale: 'x',
    sampleEventIds: [1],
    patchTemplate: null,
    ...overrides,
  };
}

describe('remote/parsers/parserAdaptationWorkflowTrend', () => {
  it('flags high-priority spike and confidence drop regressions', () => {
    const baseline = [item({ id: 'b1', priority: 'medium', confidence: 0.85 }), item({ id: 'b2', action: 'observe_only', confidence: 0.8 })];
    const latest = [
      item({ id: 'l1', priority: 'high', confidence: 0.4 }),
      item({ id: 'l2', priority: 'high', confidence: 0.45 }),
      item({ id: 'l3', priority: 'high', confidence: 0.5 }),
      item({ id: 'l4', priority: 'high', confidence: 0.35 }),
      item({ id: 'l5', priority: 'medium', action: 'observe_only', confidence: 0.2 }),
      item({ id: 'l6', priority: 'low', action: 'observe_only', confidence: 0.2 }),
    ];
    const trend = buildParserAdaptationWorkflowTrendReport(
      [
        { timestamp: 1, items: baseline },
        { timestamp: 2, items: latest },
      ],
      { highPriorityWarnDelta: 2, confidenceDropWarn: 0.1 }
    );

    expect(trend.status).toBe('fail');
    expect(trend.issues.map((x) => x.key)).toEqual(expect.arrayContaining(['high_priority_spike', 'confidence_drop']));
  });

  it('returns pass for empty snapshots', () => {
    expect(buildParserAdaptationWorkflowTrendReport([]).status).toBe('pass');
  });
});

