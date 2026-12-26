import { buildParserOpsRolloutRunbook } from '@/analytics/parserOpsRolloutRunbook';

describe('buildParserOpsRolloutRunbook', () => {
  it('produces limited rollout runbook for warning parser gate', () => {
    const report = buildParserOpsRolloutRunbook({
      parserOpsGate: { status: 'warn', decision: 'advance_with_caution', issues: [], recommendedActions: ['Review'], checks: {} as any, generatedAt: '' },
      attachmentOcrProgram: {
        status: 'warn',
        totals: {} as any,
        queueMix: {} as any,
        batchPressure: {
          immediateFillPct: 10,
          nextFillPct: 20,
          backlogSharePct: 70,
          level: 'congested',
        },
        issues: ['Backlog'],
        recommendedActions: ['Run OCR'],
        generatedAt: '',
      },
    } as any);
    expect(report.rolloutTrack).toBe('parser_limited');
    expect(report.qaFocusAreas.some((x) => x.toLowerCase().includes('ocr'))).toBe(true);
    expect(report.actionItems.some((x) => x.toLowerCase().includes('caps'))).toBe(true);
  });
});
