import { buildDeviceIntakeProgramHealthReport } from '@/analytics/deviceIntakeProgramHealth';
import type { VoiceQueryReadinessAuditReport } from '@/ui/components/voiceQueryReadinessAudit';
import type { ShareIntentIntakeAuditReport } from '@/ui/components/shareIntentIntakeAudit';
import type { LocationSuggestionOpsHealthReport } from '@/hooks/locationSuggestionOpsHealth';
import type { SmsIngestionOpsHealthReport } from '@/remote/connectors/smsIngestionOpsHealth';

const voice: VoiceQueryReadinessAuditReport = {
  generatedAt: new Date(0).toISOString(),
  total: 10,
  readinessCounts: { ready: 8, merchant_missing: 2, empty: 0 },
  normalizedShare: 0.5,
  amountDetectedShare: 0.4,
  channelDetectedShare: 0.3,
  topReasons: [],
  status: 'pass',
  issues: [],
};

const share: ShareIntentIntakeAuditReport = {
  generatedAt: new Date(0).toISOString(),
  total: 10,
  qualityCounts: { high: 4, medium: 4, low: 2, reject: 0 },
  hasAmountShare: 0.4,
  hasChannelShare: 0.1,
  topReasonCodes: [],
  status: 'pass',
  issues: [],
};

const location: LocationSuggestionOpsHealthReport = {
  generatedAt: new Date(0).toISOString(),
  totalRequests: 10,
  fallbackShare: 0.2,
  averageSuggestionCount: 2.8,
  emptyResultShare: 0.1,
  topRankingReasons: [],
  status: 'pass',
  issues: [],
};

const sms: SmsIngestionOpsHealthReport = {
  generatedAt: new Date(0).toISOString(),
  status: 'pass',
  decision: 'run',
  mode: 'auto',
  connectorConnected: true,
  permissionIssue: false,
  latestRun: { created: 2, scanned: 3, duplicates: 0, ambiguous: 1, failed: 0 },
  issues: [],
  recommendedActions: [],
};

describe('analytics/deviceIntakeProgramHealth', () => {
  it('rolls up healthy device intake reports', () => {
    const report = buildDeviceIntakeProgramHealthReport({
      voiceQuery: voice,
      shareIntent: share,
      locationSuggestions: location,
      smsIngestion: sms,
      voiceQueryRuntime: { available: true, provider: 'native_android', detail: 'ok' },
      shareIntentRuntime: {
        available: true,
        provider: 'native_android',
        detail: 'ok',
        supportsSendMultiple: true,
        supportsProcessText: true,
        supportsClipData: true,
        supportsSubjectFallback: true,
      },
      locationSuggestionsRuntime: { available: true, provider: 'native_android', detail: 'ok' },
      smsEventSourceRuntime: { available: true, provider: 'native_android', detail: 'ok' },
    });
    expect(report.status).toBe('pass');
    expect(report.decision).toBe('rollout');
    expect(report.runtimeBridges).toEqual({
      voiceQuery: 'pass',
      shareIntent: 'pass',
      locationSuggestions: 'pass',
      smsEventSource: 'pass',
    });
    expect(report.permissionRequestSupport).toEqual({
      voiceQuery: 'missing',
      locationSuggestions: 'missing',
      smsEventSource: 'missing',
      gapCount: 0,
    });
  });

  it('holds when one child report fails', () => {
    const report = buildDeviceIntakeProgramHealthReport({
      voiceQuery: { ...voice, status: 'fail', issues: ['Voice merchant extraction failure is high (80% merchant-missing).'] },
      shareIntent: share,
      locationSuggestions: location,
      smsIngestion: sms,
    });
    expect(report.status).toBe('fail');
    expect(report.decision).toBe('hold');
    expect(report.issues.some((i) => i.source === 'voice_query')).toBe(true);
  });

  it('warns when voice/share native bridges are unavailable even if audits are healthy', () => {
    const report = buildDeviceIntakeProgramHealthReport({
      voiceQuery: voice,
      shareIntent: share,
      locationSuggestions: location,
      smsIngestion: { ...sms, mode: 'manual' },
      voiceQueryRuntime: { available: false, provider: 'none', detail: 'fallback only' },
      shareIntentRuntime: { available: false, provider: 'none', detail: 'deeplink only' },
      locationSuggestionsRuntime: { available: false, provider: 'none', detail: 'expo fallback only' },
      smsEventSourceRuntime: { available: false, provider: 'sample_fallback', detail: 'sample data' },
    });

    expect(report.status).toBe('warn');
    expect(report.decision).toBe('rollout_limited');
    expect(report.runtimeBridges.voiceQuery).toBe('warn');
    expect(report.runtimeBridges.shareIntent).toBe('warn');
    expect(report.runtimeBridges.locationSuggestions).toBe('warn');
    expect(report.runtimeBridges.smsEventSource).toBe('warn');
    expect(report.issues.some((i) => i.message.includes('Voice runtime bridge unavailable'))).toBe(true);
    expect(report.issues.some((i) => i.message.includes('Share-intent runtime bridge unavailable'))).toBe(true);
    expect(report.issues.some((i) => i.message.includes('Location runtime bridge unavailable'))).toBe(true);
  });

  it('holds when SMS auto ingestion depends on a missing SMS native source bridge', () => {
    const report = buildDeviceIntakeProgramHealthReport({
      voiceQuery: voice,
      shareIntent: share,
      locationSuggestions: location,
      smsIngestion: { ...sms, mode: 'auto' },
      smsEventSourceRuntime: { available: false, provider: 'sample_fallback', detail: 'sample fallback active' },
    });

    expect(report.status).toBe('fail');
    expect(report.decision).toBe('hold');
    expect(report.issues.some((i) => i.source === 'sms_ingestion' && i.severity === 'error')).toBe(true);
    expect(report.recommendedActions.some((x) => x.includes('Android SMS source bridge'))).toBe(true);
  });

  it('holds when SMS auto ingestion bridge is available but SMS permission is denied', () => {
    const report = buildDeviceIntakeProgramHealthReport({
      voiceQuery: voice,
      shareIntent: share,
      locationSuggestions: location,
      smsIngestion: { ...sms, mode: 'auto' },
      smsEventSourceRuntime: { available: true, provider: 'native_android', detail: 'ok', permissionGranted: false },
    });

    expect(report.status).toBe('fail');
    expect(report.decision).toBe('hold');
    expect(report.issues.some((i) => i.message.includes('SMS runtime permission is not granted'))).toBe(true);
    expect(report.recommendedActions.some((x) => x.includes('Android SMS permission'))).toBe(true);
  });

  it('warns when voice/location bridges exist but runtime permissions are denied', () => {
    const report = buildDeviceIntakeProgramHealthReport({
      voiceQuery: voice,
      shareIntent: share,
      locationSuggestions: location,
      smsIngestion: { ...sms, mode: 'manual' },
      voiceQueryRuntime: { available: true, provider: 'native_android', detail: 'ok', permissionGranted: false },
      shareIntentRuntime: { available: true, provider: 'native_android', detail: 'ok' },
      locationSuggestionsRuntime: { available: true, provider: 'native_android', detail: 'ok', permissionGranted: false },
      smsEventSourceRuntime: { available: true, provider: 'native_android', detail: 'ok', permissionGranted: true },
    });

    expect(report.status).toBe('warn');
    expect(report.decision).toBe('rollout_limited');
    expect(report.issues.some((i) => i.message.includes('Voice runtime permission is not granted'))).toBe(true);
    expect(report.issues.some((i) => i.message.includes('Location runtime permission is not granted'))).toBe(true);
    expect(report.recommendedActions.some((x) => x.includes('microphone permission'))).toBe(true);
    expect(report.recommendedActions.some((x) => x.includes('location permission'))).toBe(true);
  });

  it('tracks permission-request capability gaps when denied permissions cannot be requested in-app', () => {
    const report = buildDeviceIntakeProgramHealthReport({
      voiceQuery: voice,
      shareIntent: share,
      locationSuggestions: location,
      smsIngestion: { ...sms, mode: 'auto' },
      voiceQueryRuntime: {
        available: true,
        provider: 'native_android',
        detail: 'ok',
        permissionGranted: false,
        permissionRequestSupported: false,
      },
      shareIntentRuntime: { available: true, provider: 'native_android', detail: 'ok' },
      locationSuggestionsRuntime: {
        available: true,
        provider: 'native_android',
        detail: 'ok',
        permissionGranted: false,
        permissionRequestSupported: false,
      },
      smsEventSourceRuntime: {
        available: true,
        provider: 'native_android',
        detail: 'ok',
        permissionGranted: false,
        permissionRequestSupported: false,
      },
    });

    expect(report.permissionRequestSupport.gapCount).toBe(3);
    expect(report.permissionRequestSupport.voiceQuery).toBe('warn');
    expect(report.permissionRequestSupport.locationSuggestions).toBe('warn');
    expect(report.permissionRequestSupport.smsEventSource).toBe('warn');
    expect(report.issues.some((i) => i.message.includes('permission request path is unavailable'))).toBe(true);
    expect(report.recommendedActions.some((x) => x.includes('restore an in-app Android SMS permission request path'))).toBe(true);
  });

  it('warns when Android SMS receiver capture backlog grows even with an available SMS bridge', () => {
    const report = buildDeviceIntakeProgramHealthReport({
      voiceQuery: voice,
      shareIntent: share,
      locationSuggestions: location,
      smsIngestion: { ...sms, mode: 'manual' },
      smsEventSourceRuntime: {
        available: true,
        provider: 'native_android',
        detail: 'ok',
        permissionGranted: true,
        receiverCaptureSupported: true,
        receiverRegistered: true,
        capturedBacklogCount: 7,
      },
    });

    expect(report.status).toBe('warn');
    expect(report.decision).toBe('rollout_limited');
    expect(report.smsCaptureSupport?.gapCount).toBe(1);
    expect(report.smsCaptureSupport?.backlogHealthy).toBe('warn');
    expect(report.issues.some((i) => i.message.includes('receiver capture backlog is 7'))).toBe(true);
    expect(report.recommendedActions.some((x) => x.includes('capture backlog'))).toBe(true);
    expect(report.recommendedActions.some((x) => x.includes('SMS runtime capture coverage'))).toBe(true);
  });

  it('holds when SMS auto mode has a severe Android SMS receiver capture backlog', () => {
    const report = buildDeviceIntakeProgramHealthReport({
      voiceQuery: voice,
      shareIntent: share,
      locationSuggestions: location,
      smsIngestion: { ...sms, mode: 'auto' },
      smsEventSourceRuntime: {
        available: true,
        provider: 'native_android',
        detail: 'ok',
        permissionGranted: true,
        receiverCaptureSupported: true,
        receiverRegistered: true,
        capturedBacklogCount: 32,
      },
    });

    expect(report.status).toBe('fail');
    expect(report.decision).toBe('hold');
    expect(report.issues.some((i) => i.severity === 'error' && i.message.includes('receiver capture backlog'))).toBe(true);
  });

  it('warns when native Android share-intent capture capability coverage is incomplete', () => {
    const report = buildDeviceIntakeProgramHealthReport({
      voiceQuery: voice,
      shareIntent: share,
      locationSuggestions: location,
      smsIngestion: { ...sms, mode: 'manual' },
      shareIntentRuntime: {
        available: true,
        provider: 'native_android',
        detail: 'ok',
        supportsSendMultiple: true,
        supportsProcessText: false,
        supportsClipData: true,
        supportsSubjectFallback: false,
      },
    });

    expect(report.status).toBe('warn');
    expect(report.shareCaptureSupport?.gapCount).toBe(2);
    expect(report.issues.some((i) => i.message.includes('share capture coverage is incomplete'))).toBe(true);
    expect(report.recommendedActions.some((x) => x.includes('share-intent capture coverage'))).toBe(true);
  });

  it('warns when native Android voice runtime capability coverage is incomplete', () => {
    const report = buildDeviceIntakeProgramHealthReport({
      voiceQuery: voice,
      shareIntent: share,
      locationSuggestions: location,
      smsIngestion: { ...sms, mode: 'manual' },
      voiceQueryRuntime: {
        available: false,
        provider: 'native_android',
        detail: 'speech recognizer unavailable',
        permissionGranted: true,
        recognizerAvailable: false,
        recognizerIntentAvailable: false,
        supportsRecognizerAvailabilityCheck: true,
      },
      shareIntentRuntime: {
        available: true,
        provider: 'native_android',
        detail: 'ok',
        supportsSendMultiple: true,
        supportsProcessText: true,
        supportsClipData: true,
        supportsSubjectFallback: true,
      },
    });

    expect(report.status).toBe('warn');
    expect(report.voiceCaptureSupport?.gapCount).toBe(2);
    expect(report.issues.some((i) => i.message.includes('voice runtime capability gaps'))).toBe(true);
    expect(report.recommendedActions.some((x) => x.includes('voice runtime capability coverage'))).toBe(true);
  });

  it('warns when native Android location runtime capability coverage is incomplete', () => {
    const report = buildDeviceIntakeProgramHealthReport({
      voiceQuery: voice,
      shareIntent: share,
      locationSuggestions: location,
      smsIngestion: { ...sms, mode: 'manual' },
      locationSuggestionsRuntime: {
        available: false,
        provider: 'native_android',
        detail: 'providers disabled',
        permissionGranted: true,
        locationManagerAvailable: true,
        gpsProviderEnabled: false,
        networkProviderEnabled: false,
        passiveProviderEnabled: false,
        supportsProviderStatusCheck: true,
      },
    });

    expect(report.status).toBe('warn');
    expect(report.locationProviderSupport?.gapCount).toBe(1);
    expect(report.issues.some((i) => i.message.includes('location runtime capability gaps'))).toBe(true);
    expect(report.recommendedActions.some((x) => x.includes('location runtime capability coverage'))).toBe(true);
  });
});
