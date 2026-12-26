import {
  collectDeviceIntakeProgramHealthWithRuntime,
  type DeviceIntakeProgramHealthRuntimeCollected,
} from '@/analytics/deviceIntakeProgramHealthRuntimeCollector';
import { buildDeviceIntakeReleaseGateReport, type DeviceIntakeReleaseGateReport } from '@/analytics/deviceIntakeReleaseGate';
import { buildDeviceIntakeQaPlan, type DeviceIntakeQaPlan } from '@/analytics/deviceIntakeQaPlan';
import { buildDeviceIntakeQaCampaign, type DeviceIntakeQaCampaign } from '@/analytics/deviceIntakeQaCampaign';
import {
  buildRuntimeQaEvidenceCompletenessReport,
  type RuntimeQaEvidenceCompletenessReport,
} from '@/qa/runtimeQaEvidenceCompleteness';
import { buildRuntimeQaReleaseGateReport, type RuntimeQaReleaseGateReport } from '@/analytics/runtimeQaReleaseGate';
import type { RuntimeQaObservabilityDigest } from '@/analytics/runtimeQaObservability';
import type { RuntimeQaArtifactHealth, RuntimeQaSmokeReport } from '@/qa/runtimeQaArtifacts';
import type { ObservabilityTrendReport } from '@/analytics/observabilityTrend';
import type { RuntimeQaTrendReport } from '@/analytics/runtimeQaTrend';
import type { SecurityPostureTrendReport } from '@/security/postureTrend';
import type { SmsIngestionOpsHealthReport } from '@/remote/connectors/smsIngestionOpsHealth';
import type { LocationSuggestionOpsHealthReport } from '@/hooks/locationSuggestionOpsHealth';
import type { ShareIntentIntakeAuditReport } from '@/ui/components/shareIntentIntakeAudit';
import type { VoiceQueryReadinessAuditReport } from '@/ui/components/voiceQueryReadinessAudit';
import type { DeviceIntakeRuntimeSnapshotFetcherOverrides } from '@/analytics/deviceIntakeRuntimeSnapshot';

export type { DeviceIntakeRuntimeSnapshotFetcherOverrides } from '@/analytics/deviceIntakeRuntimeSnapshot';

export interface DeviceIntakeRuntimeCapabilitySummary {
  generatedAt: string;
  providers: {
    voiceQuery: { provider: string; available: boolean };
    shareIntent: { provider: string; available: boolean };
    locationSuggestions: { provider: string; available: boolean };
    smsEventSource: { provider: string; available: boolean };
  };
  permissionRequests: {
    voiceQuery: { supported?: boolean; mechanism?: string; granted?: boolean };
    locationSuggestions: { supported?: boolean; mechanism?: string; granted?: boolean };
    smsEventSource: { supported?: boolean; mechanism?: string; granted?: boolean };
  };
  capabilityGaps: {
    permissionRequestGapCount: number;
    runtimeGapCount: number;
    shareCaptureGapCount: number;
    voiceCaptureGapCount: number;
    locationProviderGapCount: number;
    smsCaptureGapCount: number;
  };
  capabilityDetails: {
    shareIntent: {
      supportsSendMultiple?: boolean;
      supportsProcessText?: boolean;
      supportsClipData?: boolean;
      supportsSubjectFallback?: boolean;
      hasPendingText?: boolean;
      pendingTextLength?: number;
      lastCaptureAction?: string;
      lastCaptureSource?: string;
    };
    voiceQuery: {
      recognizerAvailable?: boolean;
      recognizerIntentAvailable?: boolean;
      supportsRecognizerAvailabilityCheck?: boolean;
    };
    locationSuggestions: {
      locationManagerAvailable?: boolean;
      gpsProviderEnabled?: boolean;
      networkProviderEnabled?: boolean;
      passiveProviderEnabled?: boolean;
      supportsProviderStatusCheck?: boolean;
      hasLastKnownLocation?: boolean;
    };
    smsEventSource: {
      nativeBridgeDetected?: boolean;
      receiverCaptureSupported?: boolean;
      receiverRegistered?: boolean;
      capturedBacklogCount?: number;
    };
  };
}

export interface DeviceIntakeLaneRuntimeBundle {
  collectedProgram: DeviceIntakeProgramHealthRuntimeCollected;
  runtimeCapabilitySummary: DeviceIntakeRuntimeCapabilitySummary;
  runtimeQaEvidence: RuntimeQaEvidenceCompletenessReport;
  runtimeQaReleaseGate: RuntimeQaReleaseGateReport;
  releaseGate: DeviceIntakeReleaseGateReport;
  qaPlan: DeviceIntakeQaPlan;
  qaCampaign: DeviceIntakeQaCampaign;
}

export async function buildDeviceIntakeLaneRuntimeBundle(input: {
  voiceQuery?: VoiceQueryReadinessAuditReport | null;
  shareIntent?: ShareIntentIntakeAuditReport | null;
  locationSuggestions?: LocationSuggestionOpsHealthReport | null;
  smsIngestion?: SmsIngestionOpsHealthReport | null;
  runtimeFetchers?: DeviceIntakeRuntimeSnapshotFetcherOverrides;
  runtimeQaSmokeReport?: RuntimeQaSmokeReport | null;
  runtimeQaArtifactHealth?: RuntimeQaArtifactHealth | null;
  runtimeQaObservabilityDigest?: RuntimeQaObservabilityDigest | null;
  runtimeQaRequiredSteps?: string[];
  runtimeQaTrend?: RuntimeQaTrendReport | null;
  observabilityTrend?: ObservabilityTrendReport | null;
  securityPostureTrend?: SecurityPostureTrendReport | null;
  now?: Date;
}): Promise<DeviceIntakeLaneRuntimeBundle> {
  const now = input.now ?? new Date();

  const collectedProgram = await collectDeviceIntakeProgramHealthWithRuntime({
    voiceQuery: input.voiceQuery,
    shareIntent: input.shareIntent,
    locationSuggestions: input.locationSuggestions,
    smsIngestion: input.smsIngestion,
    fetchers: input.runtimeFetchers,
    now,
  });

  const runtimeQaEvidence = buildRuntimeQaEvidenceCompletenessReport({
    smokeReport: input.runtimeQaSmokeReport,
    artifactHealth: input.runtimeQaArtifactHealth,
    observabilityDigest: input.runtimeQaObservabilityDigest,
    requiredSteps: input.runtimeQaRequiredSteps,
    now,
  });

  const runtimeQaReleaseGate = buildRuntimeQaReleaseGateReport({
    runtimeQaTrend: input.runtimeQaTrend,
    observabilityTrend: input.observabilityTrend,
    securityPostureTrend: input.securityPostureTrend,
    now,
  });

  const releaseGate = buildDeviceIntakeReleaseGateReport({
    deviceIntakeProgram: collectedProgram.programHealth,
    runtimeQaEvidence,
    runtimeQaReleaseGate,
    now,
  });

  const qaPlan = buildDeviceIntakeQaPlan({
    gate: releaseGate,
    deviceIntakeProgram: collectedProgram.programHealth,
    now,
  });

  const qaCampaign = buildDeviceIntakeQaCampaign({
    qaPlan,
    gate: releaseGate,
    deviceIntakeProgram: collectedProgram.programHealth,
    now,
  });

  const programHealth = collectedProgram.programHealth;
  const runtimeSnapshot = collectedProgram.runtimeSnapshot;
  const runtimeCapabilitySummary: DeviceIntakeRuntimeCapabilitySummary = {
    generatedAt: now.toISOString(),
    providers: {
      voiceQuery: {
        provider: runtimeSnapshot.voiceQuery.provider,
        available: runtimeSnapshot.voiceQuery.available,
      },
      shareIntent: {
        provider: runtimeSnapshot.shareIntent.provider,
        available: runtimeSnapshot.shareIntent.available,
      },
      locationSuggestions: {
        provider: runtimeSnapshot.locationSuggestions.provider,
        available: runtimeSnapshot.locationSuggestions.available,
      },
      smsEventSource: {
        provider: runtimeSnapshot.smsEventSource.provider,
        available: runtimeSnapshot.smsEventSource.available,
      },
    },
    permissionRequests: {
      voiceQuery: {
        supported: runtimeSnapshot.voiceQuery.permissionRequestSupported,
        mechanism: runtimeSnapshot.voiceQuery.permissionRequestMechanism,
        granted: runtimeSnapshot.voiceQuery.permissionGranted,
      },
      locationSuggestions: {
        supported: runtimeSnapshot.locationSuggestions.permissionRequestSupported,
        mechanism: runtimeSnapshot.locationSuggestions.permissionRequestMechanism,
        granted: runtimeSnapshot.locationSuggestions.permissionGranted,
      },
      smsEventSource: {
        supported: runtimeSnapshot.smsEventSource.permissionRequestSupported,
        mechanism: runtimeSnapshot.smsEventSource.permissionRequestMechanism,
        granted: runtimeSnapshot.smsEventSource.permissionGranted,
      },
    },
    capabilityGaps: {
      permissionRequestGapCount: programHealth.permissionRequestSupport.gapCount,
      runtimeGapCount:
        (programHealth.shareCaptureSupport?.gapCount ?? 0)
        + (programHealth.voiceCaptureSupport?.gapCount ?? 0)
        + (programHealth.locationProviderSupport?.gapCount ?? 0)
        + (programHealth.smsCaptureSupport?.gapCount ?? 0),
      shareCaptureGapCount: programHealth.shareCaptureSupport?.gapCount ?? 0,
      voiceCaptureGapCount: programHealth.voiceCaptureSupport?.gapCount ?? 0,
      locationProviderGapCount: programHealth.locationProviderSupport?.gapCount ?? 0,
      smsCaptureGapCount: programHealth.smsCaptureSupport?.gapCount ?? 0,
    },
    capabilityDetails: {
      shareIntent: {
        supportsSendMultiple: runtimeSnapshot.shareIntent.supportsSendMultiple,
        supportsProcessText: runtimeSnapshot.shareIntent.supportsProcessText,
        supportsClipData: runtimeSnapshot.shareIntent.supportsClipData,
        supportsSubjectFallback: runtimeSnapshot.shareIntent.supportsSubjectFallback,
        hasPendingText: runtimeSnapshot.shareIntent.hasPendingText,
        pendingTextLength: runtimeSnapshot.shareIntent.pendingTextLength,
        lastCaptureAction: runtimeSnapshot.shareIntent.lastCaptureAction,
        lastCaptureSource: runtimeSnapshot.shareIntent.lastCaptureSource,
      },
      voiceQuery: {
        recognizerAvailable: runtimeSnapshot.voiceQuery.recognizerAvailable,
        recognizerIntentAvailable: runtimeSnapshot.voiceQuery.recognizerIntentAvailable,
        supportsRecognizerAvailabilityCheck: runtimeSnapshot.voiceQuery.supportsRecognizerAvailabilityCheck,
      },
      locationSuggestions: {
        locationManagerAvailable: runtimeSnapshot.locationSuggestions.locationManagerAvailable,
        gpsProviderEnabled: runtimeSnapshot.locationSuggestions.gpsProviderEnabled,
        networkProviderEnabled: runtimeSnapshot.locationSuggestions.networkProviderEnabled,
        passiveProviderEnabled: runtimeSnapshot.locationSuggestions.passiveProviderEnabled,
        supportsProviderStatusCheck: runtimeSnapshot.locationSuggestions.supportsProviderStatusCheck,
        hasLastKnownLocation: runtimeSnapshot.locationSuggestions.hasLastKnownLocation,
      },
      smsEventSource: {
        nativeBridgeDetected: runtimeSnapshot.smsEventSource.nativeBridgeDetected,
        receiverCaptureSupported: runtimeSnapshot.smsEventSource.receiverCaptureSupported,
        receiverRegistered: runtimeSnapshot.smsEventSource.receiverRegistered,
        capturedBacklogCount: runtimeSnapshot.smsEventSource.capturedBacklogCount,
      },
    },
  };

  return {
    collectedProgram,
    runtimeCapabilitySummary,
    runtimeQaEvidence,
    runtimeQaReleaseGate,
    releaseGate,
    qaPlan,
    qaCampaign,
  };
}
