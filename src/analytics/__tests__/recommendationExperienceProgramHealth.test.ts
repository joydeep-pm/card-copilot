import { buildRecommendationExperienceProgramHealthReport } from '@/analytics/recommendationExperienceProgramHealth';

describe('buildRecommendationExperienceProgramHealthReport', () => {
  it('promotes when all recommendation experience reports are healthy', () => {
    const report = buildRecommendationExperienceProgramHealthReport({
      recommendationModel: { status: 'pass', decision: 'promote', checks: {} as any, issues: [], recommendedActions: [], generatedAt: new Date(0).toISOString() },
      typedQueryAudit: { status: 'pass', issues: [], sampleCount: 30 } as any,
      postTransactionFeedback: { status: 'pass', issues: [], sampleCount: 30, reasonCounts: {}, showRate: 0.3, policyVersions: [], recommendedActions: [], generatedAt: '' } as any,
      ruleVerificationApplyLoop: { status: 'pass', decision: 'advance', checks: {} as any, issues: [], recommendedActions: [], generatedAt: '' },
      explainability: { status: 'pass', sampleCount: 20, coveragePct: 0.95, issues: [] },
    });
    expect(report.status).toBe('pass');
    expect(report.decision).toBe('promote');
  });

  it('holds when blocker exists', () => {
    const report = buildRecommendationExperienceProgramHealthReport({
      recommendationModel: { status: 'fail', decision: 'hold', checks: {} as any, issues: [{ source: 'confidence_calibration', severity: 'error', message: 'calibration bad' }], recommendedActions: [], generatedAt: '' } as any,
      typedQueryAudit: { status: 'pass', issues: [], sampleCount: 10 } as any,
      postTransactionFeedback: { status: 'pass', issues: [], sampleCount: 10 } as any,
      ruleVerificationApplyLoop: { status: 'pass', decision: 'advance', checks: {} as any, issues: [], recommendedActions: [], generatedAt: '' },
      explainability: { status: 'warn', sampleCount: 10, coveragePct: 0.5, issues: [] },
    });
    expect(report.status).toBe('fail');
    expect(report.decision).toBe('hold');
  });
});
