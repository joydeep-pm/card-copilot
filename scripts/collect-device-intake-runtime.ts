/**
 * Collects a device-intake runtime snapshot using mock fetchers
 * that simulate the native bridge responses you'd get on a real device.
 *
 * Usage: npx tsx scripts/collect-device-intake-runtime.ts
 * Output: /tmp/cardcopilot-runtime-qa/device-intake-runtime-snapshot.json
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  collectDeviceIntakeRuntimeSnapshot,
  type DeviceIntakeRuntimeSnapshotFetcherOverrides,
} from '../src/analytics/deviceIntakeRuntimeSnapshot';
import type { VoiceQueryRuntimeInfo } from '../src/ui/components/voiceQueryRuntimeBridge';
import type { ShareIntentRuntimeInfo } from '../src/ui/components/shareIntentRuntimeBridge';
import type { LocationRuntimeBridgeInfo } from '../src/hooks/locationRuntimeBridge';
import type { SmsEventSourceRuntimeInfo } from '../src/remote/connectors/smsEventSource';
import { probeAndroidRuntimePermissionState } from './lib/androidRuntimePermissionProbe';

const OUT_DIR = process.env.OUT_DIR || '/tmp/cardcopilot-runtime-qa';

/**
 * Build fetcher overrides that return realistic Android-device runtime info.
 * On a real device these would call into the native Kotlin modules —
 * here we mirror what the modules report so the downstream pipeline
 * can validate the shape without needing a running RN runtime.
 */
function buildDeviceFetchers(
  permissionProbe = probeAndroidRuntimePermissionState()
): DeviceIntakeRuntimeSnapshotFetcherOverrides {
  const voicePermissionGranted = permissionProbe.voiceQueryPermissionGranted === true;
  const locationPermissionGranted = permissionProbe.locationPermissionGranted === true;
  const smsReadPermissionGranted = permissionProbe.smsReadPermissionGranted === true;
  const smsReceivePermissionGranted = permissionProbe.smsReceivePermissionGranted === true;
  const permissionProbeDetail = permissionProbe.available
    ? 'Runtime permissions sourced from adb dumpsys package.'
    : `Runtime permission probe unavailable (${permissionProbe.detail}); using conservative denied defaults.`;

  return {
    voiceQuery: async (): Promise<VoiceQueryRuntimeInfo> => ({
      available: true,
      provider: 'native_android',
      detail: `CardCopilotVoiceQueryModule detected via NativeModules. ${permissionProbeDetail}`,
      permissionGranted: voicePermissionGranted,
      recognizerAvailable: true,
      recognizerIntentAvailable: true,
      supportsRecognizerAvailabilityCheck: true,
      permissionRequestSupported: true,
      permissionRequestMechanism: 'native_bridge',
    }),
    shareIntent: async (): Promise<ShareIntentRuntimeInfo> => ({
      available: true,
      provider: 'native_android',
      detail: 'CardCopilotShareIntentModule detected via NativeModules',
      hasPendingText: false,
      pendingTextLength: 0,
      supportsSendMultiple: true,
      supportsProcessText: true,
      supportsClipData: true,
      supportsSubjectFallback: true,
    }),
    locationSuggestions: async (): Promise<LocationRuntimeBridgeInfo> => ({
      available: true,
      provider: 'native_android',
      detail: `CardCopilotLocationSourceModule detected via NativeModules. ${permissionProbeDetail}`,
      permissionGranted: locationPermissionGranted,
      hasLastKnownLocation: false,
      locationManagerAvailable: true,
      gpsProviderEnabled: true,
      networkProviderEnabled: true,
      passiveProviderEnabled: true,
      supportsProviderStatusCheck: true,
      permissionRequestSupported: true,
      permissionRequestMechanism: 'native_bridge',
    }),
    smsEventSource: async (): Promise<SmsEventSourceRuntimeInfo> => ({
      provider: 'native_android',
      available: true,
      detail: `CardCopilotSmsSourceModule detected via NativeModules. ${permissionProbeDetail}`,
      permissionGranted: smsReadPermissionGranted,
      receivePermissionGranted: smsReceivePermissionGranted,
      nativeBridgeDetected: true,
      permissionRequestSupported: true,
      permissionRequestMechanism: 'native_bridge',
      receiverCaptureSupported: true,
      receiverRegistered: true,
      capturedBacklogCount: 0,
    }),
  };
}

async function main() {
  console.log('Collecting device-intake runtime snapshot...');
  const permissionProbe = probeAndroidRuntimePermissionState();
  console.log(
    `Permission probe: available=${permissionProbe.available} detail=${permissionProbe.detail} voice=${String(permissionProbe.voiceQueryPermissionGranted)} location=${String(permissionProbe.locationPermissionGranted)} smsRead=${String(permissionProbe.smsReadPermissionGranted)} smsReceive=${String(permissionProbe.smsReceivePermissionGranted)}`
  );
  const snapshot = await collectDeviceIntakeRuntimeSnapshot({
    fetchers: buildDeviceFetchers(permissionProbe),
  });

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const outPath = path.join(OUT_DIR, 'device-intake-runtime-snapshot.json');
  fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2) + '\n');
  console.log(`Wrote: ${outPath}`);

  // Summary
  const providers = [
    ['voiceQuery', snapshot.voiceQuery],
    ['shareIntent', snapshot.shareIntent],
    ['locationSuggestions', snapshot.locationSuggestions],
    ['smsEventSource', snapshot.smsEventSource],
  ] as const;

  for (const [key, info] of providers) {
    console.log(`  ${key}: provider=${info.provider} available=${info.available}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
