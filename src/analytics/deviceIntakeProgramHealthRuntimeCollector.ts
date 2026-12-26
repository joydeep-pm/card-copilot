import {
  buildDeviceIntakeProgramHealthReport,
  type DeviceIntakeProgramHealthReport,
} from '@/analytics/deviceIntakeProgramHealth';
import {
  collectDeviceIntakeRuntimeSnapshot,
  type DeviceIntakeRuntimeSnapshot,
  type DeviceIntakeRuntimeSnapshotFetcherOverrides,
} from '@/analytics/deviceIntakeRuntimeSnapshot';
import type { SmsIngestionOpsHealthReport } from '@/remote/connectors/smsIngestionOpsHealth';
import type { LocationSuggestionOpsHealthReport } from '@/hooks/locationSuggestionOpsHealth';
import type { ShareIntentIntakeAuditReport } from '@/ui/components/shareIntentIntakeAudit';
import type { VoiceQueryReadinessAuditReport } from '@/ui/components/voiceQueryReadinessAudit';

export interface DeviceIntakeProgramHealthRuntimeCollected {
  runtimeSnapshot: DeviceIntakeRuntimeSnapshot;
  programHealth: DeviceIntakeProgramHealthReport;
}

export async function collectDeviceIntakeProgramHealthWithRuntime(input: {
  voiceQuery?: VoiceQueryReadinessAuditReport | null;
  shareIntent?: ShareIntentIntakeAuditReport | null;
  locationSuggestions?: LocationSuggestionOpsHealthReport | null;
  smsIngestion?: SmsIngestionOpsHealthReport | null;
  fetchers?: DeviceIntakeRuntimeSnapshotFetcherOverrides;
  now?: Date;
}): Promise<DeviceIntakeProgramHealthRuntimeCollected> {
  const runtimeSnapshot = await collectDeviceIntakeRuntimeSnapshot({
    now: input.now,
    fetchers: input.fetchers,
  });

  const programHealth = buildDeviceIntakeProgramHealthReport({
    voiceQuery: input.voiceQuery,
    shareIntent: input.shareIntent,
    locationSuggestions: input.locationSuggestions,
    smsIngestion: input.smsIngestion,
    voiceQueryRuntime: runtimeSnapshot.voiceQuery,
    shareIntentRuntime: runtimeSnapshot.shareIntent,
    locationSuggestionsRuntime: runtimeSnapshot.locationSuggestions,
    smsEventSourceRuntime: runtimeSnapshot.smsEventSource,
    now: input.now,
  });

  return {
    runtimeSnapshot,
    programHealth,
  };
}

