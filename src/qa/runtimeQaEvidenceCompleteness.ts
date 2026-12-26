import type { RuntimeQaObservabilityDigest } from '@/analytics/runtimeQaObservability';
import type { RuntimeQaArtifactHealth, RuntimeQaSmokeReport } from '@/qa/runtimeQaArtifacts';

export interface RuntimeQaEvidenceCompletenessReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  checks: {
    smokeReport: 'pass' | 'warn' | 'fail' | 'missing';
    artifactHealth: 'pass' | 'warn' | 'fail' | 'missing';
    observabilityDigest: 'pass' | 'warn' | 'fail' | 'missing';
  };
  issues: { source: 'smoke_report' | 'artifact_health' | 'observability_digest'; severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildRuntimeQaEvidenceCompletenessReport(input: {
  smokeReport?: RuntimeQaSmokeReport | null;
  artifactHealth?: RuntimeQaArtifactHealth | null;
  observabilityDigest?: RuntimeQaObservabilityDigest | null;
  requiredSteps?: string[];
  now?: Date;
}): RuntimeQaEvidenceCompletenessReport {
  const now = input.now ?? new Date();
  const requiredSteps = input.requiredSteps ?? ['01-home'];

  const checks: RuntimeQaEvidenceCompletenessReport['checks'] = {
    smokeReport: !input.smokeReport ? 'missing' : input.smokeReport.artifacts.length === 0 ? 'fail' : 'pass',
    artifactHealth: input.artifactHealth?.status ?? 'missing',
    observabilityDigest: input.observabilityDigest?.combinedStatus ?? 'missing',
  };

  const issues: RuntimeQaEvidenceCompletenessReport['issues'] = [];
  if (!input.smokeReport) {
    issues.push({ source: 'smoke_report', severity: 'error', message: 'Runtime QA smoke report missing.' });
  } else {
    if (!input.smokeReport.deviceSerial) {
      issues.push({ source: 'smoke_report', severity: 'warning', message: 'Runtime QA smoke report missing device serial.' });
    }
    if (!input.smokeReport.artifacts?.length) {
      issues.push({ source: 'smoke_report', severity: 'error', message: 'Runtime QA smoke report contains no artifacts.' });
    }
  }

  if (!input.artifactHealth) {
    issues.push({ source: 'artifact_health', severity: 'warning', message: 'Artifact-health summary missing.' });
  } else {
    for (const step of requiredSteps) {
      if (!input.artifactHealth.stepsCaptured.includes(step)) {
        issues.push({ source: 'artifact_health', severity: 'error', message: `Required runtime QA step not captured: ${step}.` });
      }
    }
    if (input.artifactHealth.runtimeErrorLines.length > 0) {
      issues.push({ source: 'artifact_health', severity: 'error', message: `Runtime QA captured ${input.artifactHealth.runtimeErrorLines.length} runtime error line(s).` });
    }
    if (input.artifactHealth.focusedAppMismatches.length > 0) {
      issues.push({ source: 'artifact_health', severity: 'warning', message: `Focus drift detected in ${input.artifactHealth.focusedAppMismatches.length} artifact(s).` });
    }
  }

  if (!input.observabilityDigest) {
    issues.push({ source: 'observability_digest', severity: 'warning', message: 'Runtime QA observability digest missing.' });
  } else if (input.observabilityDigest.runtimeQa.stepsCaptured === 0) {
    issues.push({ source: 'observability_digest', severity: 'error', message: 'Observability digest shows zero captured runtime QA steps.' });
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warning');
  const status: RuntimeQaEvidenceCompletenessReport['status'] = hasError ? 'fail' : hasWarn ? 'warn' : 'pass';

  const recommendedActions = unique([
    ...(!input.smokeReport ? ['Generate runtime QA smoke report before release review.'] : []),
    ...(!input.artifactHealth ? ['Build artifact-health summary from runtime QA report artifacts.'] : []),
    ...(!input.observabilityDigest ? ['Generate runtime QA observability digest to pair logs with artifacts.'] : []),
    ...(issues.some((i) => i.message.includes('Required runtime QA step')) ? ['Re-run runtime QA smoke to capture all required steps.'] : []),
  ]);

  return {
    generatedAt: now.toISOString(),
    status,
    checks,
    issues,
    recommendedActions,
  };
}
