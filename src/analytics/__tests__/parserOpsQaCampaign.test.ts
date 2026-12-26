import { buildParserOpsQaCampaign } from '@/analytics/parserOpsQaCampaign';

describe('buildParserOpsQaCampaign', () => {
  it('includes OCR artifact when runbook references OCR focus', () => {
    const report = buildParserOpsQaCampaign({
      gate: { status: 'warn', decision: 'advance_with_caution', issues: [], recommendedActions: ['Review'], checks: {} as any, generatedAt: '' },
      runbook: { rolloutTrack: 'parser_limited', qaFocusAreas: ['OCR backlog immediate/next batch readiness'], stopConditions: [], actionItems: ['A'], generatedAt: '' },
    } as any);
    expect(report.evidenceChecklist).toContain('ocr-backlog-plan.json');
    expect(report.urgency).toBe('medium');
  });
});
