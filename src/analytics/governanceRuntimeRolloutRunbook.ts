import type { AdvisoryRuntimeComplianceGateReport } from '@/analytics/advisoryRuntimeComplianceGate';
import type { InstrumentationReleaseGateReport } from '@/analytics/instrumentationReleaseGate';
import type { RuntimeQaReleaseGateReport } from '@/analytics/runtimeQaReleaseGate';
import type { SecurityPostureScorecard } from '@/security/posture';
import { checkEnforcement } from '@/security/enforcementCheck';

export interface GovernanceRuntimeRolloutRunbook {
  generatedAt: string;
  rolloutTrack: 'hold' | 'stabilize' | 'cautious_progress' | 'release_candidate';
  qaFocusAreas: string[];
  stopConditions: string[];
  actionItems: string[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildGovernanceRuntimeRolloutRunbook(input: {
  advisoryGate: AdvisoryRuntimeComplianceGateReport;
  instrumentationGate: InstrumentationReleaseGateReport;
  runtimeQaGate: RuntimeQaReleaseGateReport;
  securityScorecard?: SecurityPostureScorecard | null;
  now?: Date;
}): GovernanceRuntimeRolloutRunbook {
  const now = input.now ?? new Date();
  const releaseEnforcement = input.securityScorecard
    ? checkEnforcement('release_candidate', input.securityScorecard, { now })
    : null;
  const failPresent =
    [input.advisoryGate.status, input.instrumentationGate.status, input.runtimeQaGate.status].includes('fail')
    || releaseEnforcement?.verdict === 'block';
  const warnPresent =
    [input.advisoryGate.status, input.instrumentationGate.status, input.runtimeQaGate.status].includes('warn')
    || releaseEnforcement?.verdict === 'warn';
  const rolloutTrack: GovernanceRuntimeRolloutRunbook['rolloutTrack'] = failPresent ? 'hold' : warnPresent ? 'cautious_progress' : 'release_candidate';

  const qaFocusAreas = unique([
    'Advisory guardrail blocks and payload detail completeness',
    'Instrumentation coverage + schema audit trend regressions',
    'Runtime QA / observability / security posture release gate trends',
    ...(releaseEnforcement ? ['Security posture release-candidate enforcement verdict and blockers'] : []),
  ]);

  const stopConditions = unique([
    ...input.advisoryGate.issues.filter((i) => i.severity === 'error').map((i) => i.message),
    ...input.instrumentationGate.issues.filter((i) => i.severity === 'error').map((i) => i.message),
    ...input.runtimeQaGate.issues.filter((i) => i.severity === 'error').map((i) => i.message),
    ...(releaseEnforcement?.verdict === 'block' ? releaseEnforcement.reasons : []),
  ]);

  const actionItems = unique([
    ...input.advisoryGate.recommendedActions,
    ...input.instrumentationGate.recommendedActions,
    ...input.runtimeQaGate.recommendedActions,
    ...(releaseEnforcement?.requiredActions ?? []),
  ]);

  return { generatedAt: now.toISOString(), rolloutTrack, qaFocusAreas, stopConditions, actionItems };
}
