import { buildDeviceIntakeReleaseGateReport } from '@/analytics/deviceIntakeReleaseGate';

describe('buildDeviceIntakeReleaseGateReport', () => {
  it('ships when program and runtime evidence are healthy', () => {
    const report = buildDeviceIntakeReleaseGateReport({
      deviceIntakeProgram: {
        status: 'pass',
        decision: 'rollout',
        checks: {} as any,
        runtimeBridges: {} as any,
        permissionRequestSupport: { voiceQuery: 'pass', locationSuggestions: 'pass', smsEventSource: 'pass', gapCount: 0 },
        issues: [],
        recommendedActions: [],
        generatedAt: '',
      },
      runtimeQaEvidence: { status: 'pass', checks: {} as any, issues: [], recommendedActions: [], generatedAt: '' },
      runtimeQaReleaseGate: { status: 'pass', decision: 'ship', checks: [], blockerCount: 0, warningCount: 0, issues: [], recommendedActions: [], generatedAt: '' },
    });
    expect(report.status).toBe('pass');
    expect(report.decision).toBe('ship');
  });

  it('holds when runtime qa gate blocks', () => {
    const report = buildDeviceIntakeReleaseGateReport({
      deviceIntakeProgram: {
        status: 'pass',
        decision: 'rollout',
        checks: {} as any,
        runtimeBridges: {} as any,
        permissionRequestSupport: { voiceQuery: 'pass', locationSuggestions: 'pass', smsEventSource: 'pass', gapCount: 0 },
        issues: [],
        recommendedActions: [],
        generatedAt: '',
      },
      runtimeQaReleaseGate: { status: 'fail', decision: 'hold', checks: [], blockerCount: 1, warningCount: 0, issues: [{ source: 'runtime_qa', severity: 'error', key: 'crash', message: 'crash seen' }], recommendedActions: [], generatedAt: '' },
    });
    expect(report.status).toBe('fail');
    expect(report.decision).toBe('hold');
  });
});
