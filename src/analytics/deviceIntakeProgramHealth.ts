import type { SmsIngestionOpsHealthReport } from '@/remote/connectors/smsIngestionOpsHealth';
import type { LocationSuggestionOpsHealthReport } from '@/hooks/locationSuggestionOpsHealth';
import type { ShareIntentIntakeAuditReport } from '@/ui/components/shareIntentIntakeAudit';
import type { VoiceQueryReadinessAuditReport } from '@/ui/components/voiceQueryReadinessAudit';
import type { ShareIntentRuntimeInfo } from '@/ui/components/shareIntentRuntimeBridge';
import type { VoiceQueryRuntimeInfo } from '@/ui/components/voiceQueryRuntimeBridge';
import type { SmsEventSourceRuntimeInfo } from '@/remote/connectors/smsEventSource';
import type { LocationRuntimeBridgeInfo } from '@/hooks/locationRuntimeBridge';

type CheckStatus = 'pass' | 'warn' | 'fail' | 'missing';
const SMS_CAPTURE_BACKLOG_WARN_THRESHOLD = 5;
const SMS_CAPTURE_BACKLOG_HOLD_THRESHOLD = 25;

export interface DeviceIntakeProgramHealthReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  decision: 'rollout' | 'rollout_limited' | 'hold';
  checks: {
    voiceQuery: CheckStatus;
    shareIntent: CheckStatus;
    locationSuggestions: CheckStatus;
    smsIngestion: CheckStatus;
  };
  runtimeBridges: {
    voiceQuery: CheckStatus;
    shareIntent: CheckStatus;
    locationSuggestions: CheckStatus;
    smsEventSource: CheckStatus;
  };
  permissionRequestSupport: {
    voiceQuery: CheckStatus;
    locationSuggestions: CheckStatus;
    smsEventSource: CheckStatus;
    gapCount: number;
  };
  smsCaptureSupport?: {
    receiverCaptureSupported: CheckStatus;
    receiverRegistered: CheckStatus;
    backlogHealthy: CheckStatus;
    gapCount: number;
  };
  shareCaptureSupport?: {
    sendMultiple: CheckStatus;
    processText: CheckStatus;
    clipData: CheckStatus;
    subjectFallback: CheckStatus;
    gapCount: number;
  };
  voiceCaptureSupport?: {
    recognizerAvailable: CheckStatus;
    recognizerIntentAvailable: CheckStatus;
    supportsRecognizerAvailabilityCheck: CheckStatus;
    gapCount: number;
  };
  locationProviderSupport?: {
    locationManagerAvailable: CheckStatus;
    gpsProviderEnabled: CheckStatus;
    networkProviderEnabled: CheckStatus;
    passiveProviderEnabled: CheckStatus;
    supportsProviderStatusCheck: CheckStatus;
    gapCount: number;
  };
  issues: { source: 'voice_query' | 'share_intent' | 'location_suggestions' | 'sms_ingestion'; severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
}

function resolveShareCaptureCapabilityCheck(value: boolean | undefined): CheckStatus {
  if (value === true) return 'pass';
  if (value === false) return 'warn';
  return 'missing';
}

function resolveVoiceCapabilityCheck(value: boolean | undefined): CheckStatus {
  if (value === true) return 'pass';
  if (value === false) return 'warn';
  return 'missing';
}

function resolveRuntimeBridgeCheck(input: { available: boolean } | null | undefined): CheckStatus {
  if (!input) return 'missing';
  return input.available ? 'pass' : 'warn';
}

function resolvePermissionRequestSupportCheck(
  input: { available: boolean; permissionRequestSupported?: boolean } | null | undefined
): CheckStatus {
  if (!input) return 'missing';
  if (!input.available) return 'missing';
  if (input.permissionRequestSupported === true) return 'pass';
  if (input.permissionRequestSupported === false) return 'warn';
  return 'missing';
}

export function buildDeviceIntakeProgramHealthReport(input: {
  voiceQuery?: VoiceQueryReadinessAuditReport | null;
  shareIntent?: ShareIntentIntakeAuditReport | null;
  locationSuggestions?: LocationSuggestionOpsHealthReport | null;
  smsIngestion?: SmsIngestionOpsHealthReport | null;
  voiceQueryRuntime?: VoiceQueryRuntimeInfo | null;
  shareIntentRuntime?: ShareIntentRuntimeInfo | null;
  locationSuggestionsRuntime?: LocationRuntimeBridgeInfo | null;
  smsEventSourceRuntime?: SmsEventSourceRuntimeInfo | null;
  now?: Date;
}): DeviceIntakeProgramHealthReport {
  const now = input.now ?? new Date();
  const checks: DeviceIntakeProgramHealthReport['checks'] = {
    voiceQuery: input.voiceQuery?.status ?? 'missing',
    shareIntent: input.shareIntent?.status ?? 'missing',
    locationSuggestions: input.locationSuggestions?.status ?? 'missing',
    smsIngestion: input.smsIngestion?.status ?? 'missing',
  };
  const runtimeBridges: DeviceIntakeProgramHealthReport['runtimeBridges'] = {
    voiceQuery: resolveRuntimeBridgeCheck(input.voiceQueryRuntime),
    shareIntent: resolveRuntimeBridgeCheck(input.shareIntentRuntime),
    locationSuggestions: resolveRuntimeBridgeCheck(input.locationSuggestionsRuntime),
    smsEventSource: resolveRuntimeBridgeCheck(input.smsEventSourceRuntime),
  };
  const permissionRequestSupport: DeviceIntakeProgramHealthReport['permissionRequestSupport'] = {
    voiceQuery: resolvePermissionRequestSupportCheck(input.voiceQueryRuntime),
    locationSuggestions: resolvePermissionRequestSupportCheck(input.locationSuggestionsRuntime),
    smsEventSource: resolvePermissionRequestSupportCheck(input.smsEventSourceRuntime),
    gapCount: 0,
  };
  const shareCaptureSupport: NonNullable<DeviceIntakeProgramHealthReport['shareCaptureSupport']> = {
    sendMultiple: resolveShareCaptureCapabilityCheck(input.shareIntentRuntime?.supportsSendMultiple),
    processText: resolveShareCaptureCapabilityCheck(input.shareIntentRuntime?.supportsProcessText),
    clipData: resolveShareCaptureCapabilityCheck(input.shareIntentRuntime?.supportsClipData),
    subjectFallback: resolveShareCaptureCapabilityCheck(input.shareIntentRuntime?.supportsSubjectFallback),
    gapCount: 0,
  };
  const smsCaptureSupport: NonNullable<DeviceIntakeProgramHealthReport['smsCaptureSupport']> = {
    receiverCaptureSupported: resolveVoiceCapabilityCheck(input.smsEventSourceRuntime?.receiverCaptureSupported),
    receiverRegistered: resolveVoiceCapabilityCheck(input.smsEventSourceRuntime?.receiverRegistered),
    backlogHealthy:
      typeof input.smsEventSourceRuntime?.capturedBacklogCount === 'number'
        ? input.smsEventSourceRuntime.capturedBacklogCount < SMS_CAPTURE_BACKLOG_WARN_THRESHOLD ? 'pass' : 'warn'
        : 'missing',
    gapCount: 0,
  };
  const voiceCaptureSupport: NonNullable<DeviceIntakeProgramHealthReport['voiceCaptureSupport']> = {
    recognizerAvailable: resolveVoiceCapabilityCheck(input.voiceQueryRuntime?.recognizerAvailable),
    recognizerIntentAvailable: resolveVoiceCapabilityCheck(input.voiceQueryRuntime?.recognizerIntentAvailable),
    supportsRecognizerAvailabilityCheck: resolveVoiceCapabilityCheck(input.voiceQueryRuntime?.supportsRecognizerAvailabilityCheck),
    gapCount: 0,
  };
  const locationProviderSupport: NonNullable<DeviceIntakeProgramHealthReport['locationProviderSupport']> = {
    locationManagerAvailable: resolveVoiceCapabilityCheck(input.locationSuggestionsRuntime?.locationManagerAvailable),
    gpsProviderEnabled: resolveVoiceCapabilityCheck(input.locationSuggestionsRuntime?.gpsProviderEnabled),
    networkProviderEnabled: resolveVoiceCapabilityCheck(input.locationSuggestionsRuntime?.networkProviderEnabled),
    passiveProviderEnabled: resolveVoiceCapabilityCheck(input.locationSuggestionsRuntime?.passiveProviderEnabled),
    supportsProviderStatusCheck: resolveVoiceCapabilityCheck(input.locationSuggestionsRuntime?.supportsProviderStatusCheck),
    gapCount: 0,
  };
  const issues: DeviceIntakeProgramHealthReport['issues'] = [];

  const mapIssues = <T extends { issues: string[]; status: 'pass' | 'warn' | 'fail' }>(
    source: DeviceIntakeProgramHealthReport['issues'][number]['source'],
    report: T | null | undefined
  ) => {
    if (!report) {
      issues.push({ source, severity: 'warning', message: `${source.replaceAll('_', ' ')} report missing.` });
      return;
    }
    for (const msg of report.issues) {
      issues.push({
        source,
        severity: report.status === 'fail' ? 'error' : 'warning',
        message: msg,
      });
    }
  };

  mapIssues('voice_query', input.voiceQuery);
  mapIssues('share_intent', input.shareIntent);
  mapIssues('location_suggestions', input.locationSuggestions);
  mapIssues('sms_ingestion', input.smsIngestion);

  if (input.voiceQueryRuntime && !input.voiceQueryRuntime.available) {
    issues.push({
      source: 'voice_query',
      severity: 'warning',
      message: `Voice runtime bridge unavailable (${input.voiceQueryRuntime.provider}): ${input.voiceQueryRuntime.detail}`,
    });
  }

  if (input.voiceQueryRuntime?.provider === 'native_android') {
    const voiceCapabilityGaps = [
      input.voiceQueryRuntime.supportsRecognizerAvailabilityCheck === false ? 'recognizer availability check' : null,
      input.voiceQueryRuntime.recognizerAvailable === false ? 'speech recognizer service' : null,
      input.voiceQueryRuntime.recognizerIntentAvailable === false ? 'recognizer capture intent' : null,
    ].filter(Boolean) as string[];
    voiceCaptureSupport.gapCount = voiceCapabilityGaps.length;

    if (voiceCapabilityGaps.length > 0) {
      issues.push({
        source: 'voice_query',
        severity: 'warning',
        message: `Android voice runtime capability gaps detected (${voiceCapabilityGaps.join(', ')}).`,
      });
    }
  }

  if (input.shareIntentRuntime && !input.shareIntentRuntime.available) {
    issues.push({
      source: 'share_intent',
      severity: 'warning',
      message: `Share-intent runtime bridge unavailable (${input.shareIntentRuntime.provider}): ${input.shareIntentRuntime.detail}`,
    });
  }

  if (input.shareIntentRuntime?.available && input.shareIntentRuntime.provider === 'native_android') {
    const shareCapabilityGaps = [
      shareCaptureSupport.sendMultiple !== 'pass' ? 'SEND_MULTIPLE' : null,
      shareCaptureSupport.processText !== 'pass' ? 'PROCESS_TEXT' : null,
      shareCaptureSupport.clipData !== 'pass' ? 'CLIP_DATA' : null,
      shareCaptureSupport.subjectFallback !== 'pass' ? 'EXTRA_SUBJECT fallback' : null,
    ].filter(Boolean) as string[];
    shareCaptureSupport.gapCount = shareCapabilityGaps.length;

    if (shareCapabilityGaps.length > 0) {
      issues.push({
        source: 'share_intent',
        severity: 'warning',
        message: `Native Android share capture coverage is incomplete (${shareCapabilityGaps.join(', ')}).`,
      });
    }
  }

  if (input.smsEventSourceRuntime && !input.smsEventSourceRuntime.available) {
    const smsAutoExpected = (input.smsIngestion?.mode ?? 'manual') !== 'manual';
    issues.push({
      source: 'sms_ingestion',
      severity: smsAutoExpected ? 'error' : 'warning',
      message: `SMS event source runtime bridge unavailable (${input.smsEventSourceRuntime.provider}): ${input.smsEventSourceRuntime.detail}`,
    });
  }

  if (
    input.smsEventSourceRuntime?.available
    && typeof input.smsEventSourceRuntime.capturedBacklogCount === 'number'
    && input.smsEventSourceRuntime.capturedBacklogCount >= SMS_CAPTURE_BACKLOG_WARN_THRESHOLD
  ) {
    const smsAssistedMode = (input.smsIngestion?.mode ?? 'manual') !== 'manual';
    const backlogCount = input.smsEventSourceRuntime.capturedBacklogCount;
    const severeBacklog = smsAssistedMode && backlogCount >= SMS_CAPTURE_BACKLOG_HOLD_THRESHOLD;
    issues.push({
      source: 'sms_ingestion',
      severity: severeBacklog ? 'error' : 'warning',
      message: `Android SMS receiver capture backlog is ${backlogCount} event(s); ingestion may be lagging behind live SMS receipts.`,
    });
  }

  if (
    input.smsEventSourceRuntime?.available
    && input.smsEventSourceRuntime.receiverCaptureSupported === true
    && input.smsEventSourceRuntime.receiverRegistered === false
  ) {
    issues.push({
      source: 'sms_ingestion',
      severity: 'warning',
      message: 'Android SMS receiver capture is supported but receiver is not registered; live SMS capture backlog will not fill.',
    });
  }

  if (input.smsEventSourceRuntime?.provider === 'native_android') {
    const smsCapabilityGaps = [
      input.smsEventSourceRuntime.receiverCaptureSupported === false ? 'receiver capture support' : null,
      input.smsEventSourceRuntime.receiverCaptureSupported === true
      && input.smsEventSourceRuntime.receiverRegistered === false
        ? 'receiver registration' : null,
      typeof input.smsEventSourceRuntime.capturedBacklogCount === 'number'
      && input.smsEventSourceRuntime.capturedBacklogCount >= SMS_CAPTURE_BACKLOG_WARN_THRESHOLD
        ? 'capture backlog health' : null,
    ].filter(Boolean) as string[];
    smsCaptureSupport.gapCount = smsCapabilityGaps.length;
  }

  if (input.locationSuggestionsRuntime && !input.locationSuggestionsRuntime.available) {
    issues.push({
      source: 'location_suggestions',
      severity: 'warning',
      message: `Location runtime bridge unavailable (${input.locationSuggestionsRuntime.provider}): ${input.locationSuggestionsRuntime.detail}`,
    });
  }

  if (input.locationSuggestionsRuntime?.provider === 'native_android') {
    const locationCapabilityGaps = [
      input.locationSuggestionsRuntime.locationManagerAvailable === false ? 'LocationManager' : null,
      input.locationSuggestionsRuntime.supportsProviderStatusCheck === false ? 'provider status check' : null,
      input.locationSuggestionsRuntime.gpsProviderEnabled === false
      && input.locationSuggestionsRuntime.networkProviderEnabled === false
      && input.locationSuggestionsRuntime.passiveProviderEnabled === false
        ? 'all providers disabled' : null,
    ].filter(Boolean) as string[];
    locationProviderSupport.gapCount = locationCapabilityGaps.length;

    if (locationCapabilityGaps.length > 0) {
      issues.push({
        source: 'location_suggestions',
        severity: 'warning',
        message: `Android location runtime capability gaps detected (${locationCapabilityGaps.join(', ')}).`,
      });
    }
  }

  if (input.voiceQueryRuntime?.available && input.voiceQueryRuntime.permissionGranted === false) {
    issues.push({
      source: 'voice_query',
      severity: 'warning',
      message: 'Voice runtime permission is not granted on device (microphone access blocked/denied).',
    });
    if (input.voiceQueryRuntime.permissionRequestSupported === false) {
      issues.push({
        source: 'voice_query',
        severity: 'warning',
        message: 'Voice runtime permission request path is unavailable on device (cannot prompt microphone permission from app).',
      });
      permissionRequestSupport.gapCount += 1;
    }
  }

  if (input.locationSuggestionsRuntime?.available && input.locationSuggestionsRuntime.permissionGranted === false) {
    issues.push({
      source: 'location_suggestions',
      severity: 'warning',
      message: 'Location runtime permission is not granted on device (location access blocked/denied).',
    });
    if (input.locationSuggestionsRuntime.permissionRequestSupported === false) {
      issues.push({
        source: 'location_suggestions',
        severity: 'warning',
        message: 'Location runtime permission request path is unavailable on device (cannot prompt location permission from app).',
      });
      permissionRequestSupport.gapCount += 1;
    }
  }

  if (input.smsEventSourceRuntime?.available && input.smsEventSourceRuntime.permissionGranted === false && (input.smsIngestion?.mode ?? 'manual') !== 'manual') {
    issues.push({
      source: 'sms_ingestion',
      severity: 'error',
      message: 'SMS runtime permission is not granted on device while Verified/Auto SMS ingestion is enabled.',
    });
    if (input.smsEventSourceRuntime.permissionRequestSupported === false) {
      issues.push({
        source: 'sms_ingestion',
        severity: 'error',
        message: 'SMS runtime permission request path is unavailable on device while Verified/Auto SMS ingestion is enabled.',
      });
      permissionRequestSupport.gapCount += 1;
    }
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warning');
  const decision: DeviceIntakeProgramHealthReport['decision'] = hasError ? 'hold' : hasWarn ? 'rollout_limited' : 'rollout';
  const status: DeviceIntakeProgramHealthReport['status'] =
    decision === 'hold' ? 'fail' : decision === 'rollout_limited' ? 'warn' : 'pass';

  const recommendedActions = [...new Set([
    ...(checks.smsIngestion === 'fail' || checks.smsIngestion === 'warn' ? ['Stabilize SMS permission/mode flow before relying on SMS-assisted post-transaction nudges.'] : []),
    ...(checks.voiceQuery !== 'pass' ? ['Improve voice merchant extraction before broadening voice query entry points.'] : []),
    ...(checks.shareIntent !== 'pass' ? ['Improve share-intent parsing/rejection handling before wider share targets rollout.'] : []),
    ...(checks.locationSuggestions !== 'pass' ? ['Tune location suggestion ranking/fallbacks before enabling location prompts broadly.'] : []),
    ...(runtimeBridges.voiceQuery !== 'pass' ? ['Wire and verify the native voice-capture bridge before promoting voice query entry beyond fallback mode.'] : []),
    ...(runtimeBridges.shareIntent !== 'pass' ? ['Wire and verify native share-intent bridge targets before broad share rollout.'] : []),
    ...(runtimeBridges.locationSuggestions !== 'pass' ? ['Wire and verify native location bridge behavior before broadening location-based recommendation prompts.'] : []),
    ...(runtimeBridges.smsEventSource !== 'pass' ? ['Wire and verify Android SMS source bridge before enabling verified/auto SMS ingestion at scale.'] : []),
    ...(input.voiceQueryRuntime?.available && input.voiceQueryRuntime.permissionGranted === false ? ['Request and verify microphone permission before promoting voice query beyond typed fallback.'] : []),
    ...(input.voiceQueryRuntime?.available && input.voiceQueryRuntime.permissionGranted === false && input.voiceQueryRuntime.permissionRequestSupported === false
      ? ['Add or restore an in-app microphone permission request path before promoting voice query beyond typed fallback.']
      : []),
    ...(input.voiceQueryRuntime?.provider === 'native_android' && voiceCaptureSupport.gapCount > 0
      ? ['Complete Android voice runtime capability coverage (speech recognizer service + recognizer capture intent) before broad voice-query QA signoff.']
      : []),
    ...(input.locationSuggestionsRuntime?.available && input.locationSuggestionsRuntime.permissionGranted === false ? ['Request and verify device location permission before enabling location-based recommendation prompts broadly.'] : []),
    ...(input.locationSuggestionsRuntime?.available && input.locationSuggestionsRuntime.permissionGranted === false && input.locationSuggestionsRuntime.permissionRequestSupported === false
      ? ['Add or restore an in-app location permission request path before enabling location-based recommendation prompts broadly.']
      : []),
    ...(input.locationSuggestionsRuntime?.provider === 'native_android' && locationProviderSupport.gapCount > 0
      ? ['Complete Android location runtime capability coverage (provider status checks / enabled provider availability) before broad location-flow QA signoff.']
      : []),
    ...(input.smsEventSourceRuntime?.available && input.smsEventSourceRuntime.permissionGranted === false && (input.smsIngestion?.mode ?? 'manual') !== 'manual'
      ? ['Request and verify Android SMS permission before enabling verified/auto SMS ingestion at scale.']
      : []),
    ...(input.smsEventSourceRuntime?.available
      && input.smsEventSourceRuntime.permissionGranted === false
      && (input.smsIngestion?.mode ?? 'manual') !== 'manual'
      && input.smsEventSourceRuntime.permissionRequestSupported === false
      ? ['Add or restore an in-app Android SMS permission request path before enabling verified/auto SMS ingestion at scale.']
      : []),
    ...(input.smsEventSourceRuntime?.available
      && typeof input.smsEventSourceRuntime.capturedBacklogCount === 'number'
      && input.smsEventSourceRuntime.capturedBacklogCount >= SMS_CAPTURE_BACKLOG_WARN_THRESHOLD
      ? ['Drain and monitor the Android SMS receiver capture backlog before trusting SMS-assisted nudges/verification freshness.']
      : []),
    ...(input.smsEventSourceRuntime?.available
      && input.smsEventSourceRuntime.receiverCaptureSupported === true
      && input.smsEventSourceRuntime.receiverRegistered === false
      ? ['Restore/register the Android SMS broadcast receiver so live SMS capture backlog can populate for verified/auto ingestion.']
      : []),
    ...(input.smsEventSourceRuntime?.provider === 'native_android' && smsCaptureSupport.gapCount > 0
      ? ['Complete Android SMS runtime capture coverage (receiver support/registration + backlog health) before broad verified/auto SMS QA signoff.']
      : []),
    ...(input.shareIntentRuntime?.available
      && input.shareIntentRuntime.provider === 'native_android'
      && shareCaptureSupport.gapCount > 0
      ? ['Complete Android share-intent capture coverage (SEND_MULTIPLE / PROCESS_TEXT / ClipData / subject fallback) before broad share-target QA signoff.']
      : []),
  ])];

  return {
    generatedAt: now.toISOString(),
    status,
    decision,
    checks,
    runtimeBridges,
    permissionRequestSupport,
    smsCaptureSupport,
    shareCaptureSupport,
    voiceCaptureSupport,
    locationProviderSupport,
    issues,
    recommendedActions,
  };
}
