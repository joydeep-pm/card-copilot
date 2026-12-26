import { buildDeviceIntakeQaPlan } from '@/analytics/deviceIntakeQaPlan';

describe('buildDeviceIntakeQaPlan', () => {
  it('raises high-priority QA plan when gate holds', () => {
    const plan = buildDeviceIntakeQaPlan({
      gate: { status: 'fail', decision: 'hold', checks: { deviceIntakeProgram: 'warn', runtimeQaEvidence: 'warn', runtimeQaReleaseGate: 'fail' }, issues: [], recommendedActions: [], generatedAt: '' },
    } as any);
    expect(plan.priority).toBe('high');
    expect(plan.flows.some((f) => f.key === 'sms' && f.required)).toBe(true);
  });

  it('uses runtime bridge checks to require only affected device-intake flows', () => {
    const plan = buildDeviceIntakeQaPlan({
      gate: {
        status: 'warn',
        decision: 'ship_limited',
        checks: { deviceIntakeProgram: 'warn', runtimeQaEvidence: 'pass', runtimeQaReleaseGate: 'warn' },
        issues: [],
        recommendedActions: [],
        generatedAt: '',
      },
      deviceIntakeProgram: {
        status: 'warn',
        decision: 'rollout_limited',
        checks: { voiceQuery: 'pass', shareIntent: 'warn', locationSuggestions: 'pass', smsIngestion: 'pass' },
        runtimeBridges: { voiceQuery: 'pass', shareIntent: 'warn', locationSuggestions: 'pass', smsEventSource: 'warn' },
        issues: [],
        recommendedActions: [],
        generatedAt: '',
      },
    } as any);

    expect(plan.flows.find((f) => f.key === 'voice')?.required).toBe(false);
    expect(plan.flows.find((f) => f.key === 'share')?.required).toBe(true);
    expect(plan.flows.find((f) => f.key === 'sms')?.required).toBe(true);
    expect(plan.flows.find((f) => f.key === 'location')?.required).toBe(false);
  });
});
