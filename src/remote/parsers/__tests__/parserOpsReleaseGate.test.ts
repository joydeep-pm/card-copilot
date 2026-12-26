import { buildParserOpsReleaseGateReport } from '@/remote/parsers/parserOpsReleaseGate';

describe('buildParserOpsReleaseGateReport', () => {
  it('holds when replay execution audit fails', () => {
    const report = buildParserOpsReleaseGateReport({
      qualityTrend: { status: 'pass', issues: [] } as any,
      replayExecutionAudit: { status: 'fail', coveragePct: 22, issues: ['Replay execution coverage is low (22%).'] } as any,
      adaptationTrend: { status: 'warn', latestHighPriority: 2, issues: [] } as any,
    });

    expect(report.decision).toBe('hold');
    expect(report.status).toBe('fail');
    expect(report.issues.some((i) => i.source === 'replay_execution' && i.severity === 'error')).toBe(true);
  });

  it('advances with caution on warnings only', () => {
    const report = buildParserOpsReleaseGateReport({
      qualityTrend: { status: 'warn', issues: [{ key: 'ambiguity_rate_regression', severity: 'warning', message: 'warn' }] } as any,
      replayExecutionAudit: { status: 'warn', coveragePct: 65, issues: ['Replay execution coverage is low (65%).'] } as any,
      adaptationTrend: { status: 'pass', latestHighPriority: 0, issues: [] } as any,
    });

    expect(report.decision).toBe('advance_with_caution');
    expect(report.recommendedActions.some((x) => x.includes('Increase parser replay execution coverage'))).toBe(true);
  });

  it('holds when parser diagnostics reports activation execution audit failure', () => {
    const report = buildParserOpsReleaseGateReport({
      qualityTrend: { status: 'pass', issues: [] } as any,
      replayExecutionAudit: { status: 'pass', coveragePct: 95, issues: [] } as any,
      adaptationTrend: { status: 'pass', latestHighPriority: 0, issues: [] } as any,
      parserDiagnostics: {
        status: 'fail',
        decision: 'hold',
        checks: {
          quality: 'pass',
          replayPlan: 'pass',
          applyLoopGate: 'pass',
          adaptationTrend: 'pass',
          activationExecutionAudit: 'fail',
        },
        issues: [
          {
            source: 'activation_execution_audit',
            severity: 'error',
            message: 'All activation execution attempts were rejected.',
          },
        ],
        summary: { totalEvents: 0, reviewCoveragePct: 0, pendingReplayBatches: 0 },
        recommendedActions: [],
        generatedAt: '',
      },
    } as any);

    expect(report.decision).toBe('hold');
    expect(report.checks.activationExecutionAudit).toBe('fail');
    expect(
      report.issues.some(
        (issue) =>
          issue.source === 'activation_execution_audit' &&
          issue.message.includes('rejected'),
      ),
    ).toBe(true);
  });
});
