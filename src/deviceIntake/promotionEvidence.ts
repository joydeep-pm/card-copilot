/**
 * Promotion-ready status evidence for device-intake ICO items.
 * Aggregates pass/fail matrix + runtime bundle + release gate into
 * a single document that an operator can use to promote items to qa_pending.
 */

import type { DeviceIntakeLaneRuntimeBundle } from '@/analytics/deviceIntakeLaneRuntimeBundle';
import type { RuntimeQaArtifactHealth } from '@/qa/runtimeQaArtifacts';
import { buildDeviceIntakePassFailMatrix, type DeviceIntakePassFailMatrix } from './passFailMatrix';

export interface DeviceIntakePromotionEvidence {
  generatedAt: string;
  matrix: DeviceIntakePassFailMatrix;
  promotionReady: boolean;
  promotableIds: string[];
  blockedIds: string[];
  runtimeSummary: {
    allBridgesAvailable: boolean;
    zeroCapabilityGaps: boolean;
    releaseGateStatus: string;
    qaEvidenceStatus: string;
  };
  recommendation: string;
}

export function buildDeviceIntakePromotionEvidence(input: {
  runtimeBundle?: DeviceIntakeLaneRuntimeBundle | null;
  artifactHealth?: RuntimeQaArtifactHealth | null;
  now?: Date;
}): DeviceIntakePromotionEvidence {
  const now = input.now ?? new Date();
  const bundle = input.runtimeBundle;

  const matrix = buildDeviceIntakePassFailMatrix({
    runtimeDiagnostics: bundle?.runtimeCapabilitySummary,
    releaseGate: bundle?.releaseGate,
    artifactHealth: input.artifactHealth,
    now,
  });

  const promotableIds = matrix.rows
    .filter((r) => r.verdict === 'pass')
    .map((r) => r.id);

  const blockedIds = matrix.rows
    .filter((r) => r.verdict === 'fail')
    .map((r) => r.id);

  const gaps = bundle?.runtimeCapabilitySummary.capabilityGaps;
  const allBridgesAvailable = bundle
    ? Object.values(bundle.runtimeCapabilitySummary.providers).every((p) => p.available)
    : false;
  const zeroCapabilityGaps = gaps
    ? gaps.runtimeGapCount === 0 && gaps.permissionRequestGapCount === 0
    : false;

  const releaseGateStatus = bundle?.releaseGate.status ?? 'missing';
  const qaEvidenceStatus = bundle?.runtimeQaEvidence.status ?? 'missing';

  const promotionReady = matrix.overallVerdict === 'pass' && releaseGateStatus !== 'fail';

  let recommendation: string;
  if (promotionReady) {
    recommendation = `All ${promotableIds.length} ICO items are promotion-ready. Advance to qa_pending.`;
  } else if (blockedIds.length > 0) {
    recommendation = `${blockedIds.length} item(s) blocked: ${blockedIds.join(', ')}. Fix before promotion.`;
  } else if (matrix.overallVerdict === 'warn') {
    recommendation = `${promotableIds.length} item(s) can be promoted with warnings. Review warn items: ${matrix.rows.filter((r) => r.verdict === 'warn').map((r) => r.id).join(', ')}.`;
  } else {
    recommendation = 'Insufficient evidence. Run device-intake runtime collection first.';
  }

  return {
    generatedAt: now.toISOString(),
    matrix,
    promotionReady,
    promotableIds,
    blockedIds,
    runtimeSummary: {
      allBridgesAvailable,
      zeroCapabilityGaps,
      releaseGateStatus,
      qaEvidenceStatus,
    },
    recommendation,
  };
}
