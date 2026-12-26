import { buildParserDiagnosticsPacket } from '@/analytics/parserDiagnosticsPacket';

describe('buildParserDiagnosticsPacket', () => {
  it('returns missing status when inputs are absent', () => {
    const report = buildParserDiagnosticsPacket({
      now: new Date('2026-02-27T00:00:00.000Z'),
    });

    expect(report.status).toBe('missing');
    expect(report.decision).toBe('missing_inputs');
    expect(report.checks.quality).toBe('missing');
    expect(report.checks.activationExecutionAudit).toBe('missing');
    expect(report.summary.totalEvents).toBe(0);
    expect(report.recommendedActions).toEqual([]);
  });

  it('returns fail + hold when apply-loop errors are present', () => {
    const report = buildParserDiagnosticsPacket({
      quality: {
        totalEvents: 10,
        review: { reviewCoveragePct: 80 },
        status: 'pass',
        issues: [],
        errorFingerprints: [],
      } as any,
      replayPlan: {
        status: 'observe',
        batches: [],
        notes: [],
      },
      applyLoopGate: {
        status: 'fail',
        issues: [
          {
            source: 'activation_plan',
            severity: 'error',
            message: 'Immediate activation contains low-confidence items.',
          },
        ],
        recommendedActions: ['Generate parser adaptation activation plan before enabling apply-loop.'],
      } as any,
      now: new Date('2026-02-27T00:00:00.000Z'),
    });

    expect(report.status).toBe('fail');
    expect(report.decision).toBe('hold');
    expect(report.issues.some((issue) => issue.source === 'apply_loop_gate' && issue.severity === 'error')).toBe(true);
    expect(report.recommendedActions).toContain('Generate parser adaptation activation plan before enabling apply-loop.');
  });

  it('returns warn when replay batches are ready', () => {
    const report = buildParserDiagnosticsPacket({
      quality: {
        totalEvents: 20,
        review: { reviewCoveragePct: 32.5 },
        status: 'pass',
        issues: [],
        errorFingerprints: [{ fingerprint: 'merchant mismatch', count: 5 }],
      } as any,
      replayPlan: {
        status: 'ready',
        batches: [
          {
            bucket: 'hot_errors',
            priority: 100,
            title: 'Replay top error fingerprint',
            recommendedSampleSize: 20,
            rationale: 'Most frequent parse fingerprint.',
          },
        ],
        notes: [],
      },
      now: new Date('2026-02-27T00:00:00.000Z'),
    });

    expect(report.status).toBe('warn');
    expect(report.decision).toBe('review_first');
    expect(report.summary.pendingReplayBatches).toBe(1);
    expect(report.summary.topErrorFingerprint).toBe('merchant mismatch');
    expect(report.recommendedActions).toContain('Execute parser replay batches before promoting parser rules.');
  });

  it('flags low activation execution application rate', () => {
    const report = buildParserDiagnosticsPacket({
      quality: {
        totalEvents: 12,
        review: { reviewCoveragePct: 51 },
        status: 'pass',
        issues: [],
        errorFingerprints: [],
      } as any,
      activationExecution: {
        attempted: 5,
        applied: 1,
        deferred: 2,
        rejected: 2,
        reasons: ['Gate decision is hold — review activation blocked.'],
      },
      now: new Date('2026-02-27T00:00:00.000Z'),
    });

    expect(report.checks.activationExecutionAudit).toBe('warn');
    expect(
      report.issues.some(
        (issue) =>
          issue.source === 'activation_execution_audit' &&
          issue.message.includes('application rate is low'),
      ),
    ).toBe(true);
    expect(
      report.recommendedActions.some((action) =>
        action.includes('Increase high-confidence activation candidates'),
      ),
    ).toBe(true);
  });
});
