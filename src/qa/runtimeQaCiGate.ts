import type { RuntimeQaArtifactHealth } from '@/qa/runtimeQaArtifacts';
import type { RuntimeQaEvidenceCompletenessReport } from '@/qa/runtimeQaEvidenceCompleteness';
import type { DeviceIntakeReleaseGateReport } from '@/analytics/deviceIntakeReleaseGate';

export interface RuntimeQaCiGateReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  exitCode: 0 | 1;
  blockers: string[];
  warnings: string[];
  summary: string;
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildRuntimeQaCiGateReport(input: {
  artifactHealth?: RuntimeQaArtifactHealth | null;
  runtimeQaEvidence?: RuntimeQaEvidenceCompletenessReport | null;
  releaseGate?: DeviceIntakeReleaseGateReport | null;
  now?: Date;
}): RuntimeQaCiGateReport {
  const now = input.now ?? new Date();
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (!input.artifactHealth) {
    blockers.push('artifact_health_missing');
  } else if (input.artifactHealth.status === 'fail') {
    blockers.push('artifact_health_failed');
  } else if (input.artifactHealth.status === 'warn') {
    warnings.push('artifact_health_warn');
  }

  if (!input.runtimeQaEvidence) {
    blockers.push('runtime_qa_evidence_missing');
  } else if (input.runtimeQaEvidence.status === 'fail') {
    blockers.push('runtime_qa_evidence_failed');
  } else if (input.runtimeQaEvidence.status === 'warn') {
    warnings.push('runtime_qa_evidence_warn');
  }

  if (!input.releaseGate) {
    blockers.push('device_intake_release_gate_missing');
  } else if (input.releaseGate.decision === 'hold' || input.releaseGate.status === 'fail') {
    blockers.push('device_intake_release_gate_hold');
  } else if (input.releaseGate.decision === 'ship_limited' || input.releaseGate.status === 'warn') {
    warnings.push('device_intake_release_gate_warn');
  }

  const uniqueBlockers = unique(blockers);
  const uniqueWarnings = unique(warnings);
  const status: RuntimeQaCiGateReport['status'] =
    uniqueBlockers.length > 0 ? 'fail' : uniqueWarnings.length > 0 ? 'warn' : 'pass';
  const exitCode: RuntimeQaCiGateReport['exitCode'] = status === 'fail' ? 1 : 0;

  const summary =
    status === 'pass'
      ? 'Runtime QA CI gate passed.'
      : status === 'warn'
        ? `Runtime QA CI gate passed with warnings: ${uniqueWarnings.join(', ')}`
        : `Runtime QA CI gate failed: ${uniqueBlockers.join(', ')}`;

  return {
    generatedAt: now.toISOString(),
    status,
    exitCode,
    blockers: uniqueBlockers,
    warnings: uniqueWarnings,
    summary,
  };
}
