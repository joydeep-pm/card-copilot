import type { DeviceIntakeProgramHealthReport } from '@/analytics/deviceIntakeProgramHealth';
import type { RuntimeQaEvidenceCompletenessReport } from '@/qa/runtimeQaEvidenceCompleteness';
import type { RuntimeQaReleaseGateReport } from '@/analytics/runtimeQaReleaseGate';

export interface DeviceIntakeReleaseGateReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  decision: 'ship' | 'ship_limited' | 'hold';
  checks: {
    deviceIntakeProgram: 'pass' | 'warn' | 'fail' | 'missing';
    runtimeQaEvidence: 'pass' | 'warn' | 'fail' | 'missing';
    runtimeQaReleaseGate: 'pass' | 'warn' | 'fail' | 'missing';
  };
  issues: { source: 'device_intake_program' | 'runtime_qa_evidence' | 'runtime_qa_release_gate'; severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildDeviceIntakeReleaseGateReport(input: {
  deviceIntakeProgram?: DeviceIntakeProgramHealthReport | null;
  runtimeQaEvidence?: RuntimeQaEvidenceCompletenessReport | null;
  runtimeQaReleaseGate?: RuntimeQaReleaseGateReport | null;
  now?: Date;
}): DeviceIntakeReleaseGateReport {
  const now = input.now ?? new Date();
  const checks: DeviceIntakeReleaseGateReport['checks'] = {
    deviceIntakeProgram: input.deviceIntakeProgram?.status ?? 'missing',
    runtimeQaEvidence: input.runtimeQaEvidence?.status ?? 'missing',
    runtimeQaReleaseGate: input.runtimeQaReleaseGate?.status ?? 'missing',
  };
  const issues: DeviceIntakeReleaseGateReport['issues'] = [];

  if (!input.deviceIntakeProgram) {
    issues.push({ source: 'device_intake_program', severity: 'warning', message: 'Device intake program health report missing.' });
  } else {
    input.deviceIntakeProgram.issues.forEach((i) => issues.push({ source: 'device_intake_program', severity: i.severity, message: i.message }));
  }

  if (!input.runtimeQaEvidence) {
    issues.push({ source: 'runtime_qa_evidence', severity: 'warning', message: 'Runtime QA evidence completeness report missing.' });
  } else {
    input.runtimeQaEvidence.issues.forEach((i) => issues.push({ source: 'runtime_qa_evidence', severity: i.severity, message: i.message }));
  }

  if (!input.runtimeQaReleaseGate) {
    issues.push({ source: 'runtime_qa_release_gate', severity: 'warning', message: 'Runtime QA release gate report missing.' });
  } else {
    input.runtimeQaReleaseGate.issues.forEach((i) => issues.push({ source: 'runtime_qa_release_gate', severity: i.severity, message: `${i.source}: ${i.message}` }));
  }

  const hasError = issues.some((i) => i.severity === 'error') || input.runtimeQaReleaseGate?.decision === 'hold';
  const hasWarn = issues.some((i) => i.severity === 'warning') || input.runtimeQaReleaseGate?.decision === 'ship_with_caution';
  const decision: DeviceIntakeReleaseGateReport['decision'] = hasError ? 'hold' : hasWarn ? 'ship_limited' : 'ship';
  const status: DeviceIntakeReleaseGateReport['status'] = decision === 'hold' ? 'fail' : decision === 'ship_limited' ? 'warn' : 'pass';

  const recommendedActions = unique([
    ...(checks.runtimeQaEvidence !== 'pass' ? ['Complete runtime QA evidence capture for device-intake flows before ship decision.'] : []),
    ...(checks.runtimeQaReleaseGate !== 'pass' ? ['Resolve runtime QA/observability/security release-gate findings for device-intake surfaces.'] : []),
    ...(checks.deviceIntakeProgram !== 'pass' ? ['Stabilize voice/share/location/SMS intake quality before enabling broad entry points.'] : []),
  ]);

  return { generatedAt: now.toISOString(), status, decision, checks, issues, recommendedActions };
}
