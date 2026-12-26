import type { DeviceIntakeQaPlan } from '@/analytics/deviceIntakeQaPlan';
import type { DeviceIntakeReleaseGateReport } from '@/analytics/deviceIntakeReleaseGate';
import type { DeviceIntakeProgramHealthReport } from '@/analytics/deviceIntakeProgramHealth';

export interface DeviceIntakeQaCampaign {
  generatedAt: string;
  urgency: 'high' | 'medium' | 'low';
  requiredFlows: { key: 'voice' | 'share' | 'location' | 'sms'; reason: string }[];
  optionalFlows: { key: 'voice' | 'share' | 'location' | 'sms'; reason: string }[];
  evidenceChecklist: string[];
  blockers: string[];
  actionItems: string[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildDeviceIntakeQaCampaign(input: {
  qaPlan: DeviceIntakeQaPlan;
  gate: DeviceIntakeReleaseGateReport;
  deviceIntakeProgram?: DeviceIntakeProgramHealthReport | null;
  now?: Date;
}): DeviceIntakeQaCampaign {
  const now = input.now ?? new Date();

  const requiredFlows = input.qaPlan.flows.filter((f) => f.required).map((f) => ({ key: f.key, reason: f.reason }));
  const optionalFlows = input.qaPlan.flows.filter((f) => !f.required).map((f) => ({ key: f.key, reason: f.reason }));

  const blockers = unique([
    ...(input.gate.decision === 'hold' ? ['Device-intake release gate is on hold.'] : []),
    ...input.gate.issues.filter((i) => i.severity === 'error').map((i) => `${i.source}: ${i.message}`),
    ...(input.deviceIntakeProgram?.permissionRequestSupport.gapCount
      ? [`Permission request capability gaps detected (${input.deviceIntakeProgram.permissionRequestSupport.gapCount}).`]
      : []),
    ...(input.deviceIntakeProgram?.smsCaptureSupport?.gapCount
      ? [`SMS runtime capture capability gaps detected (${input.deviceIntakeProgram.smsCaptureSupport.gapCount}).`]
      : []),
    ...(input.deviceIntakeProgram?.shareCaptureSupport?.gapCount
      ? [`Share-intent native capture capability gaps detected (${input.deviceIntakeProgram.shareCaptureSupport.gapCount}).`]
      : []),
    ...(input.deviceIntakeProgram?.voiceCaptureSupport?.gapCount
      ? [`Voice runtime capability gaps detected (${input.deviceIntakeProgram.voiceCaptureSupport.gapCount}).`]
      : []),
    ...(input.deviceIntakeProgram?.locationProviderSupport?.gapCount
      ? [`Location runtime capability gaps detected (${input.deviceIntakeProgram.locationProviderSupport.gapCount}).`]
      : []),
  ]);

  const evidenceChecklist = unique([
    ...input.qaPlan.requiredArtifacts,
    ...(requiredFlows.some((f) => f.key === 'sms') ? ['sms-mode-matrix:manual,verified,auto'] : []),
    ...(requiredFlows.some((f) => f.key === 'share') ? ['share-targets:messages,email/browser'] : []),
    ...(requiredFlows.some((f) => f.key === 'share') ? ['share-targets:send,send_multiple,process_text'] : []),
    ...(requiredFlows.some((f) => f.key === 'voice') ? ['voice-permission-and-fallback-captures'] : []),
    ...(requiredFlows.some((f) => f.key === 'location') ? ['location-permission-denied-and-allowed-captures'] : []),
    ...(input.deviceIntakeProgram?.permissionRequestSupport.gapCount ? ['permission-request-capability-matrix'] : []),
    ...(input.deviceIntakeProgram?.smsCaptureSupport?.gapCount ? ['sms-capture-capability-matrix'] : []),
    ...(input.deviceIntakeProgram?.shareCaptureSupport?.gapCount ? ['share-capture-capability-matrix'] : []),
    ...(input.deviceIntakeProgram?.voiceCaptureSupport?.gapCount ? ['voice-capture-capability-matrix'] : []),
    ...(input.deviceIntakeProgram?.locationProviderSupport?.gapCount ? ['location-provider-capability-matrix'] : []),
  ]);

  return {
    generatedAt: now.toISOString(),
    urgency: input.qaPlan.priority,
    requiredFlows,
    optionalFlows,
    evidenceChecklist,
    blockers,
    actionItems: unique([
      ...input.gate.recommendedActions,
      ...input.qaPlan.actionItems,
      ...(input.deviceIntakeProgram?.permissionRequestSupport.gapCount
        ? ['Resolve runtime permission request capability gaps before promoting device-intake flows to QA signoff.']
        : []),
      ...(input.deviceIntakeProgram?.smsCaptureSupport?.gapCount
        ? ['Resolve Android SMS runtime capture capability gaps before broad verified/auto SMS QA signoff.']
        : []),
      ...(input.deviceIntakeProgram?.shareCaptureSupport?.gapCount
        ? ['Resolve Android share-intent native capture capability gaps before broad share-target QA signoff.']
        : []),
      ...(input.deviceIntakeProgram?.voiceCaptureSupport?.gapCount
        ? ['Resolve Android voice runtime capability gaps before broad voice-query QA signoff.']
        : []),
      ...(input.deviceIntakeProgram?.locationProviderSupport?.gapCount
        ? ['Resolve Android location runtime capability gaps before broad location-flow QA signoff.']
        : []),
    ]),
  };
}
