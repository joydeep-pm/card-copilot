import { collectDeviceIntakeProgramHealthWithRuntime } from '@/analytics/deviceIntakeProgramHealthRuntimeCollector';
import type { VoiceQueryReadinessAuditReport } from '@/ui/components/voiceQueryReadinessAudit';
import type { ShareIntentIntakeAuditReport } from '@/ui/components/shareIntentIntakeAudit';
import type { LocationSuggestionOpsHealthReport } from '@/hooks/locationSuggestionOpsHealth';
import type { SmsIngestionOpsHealthReport } from '@/remote/connectors/smsIngestionOpsHealth';

const voice: VoiceQueryReadinessAuditReport = {
  generatedAt: new Date(0).toISOString(),
  total: 10,
  readinessCounts: { ready: 8, merchant_missing: 2, empty: 0 },
  normalizedShare: 0.4,
  amountDetectedShare: 0.5,
  channelDetectedShare: 0.2,
  topReasons: [],
  status: 'pass',
  issues: [],
};

const share: ShareIntentIntakeAuditReport = {
  generatedAt: new Date(0).toISOString(),
  total: 10,
  qualityCounts: { high: 5, medium: 3, low: 2, reject: 0 },
  hasAmountShare: 0.5,
  hasChannelShare: 0.2,
  topReasonCodes: [],
  status: 'pass',
  issues: [],
};

const location: LocationSuggestionOpsHealthReport = {
  generatedAt: new Date(0).toISOString(),
  totalRequests: 10,
  fallbackShare: 0.1,
  averageSuggestionCount: 2.2,
  emptyResultShare: 0.05,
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
  latestRun: { created: 3, scanned: 4, duplicates: 0, ambiguous: 0, failed: 0 },
  issues: [],
  recommendedActions: [],
};

describe('analytics/deviceIntakeProgramHealthRuntimeCollector', () => {
  it('builds program health from collected runtime snapshots', async () => {
    const result = await collectDeviceIntakeProgramHealthWithRuntime({
      now: new Date(0),
      voiceQuery: voice,
      shareIntent: share,
      locationSuggestions: location,
      smsIngestion: sms,
      fetchers: {
        voiceQuery: async () => ({ available: true, provider: 'native_android', detail: 'ok', permissionGranted: true }),
        shareIntent: async () => ({
          available: true,
          provider: 'native_android',
          detail: 'ok',
          supportsSendMultiple: true,
          supportsProcessText: true,
          supportsClipData: true,
          supportsSubjectFallback: true,
        }),
        locationSuggestions: async () => ({ available: true, provider: 'native_android', detail: 'ok', permissionGranted: true }),
        smsEventSource: async () => ({ available: true, provider: 'native_android', detail: 'ok', permissionGranted: true }),
      },
    });

    expect(result.runtimeSnapshot.generatedAt).toBe(new Date(0).toISOString());
    expect(result.programHealth.status).toBe('pass');
    expect(result.programHealth.runtimeBridges.smsEventSource).toBe('pass');
  });
});
