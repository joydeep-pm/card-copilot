import { buildDeviceIntakeLaneRuntimeBundle } from '@/analytics/deviceIntakeLaneRuntimeBundle';
import type { VoiceQueryReadinessAuditReport } from '@/ui/components/voiceQueryReadinessAudit';
import type { ShareIntentIntakeAuditReport } from '@/ui/components/shareIntentIntakeAudit';
import type { LocationSuggestionOpsHealthReport } from '@/hooks/locationSuggestionOpsHealth';
import type { SmsIngestionOpsHealthReport } from '@/remote/connectors/smsIngestionOpsHealth';

const voice: VoiceQueryReadinessAuditReport = {
  generatedAt: new Date(0).toISOString(),
  total: 10,
  readinessCounts: { ready: 9, merchant_missing: 1, empty: 0 },
  normalizedShare: 0.3,
  amountDetectedShare: 0.6,
  channelDetectedShare: 0.4,
  topReasons: [],
  status: 'pass',
  issues: [],
};

const share: ShareIntentIntakeAuditReport = {
  generatedAt: new Date(0).toISOString(),
  total: 10,
  qualityCounts: { high: 6, medium: 3, low: 1, reject: 0 },
  hasAmountShare: 0.5,
  hasChannelShare: 0.2,
  topReasonCodes: [],
  status: 'pass',
  issues: [],
};

const location: LocationSuggestionOpsHealthReport = {
  generatedAt: new Date(0).toISOString(),
  totalRequests: 12,
  fallbackShare: 0.1,
  averageSuggestionCount: 2.3,
  emptyResultShare: 0.1,
  topRankingReasons: [],
  status: 'pass',
  issues: [],
};

const smsAuto: SmsIngestionOpsHealthReport = {
  generatedAt: new Date(0).toISOString(),
  status: 'pass',
  decision: 'run',
  mode: 'auto',
  connectorConnected: true,
  permissionIssue: false,
  latestRun: { created: 5, scanned: 6, duplicates: 0, ambiguous: 1, failed: 0 },
  issues: [],
  recommendedActions: [],
};

describe('analytics/deviceIntakeLaneRuntimeBundle', () => {
  it('builds a full lane runtime bundle and derives QA campaign', async () => {
    const bundle = await buildDeviceIntakeLaneRuntimeBundle({
      now: new Date(0),
      voiceQuery: voice,
      shareIntent: share,
      locationSuggestions: location,
      smsIngestion: smsAuto,
      runtimeFetchers: {
        voiceQuery: async () => ({
          available: true,
          provider: 'native_android',
          detail: 'ok',
          recognizerAvailable: true,
          recognizerIntentAvailable: true,
          supportsRecognizerAvailabilityCheck: true,
        }),
        shareIntent: async () => ({
          available: true,
          provider: 'native_android',
          detail: 'ok',
          supportsSendMultiple: true,
          supportsProcessText: true,
          supportsClipData: true,
          supportsSubjectFallback: true,
          hasPendingText: false,
        }),
        locationSuggestions: async () => ({
          available: true,
          provider: 'native_android',
          detail: 'ok',
          locationManagerAvailable: true,
          gpsProviderEnabled: true,
          networkProviderEnabled: true,
          passiveProviderEnabled: true,
          supportsProviderStatusCheck: true,
        }),
        smsEventSource: async () => ({
          available: true,
          provider: 'native_android',
          detail: 'ok',
          receiverCaptureSupported: true,
          receiverRegistered: true,
          capturedBacklogCount: 0,
        }),
      },
      runtimeQaTrend: {
        snapshots: 1,
        baselineTimestamp: 0,
        latestTimestamp: 0,
        baselineStatus: 'pass',
        latestStatus: 'pass',
        baselineFocusDriftCount: 0,
        latestFocusDriftCount: 0,
        baselineRuntimeErrorLineCount: 0,
        latestRuntimeErrorLineCount: 0,
        baselineMissingArtifactCount: 0,
        latestMissingArtifactCount: 0,
        issues: [],
        status: 'pass',
      },
      observabilityTrend: {
        snapshots: 1,
        latestTimestamp: 0,
        baselineTimestamp: 0,
        runtimeErrorDelta: 0,
        latestMissingDomains: [],
        baselineMissingDomains: [],
        staleMinutesDelta: 0,
        issues: [],
        status: 'pass',
      },
      securityPostureTrend: {
        snapshots: 1,
        latestTimestamp: 0,
        baselineTimestamp: 0,
        latestScore: 100,
        baselineScore: 100,
        scoreDelta: 0,
        latestStatus: 'healthy',
        baselineStatus: 'healthy',
        criticalFindingsDelta: 0,
        issues: [],
        status: 'pass',
      },
      runtimeQaSmokeReport: {
        capturedAt: new Date(0).toISOString(),
        deviceSerial: 'abc',
        appId: 'com.cardcopilot.app',
        outDir: '/tmp/runtime-qa',
        artifacts: ['01-home.png'],
      },
      runtimeQaArtifactHealth: {
        appId: 'com.cardcopilot.app',
        capturedAt: new Date(0).toISOString(),
        status: 'pass',
        stepsCaptured: ['01-home'],
        runtimeErrorLines: [],
        focusedAppMismatches: [],
        missingExpectedArtifacts: [],
        issues: [],
      },
      runtimeQaObservabilityDigest: {
        generatedAt: 0,
        combinedStatus: 'pass',
        runtimeQa: {
          status: 'pass',
          stepsCaptured: 1,
          focusDriftCount: 0,
          runtimeErrorLineCount: 0,
          missingArtifactCount: 0,
          issueCounts: { error: 0, warning: 0 },
        },
        observability: {
          generatedAt: 0,
          analyticsSummary: { total: 0, byName: {}, latest: null },
          coverage: {
            totalEvents: 0,
            coveredDomains: [],
            missingDomains: ['consent', 'ingestion', 'recommendation', 'milestones', 'post_transaction', 'runtime'],
            domainCounts: {
              consent: 0,
              ingestion: 0,
              recommendation: 0,
              milestones: 0,
              post_transaction: 0,
              runtime: 0,
            },
          },
          runtimeErrors: { total: 0, bySeverity: {}, byCategory: {}, topFingerprints: [] },
          dataFreshness: { latestEventAt: null, staleMinutes: null },
        },
        recommendedActions: [],
      },
    });

    expect(bundle.runtimeCapabilitySummary.providers.voiceQuery.provider).toBe('native_android');
    expect(bundle.runtimeCapabilitySummary.permissionRequests.smsEventSource.supported).toBeUndefined();
    expect(bundle.runtimeCapabilitySummary.capabilityGaps.runtimeGapCount).toBeGreaterThanOrEqual(0);
    expect(bundle.runtimeCapabilitySummary.capabilityDetails.shareIntent.supportsProcessText).toBe(true);
    expect(bundle.runtimeCapabilitySummary.capabilityDetails.smsEventSource.receiverRegistered).toBe(true);
    expect(bundle.releaseGate.status).toBeDefined();
    expect(bundle.qaPlan.priority).toBeDefined();
    expect(bundle.qaCampaign.urgency).toBeDefined();
  });

  it('escalates when SMS auto mode lacks native SMS source bridge and runtime evidence is missing', async () => {
    const bundle = await buildDeviceIntakeLaneRuntimeBundle({
      voiceQuery: voice,
      shareIntent: share,
      locationSuggestions: location,
      smsIngestion: smsAuto,
      runtimeFetchers: {
        voiceQuery: async () => ({ available: true, provider: 'native_android', detail: 'ok' }),
        shareIntent: async () => ({ available: true, provider: 'native_android', detail: 'ok' }),
        locationSuggestions: async () => ({ available: true, provider: 'native_android', detail: 'ok' }),
        smsEventSource: async () => ({ available: false, provider: 'sample_fallback', detail: 'fallback only' }),
      },
    });

    expect(bundle.collectedProgram.programHealth.status).toBe('fail');
    expect(bundle.releaseGate.decision).toBe('hold');
    expect(bundle.runtimeCapabilitySummary.providers.smsEventSource.available).toBe(false);
    expect(bundle.runtimeCapabilitySummary.capabilityGaps.smsCaptureGapCount).toBeGreaterThanOrEqual(0);
    expect(bundle.qaPlan.priority).toBe('high');
    expect(bundle.qaCampaign.requiredFlows.some((f) => f.key === 'sms')).toBe(true);
    expect(bundle.qaCampaign.evidenceChecklist).toContain('sms-mode-matrix:manual,verified,auto');
  });
});
