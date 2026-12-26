import { buildRuntimeQaCiGateReport } from '@/qa/runtimeQaCiGate';

describe('qa/runtimeQaCiGate', () => {
  it('fails when release gate is hold', () => {
    const report = buildRuntimeQaCiGateReport({
      artifactHealth: { status: 'pass' } as any,
      runtimeQaEvidence: { status: 'pass' } as any,
      releaseGate: { status: 'fail', decision: 'hold' } as any,
    });
    expect(report.status).toBe('fail');
    expect(report.exitCode).toBe(1);
    expect(report.blockers).toContain('device_intake_release_gate_hold');
  });

  it('warns when artifact/evidence are warn and release is ship_limited', () => {
    const report = buildRuntimeQaCiGateReport({
      artifactHealth: { status: 'warn' } as any,
      runtimeQaEvidence: { status: 'warn' } as any,
      releaseGate: { status: 'warn', decision: 'ship_limited' } as any,
    });
    expect(report.status).toBe('warn');
    expect(report.exitCode).toBe(0);
    expect(report.warnings).toEqual(
      expect.arrayContaining([
        'artifact_health_warn',
        'runtime_qa_evidence_warn',
        'device_intake_release_gate_warn',
      ])
    );
  });

  it('passes when all signals are pass/ship', () => {
    const report = buildRuntimeQaCiGateReport({
      artifactHealth: { status: 'pass' } as any,
      runtimeQaEvidence: { status: 'pass' } as any,
      releaseGate: { status: 'pass', decision: 'ship' } as any,
    });
    expect(report.status).toBe('pass');
    expect(report.exitCode).toBe(0);
    expect(report.blockers).toHaveLength(0);
  });
});
