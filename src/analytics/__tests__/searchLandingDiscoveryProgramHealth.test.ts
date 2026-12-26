import { buildSearchLandingDiscoveryProgramHealthReport } from '@/analytics/searchLandingDiscoveryProgramHealth';

describe('buildSearchLandingDiscoveryProgramHealthReport', () => {
  it('rolls out when all search discovery checks pass', () => {
    const report = buildSearchLandingDiscoveryProgramHealthReport({
      bentoRecentsNearby: { status: 'pass' },
      exploreDiscovery: { status: 'pass' },
      premiumTileSystem: { status: 'pass' },
      rankingPersonalization: { status: 'pass' },
    });

    expect(report.status).toBe('pass');
    expect(report.decision).toBe('rollout');
    expect(report.issues).toHaveLength(0);
  });

  it('holds when search discovery checks have blocking errors', () => {
    const report = buildSearchLandingDiscoveryProgramHealthReport({
      bentoRecentsNearby: {
        status: 'fail',
        issues: [{ severity: 'error', message: 'tile layout overflows on 360dp' }],
      },
      exploreDiscovery: { status: 'warn' },
    });

    expect(report.status).toBe('fail');
    expect(report.decision).toBe('hold');
    expect(report.recommendedActions.length).toBeGreaterThan(0);
  });
});
