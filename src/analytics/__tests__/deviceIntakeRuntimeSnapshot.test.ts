import { collectDeviceIntakeRuntimeSnapshot } from '@/analytics/deviceIntakeRuntimeSnapshot';

describe('analytics/deviceIntakeRuntimeSnapshot', () => {
  it('collects all runtime bridge snapshots via injected fetchers', async () => {
    const snapshot = await collectDeviceIntakeRuntimeSnapshot({
      now: new Date(0),
      fetchers: {
        voiceQuery: async () => ({
          available: true,
          provider: 'native_android',
          detail: 'voice ok',
          permissionGranted: true,
          permissionRequestSupported: true,
          permissionRequestMechanism: 'native_bridge',
        }),
        shareIntent: async () => ({ available: true, provider: 'native_android', detail: 'share ok', hasPendingText: false }),
        locationSuggestions: async () => ({
          available: true,
          provider: 'native_android',
          detail: 'location ok',
          permissionGranted: true,
          hasLastKnownLocation: true,
          permissionRequestSupported: true,
          permissionRequestMechanism: 'permissions_android_fallback',
        }),
        smsEventSource: async () => ({
          available: true,
          provider: 'native_android',
          detail: 'sms ok',
          permissionGranted: true,
          nativeBridgeDetected: true,
          permissionRequestSupported: true,
          permissionRequestMechanism: 'native_bridge',
        }),
      },
    });

    expect(snapshot.generatedAt).toBe(new Date(0).toISOString());
    expect(snapshot.voiceQuery.provider).toBe('native_android');
    expect(snapshot.shareIntent.available).toBe(true);
    expect(snapshot.locationSuggestions.hasLastKnownLocation).toBe(true);
    expect(snapshot.smsEventSource.permissionGranted).toBe(true);
    expect(snapshot.voiceQuery.permissionRequestSupported).toBe(true);
    expect(snapshot.locationSuggestions.permissionRequestMechanism).toBe('permissions_android_fallback');
    expect(snapshot.smsEventSource.permissionRequestMechanism).toBe('native_bridge');
  });

  it('falls back to unavailable entries when probes fail', async () => {
    const snapshot = await collectDeviceIntakeRuntimeSnapshot({
      fetchers: {
        voiceQuery: async () => {
          throw new Error('voice crashed');
        },
        shareIntent: async () => {
          throw new Error('share crashed');
        },
        locationSuggestions: async () => {
          throw new Error('location crashed');
        },
        smsEventSource: async () => {
          throw new Error('sms crashed');
        },
      },
    });

    expect(snapshot.voiceQuery.available).toBe(false);
    expect(snapshot.voiceQuery.detail).toContain('voice crashed');
    expect(snapshot.shareIntent.available).toBe(false);
    expect(snapshot.locationSuggestions.available).toBe(false);
    expect(snapshot.smsEventSource.available).toBe(false);
    expect(snapshot.smsEventSource.provider).toBe('sample_fallback');
  });
});
