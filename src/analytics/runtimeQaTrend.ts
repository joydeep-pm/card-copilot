import type { RuntimeQaObservabilityDigest } from '@/analytics/runtimeQaObservability';

export interface RuntimeQaTrendSnapshot {
  timestamp: number;
  digest: RuntimeQaObservabilityDigest;
}

export interface RuntimeQaTrendIssue {
  key:
    | 'runtime_qa_status_regression'
    | 'focus_drift_spike'
    | 'runtime_error_line_spike'
    | 'missing_artifact_regression';
  severity: 'warning' | 'error';
  message: string;
}

export interface RuntimeQaTrendReport {
  snapshots: number;
  baselineTimestamp: number | null;
  latestTimestamp: number | null;
  baselineStatus: RuntimeQaObservabilityDigest['combinedStatus'] | null;
  latestStatus: RuntimeQaObservabilityDigest['combinedStatus'] | null;
  baselineFocusDriftCount: number | null;
  latestFocusDriftCount: number | null;
  baselineRuntimeErrorLineCount: number | null;
  latestRuntimeErrorLineCount: number | null;
  baselineMissingArtifactCount: number | null;
  latestMissingArtifactCount: number | null;
  issues: RuntimeQaTrendIssue[];
  status: 'pass' | 'warn' | 'fail';
}

function statusWeight(status: RuntimeQaObservabilityDigest['combinedStatus']): number {
  if (status === 'fail') return 3;
  if (status === 'warn') return 2;
  return 1;
}

export function buildRuntimeQaTrendReport(
  snapshots: RuntimeQaTrendSnapshot[],
  options?: {
    focusDriftWarn?: number;
    focusDriftError?: number;
    runtimeErrorWarn?: number;
    runtimeErrorError?: number;
  }
): RuntimeQaTrendReport {
  const sorted = [...snapshots].sort((a, b) => a.timestamp - b.timestamp);
  const issues: RuntimeQaTrendIssue[] = [];

  if (sorted.length === 0) {
    return {
      snapshots: 0,
      baselineTimestamp: null,
      latestTimestamp: null,
      baselineStatus: null,
      latestStatus: null,
      baselineFocusDriftCount: null,
      latestFocusDriftCount: null,
      baselineRuntimeErrorLineCount: null,
      latestRuntimeErrorLineCount: null,
      baselineMissingArtifactCount: null,
      latestMissingArtifactCount: null,
      issues,
      status: 'pass',
    };
  }

  const baseline = sorted[0].digest;
  const latest = sorted[sorted.length - 1].digest;

  if (statusWeight(latest.combinedStatus) > statusWeight(baseline.combinedStatus)) {
    issues.push({
      key: 'runtime_qa_status_regression',
      severity: latest.combinedStatus === 'fail' ? 'error' : 'warning',
      message: `Runtime QA status regressed from ${baseline.combinedStatus} to ${latest.combinedStatus}.`,
    });
  }

  const focusDriftDelta = latest.runtimeQa.focusDriftCount - baseline.runtimeQa.focusDriftCount;
  const focusWarn = options?.focusDriftWarn ?? 1;
  const focusError = options?.focusDriftError ?? 3;
  if (focusDriftDelta >= focusWarn) {
    issues.push({
      key: 'focus_drift_spike',
      severity: focusDriftDelta >= focusError ? 'error' : 'warning',
      message: `Runtime QA focus drift increased by ${focusDriftDelta}.`,
    });
  }

  const runtimeErrorLineDelta = latest.runtimeQa.runtimeErrorLineCount - baseline.runtimeQa.runtimeErrorLineCount;
  const errWarn = options?.runtimeErrorWarn ?? 2;
  const errError = options?.runtimeErrorError ?? 5;
  if (runtimeErrorLineDelta >= errWarn) {
    issues.push({
      key: 'runtime_error_line_spike',
      severity: runtimeErrorLineDelta >= errError ? 'error' : 'warning',
      message: `Runtime QA logcat error lines increased by ${runtimeErrorLineDelta}.`,
    });
  }

  if (latest.runtimeQa.missingArtifactCount > baseline.runtimeQa.missingArtifactCount) {
    issues.push({
      key: 'missing_artifact_regression',
      severity: latest.runtimeQa.missingArtifactCount >= Math.max(1, baseline.runtimeQa.missingArtifactCount + 2) ? 'error' : 'warning',
      message: `Runtime QA missing artifacts increased from ${baseline.runtimeQa.missingArtifactCount} to ${latest.runtimeQa.missingArtifactCount}.`,
    });
  }

  const status: RuntimeQaTrendReport['status'] =
    issues.some((i) => i.severity === 'error') ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    snapshots: sorted.length,
    baselineTimestamp: sorted[0].timestamp,
    latestTimestamp: sorted[sorted.length - 1].timestamp,
    baselineStatus: baseline.combinedStatus,
    latestStatus: latest.combinedStatus,
    baselineFocusDriftCount: baseline.runtimeQa.focusDriftCount,
    latestFocusDriftCount: latest.runtimeQa.focusDriftCount,
    baselineRuntimeErrorLineCount: baseline.runtimeQa.runtimeErrorLineCount,
    latestRuntimeErrorLineCount: latest.runtimeQa.runtimeErrorLineCount,
    baselineMissingArtifactCount: baseline.runtimeQa.missingArtifactCount,
    latestMissingArtifactCount: latest.runtimeQa.missingArtifactCount,
    issues,
    status,
  };
}

