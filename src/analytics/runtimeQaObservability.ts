import type { AnalyticsEvent } from '@/analytics/events';
import { buildObservabilityDigestFromEvents, type ObservabilityDigest } from '@/analytics/observabilityDigest';
import {
  buildRuntimeQaArtifactHealth,
  type RuntimeQaArtifactHealth,
  type RuntimeQaArtifactInputs,
} from '@/qa/runtimeQaArtifacts';

export interface RuntimeQaObservabilityDigest {
  generatedAt: number;
  observability: ObservabilityDigest;
  runtimeQa: {
    status: RuntimeQaArtifactHealth['status'];
    stepsCaptured: number;
    focusDriftCount: number;
    runtimeErrorLineCount: number;
    missingArtifactCount: number;
    issueCounts: {
      error: number;
      warning: number;
    };
  };
  combinedStatus: 'pass' | 'warn' | 'fail';
  recommendedActions: string[];
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function deriveRuntimeQaActions(health: RuntimeQaArtifactHealth): string[] {
  const actions: string[] = [];
  if (health.missingExpectedArtifacts.length > 0) {
    actions.push('Re-run runtime QA smoke and ensure all required capture steps complete.');
  }
  if (health.focusedAppMismatches.length > 0) {
    actions.push('Stabilize app focus during runtime QA (use UI XML/focus bounds-guided taps).');
  }
  if (health.runtimeErrorLines.length > 0) {
    actions.push('Inspect runtime error log lines and resolve top crash/render fingerprints first.');
  }
  return uniqueStrings(actions);
}

export function buildRuntimeQaObservabilityDigest(input: {
  events: AnalyticsEvent[];
  runtimeQaHealth: RuntimeQaArtifactHealth;
  now?: Date;
}): RuntimeQaObservabilityDigest {
  const now = input.now ?? new Date();
  const observability = buildObservabilityDigestFromEvents(input.events, { now });
  const runtimeQa = input.runtimeQaHealth;

  const qaErrorCount = runtimeQa.issues.filter((issue) => issue.severity === 'error').length;
  const qaWarningCount = runtimeQa.issues.filter((issue) => issue.severity === 'warning').length;

  const combinedStatus: RuntimeQaObservabilityDigest['combinedStatus'] =
    runtimeQa.status === 'fail' || observability.runtimeErrors.total > 0
      ? 'fail'
      : runtimeQa.status === 'warn' || qaWarningCount > 0
        ? 'warn'
        : 'pass';

  return {
    generatedAt: now.getTime(),
    observability,
    runtimeQa: {
      status: runtimeQa.status,
      stepsCaptured: runtimeQa.stepsCaptured.length,
      focusDriftCount: runtimeQa.focusedAppMismatches.length,
      runtimeErrorLineCount: runtimeQa.runtimeErrorLines.length,
      missingArtifactCount: runtimeQa.missingExpectedArtifacts.length,
      issueCounts: {
        error: qaErrorCount,
        warning: qaWarningCount,
      },
    },
    combinedStatus,
    recommendedActions: deriveRuntimeQaActions(runtimeQa),
  };
}

export function buildRuntimeQaObservabilityDigestFromArtifacts(input: {
  events: AnalyticsEvent[];
  runtimeQaArtifacts: RuntimeQaArtifactInputs;
  now?: Date;
}): RuntimeQaObservabilityDigest {
  const runtimeQaHealth = buildRuntimeQaArtifactHealth(input.runtimeQaArtifacts);
  return buildRuntimeQaObservabilityDigest({
    events: input.events,
    runtimeQaHealth,
    now: input.now,
  });
}

