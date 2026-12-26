import { buildGovernanceRuntimeRolloutRunbook } from '@/analytics/governanceRuntimeRolloutRunbook';

describe('buildGovernanceRuntimeRolloutRunbook', () => {
  it('returns release_candidate when all gates pass', () => {
    const report = buildGovernanceRuntimeRolloutRunbook({
      advisoryGate: { status: 'pass', issues: [], recommendedActions: [], checks: {} as any, decision: 'ship', generatedAt: '' },
      instrumentationGate: { status: 'pass', issues: [], recommendedActions: [], checks: [] as any, decision: 'ship', generatedAt: '' },
      runtimeQaGate: { status: 'pass', issues: [], recommendedActions: [], checks: [] as any, decision: 'ship', blockerCount: 0, warningCount: 0, generatedAt: '' },
    } as any);
    expect(report.rolloutTrack).toBe('release_candidate');
    expect(report.qaFocusAreas.length).toBeGreaterThan(0);
  });

  it('holds rollout when release-candidate security enforcement blocks', () => {
    const report = buildGovernanceRuntimeRolloutRunbook({
      advisoryGate: { status: 'pass', issues: [], recommendedActions: [], checks: {} as any, decision: 'ship', generatedAt: '' },
      instrumentationGate: { status: 'pass', issues: [], recommendedActions: [], checks: [] as any, decision: 'ship', generatedAt: '' },
      runtimeQaGate: { status: 'pass', issues: [], recommendedActions: [], checks: [] as any, decision: 'ship', blockerCount: 0, warningCount: 0, generatedAt: '' },
      securityScorecard: {
        generatedAt: '2026-02-28T18:00:00.000Z',
        score: 62,
        status: 'critical',
        findings: [
          {
            key: 'client_service_role_exposed',
            severity: 'critical',
            title: 'x',
            rationale: 'x',
            remediation: 'x',
          },
        ],
      },
    } as any);

    expect(report.rolloutTrack).toBe('hold');
    expect(report.stopConditions.some((item) => item.includes('Service-role secret'))).toBe(true);
    expect(report.actionItems.some((item) => item.includes('service-role'))).toBe(true);
  });
});
