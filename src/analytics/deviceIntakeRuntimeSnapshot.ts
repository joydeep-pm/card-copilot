import {
  fetchVoiceQueryRuntimeInfoFromNative,
  type VoiceQueryRuntimeInfo,
} from '@/ui/components/voiceQueryRuntimeBridge';
import {
  fetchShareIntentRuntimeInfoFromNative,
  type ShareIntentRuntimeInfo,
} from '@/ui/components/shareIntentRuntimeBridge';
import {
  fetchLocationRuntimeBridgeInfoFromNative,
  type LocationRuntimeBridgeInfo,
} from '@/hooks/locationRuntimeBridge';
import {
  fetchSmsEventSourceRuntimeInfoFromNative,
  type SmsEventSourceRuntimeInfo,
} from '@/remote/connectors/smsEventSource';

export interface DeviceIntakeRuntimeSnapshot {
  generatedAt: string;
  voiceQuery: VoiceQueryRuntimeInfo;
  shareIntent: ShareIntentRuntimeInfo;
  locationSuggestions: LocationRuntimeBridgeInfo;
  smsEventSource: SmsEventSourceRuntimeInfo;
}

export interface DeviceIntakeRuntimeSnapshotFetcherOverrides {
  voiceQuery?: () => Promise<VoiceQueryRuntimeInfo>;
  shareIntent?: () => Promise<ShareIntentRuntimeInfo>;
  locationSuggestions?: () => Promise<LocationRuntimeBridgeInfo>;
  smsEventSource?: () => Promise<SmsEventSourceRuntimeInfo>;
}

function normalizeFailureInfo<T extends { available: boolean; provider: string; detail?: string }>(
  fallback: T,
  error: unknown,
  label: string
): T {
  const detail = error instanceof Error ? error.message : String(error);
  return {
    ...fallback,
    available: false,
    detail: `${label} runtime probe failed: ${detail}`,
  };
}

export async function collectDeviceIntakeRuntimeSnapshot(
  input?: {
    now?: Date;
    fetchers?: DeviceIntakeRuntimeSnapshotFetcherOverrides;
  }
): Promise<DeviceIntakeRuntimeSnapshot> {
  const now = input?.now ?? new Date();
  const fetchers = input?.fetchers ?? {};

  const [voiceQuery, shareIntent, locationSuggestions, smsEventSource] = await Promise.all([
    (fetchers.voiceQuery ?? fetchVoiceQueryRuntimeInfoFromNative)().catch((error) =>
      normalizeFailureInfo(
        {
          available: false,
          provider: 'none' as const,
          detail: 'No native voice-capture bridge detected.',
        },
        error,
        'Voice'
      )
    ),
    (fetchers.shareIntent ?? fetchShareIntentRuntimeInfoFromNative)().catch((error) =>
      normalizeFailureInfo(
        {
          available: false,
          provider: 'none' as const,
          detail: 'No native share-intent bridge detected.',
        },
        error,
        'Share intent'
      )
    ),
    (fetchers.locationSuggestions ?? fetchLocationRuntimeBridgeInfoFromNative)().catch((error) =>
      normalizeFailureInfo(
        {
          available: false,
          provider: 'none' as const,
          detail: 'No native location bridge detected.',
        },
        error,
        'Location'
      )
    ),
    (fetchers.smsEventSource ?? fetchSmsEventSourceRuntimeInfoFromNative)().catch((error) =>
      normalizeFailureInfo(
        {
          available: false,
          provider: 'sample_fallback' as const,
          detail: 'No native SMS source bridge detected.',
        },
        error,
        'SMS'
      )
    ),
  ]);

  return {
    generatedAt: now.toISOString(),
    voiceQuery,
    shareIntent,
    locationSuggestions,
    smsEventSource,
  };
}

