import { buildSecurityPostureTrendReport } from '@/security/postureTrend';
import type { SecurityPostureScorecard } from '@/security/posture';

function mkScorecard(overrides: Partial<SecurityPostureScorecard>): SecurityPostureScorecard {
  return {
    generatedAt: new Date().toISOString(),
    score: 90,
    status: 'healthy',
    findings: [],
    ...overrides,
  };
}

describe('security/postureTrend', () => {
  it('flags score and status regressions', () => {
    const baseline = mkScorecard({ score: 90, status: 'healthy', findings: [] });
    const latest = mkScorecard({
      score: 58,
      status: 'critical',
      findings: [{ key: 'x', severity: 'critical', title: 'x', rationale: 'x', remediation: 'x' }],
    });
    const report = buildSecurityPostureTrendReport([
      { timestamp: 1, scorecard: baseline },
      { timestamp: 2, scorecard: latest },
    ]);
    expect(report.status).toBe('fail');
    expect(report.scoreDelta).toBe(-32);
    expect(report.issues.map((x) => x.key)).toEqual(expect.arrayContaining(['score_regression', 'critical_findings_increase', 'status_regression']));
  });

  it('returns empty baseline for no snapshots', () => {
    const report = buildSecurityPostureTrendReport([]);
    expect(report.snapshots).toBe(0);
    expect(report.scoreDelta).toBeNull();
  });
});
