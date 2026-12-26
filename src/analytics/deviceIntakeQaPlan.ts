import type { DeviceIntakeReleaseGateReport } from '@/analytics/deviceIntakeReleaseGate';
import type { DeviceIntakeProgramHealthReport } from '@/analytics/deviceIntakeProgramHealth';

export interface DeviceIntakeQaPlan {
  generatedAt: string;
  priority: 'high' | 'medium' | 'low';
  flows: { key: 'voice' | 'share' | 'location' | 'sms'; required: boolean; reason: string }[];
  requiredArtifacts: string[];
  actionItems: string[];
}

function unique(values: string[]): string[] { return [...new Set(values.filter(Boolean))]; }

export function buildDeviceIntakeQaPlan(input: {
  gate: DeviceIntakeReleaseGateReport;
  deviceIntakeProgram?: DeviceIntakeProgramHealthReport | null;
  now?: Date;
}): DeviceIntakeQaPlan {
  const now = input.now ?? new Date();
  const checks = input.gate.checks;
  const runtimeBridges = input.deviceIntakeProgram?.runtimeBridges;
  const programStatus = checks.deviceIntakeProgram;
  const requireByProgram = programStatus !== 'pass';
  const requireVoice = runtimeBridges ? runtimeBridges.voiceQuery !== 'pass' : requireByProgram;
  const requireShare = runtimeBridges ? runtimeBridges.shareIntent !== 'pass' : requireByProgram;
  const requireSms = runtimeBridges ? runtimeBridges.smsEventSource !== 'pass' || checks.runtimeQaEvidence !== 'pass' : requireByProgram || checks.runtimeQaEvidence !== 'pass';
  const requireLocation = runtimeBridges ? runtimeBridges.locationSuggestions !== 'pass' : requireByProgram;

  const flows: DeviceIntakeQaPlan['flows'] = [
    { key: 'voice', required: requireVoice, reason: 'Voice readiness and native capture bridge behavior require device validation.' },
    { key: 'share', required: requireShare, reason: 'Share-intent parsing and native share-target intake behavior require device validation.' },
    { key: 'location', required: requireLocation, reason: 'Location ranking/fallback behavior depends on live device signals.' },
    { key: 'sms', required: requireSms, reason: 'SMS connector/mode behavior and native SMS source wiring require Android runtime confirmation.' },
  ];

  const priority: DeviceIntakeQaPlan['priority'] =
    input.gate.decision === 'hold' ? 'high' : input.gate.status === 'warn' ? 'medium' : 'low';

  const requiredArtifacts = unique([
    'runtime-smoke-report.json',
    ...(flows.some((f) => f.required) ? ['focused-app-check', 'logcat-errors-snapshot'] : []),
    ...(checks.runtimeQaEvidence !== 'pass' ? ['required-steps:home,search,share,sms'] : []),
  ]);

  const actionItems = unique([
    ...input.gate.recommendedActions,
    ...(priority !== 'low' ? ['Run device-intake QA sweep with real device permissions and capture artifacts for all enabled flows.'] : []),
  ]);

  return { generatedAt: now.toISOString(), priority, flows, requiredArtifacts, actionItems };
}
