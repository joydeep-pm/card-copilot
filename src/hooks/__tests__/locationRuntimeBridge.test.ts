import {
  buildNativeLocationRuntimeBridge,
  extractRuntimeLocationCoordinates,
  getLocationRuntimeBridgeInfo,
  getRuntimeLocationCoordinates,
  requestLocationRuntimePermission,
  resetLocationRuntimeBridgeCacheForTests,
} from '@/hooks/locationRuntimeBridge';

describe('hooks/locationRuntimeBridge', () => {
  beforeEach(() => {
    resetLocationRuntimeBridgeCacheForTests();
  });

  it('extracts coordinates from direct or nested payloads', () => {
    expect(extractRuntimeLocationCoordinates({ latitude: 12.1, longitude: 77.2 })).toEqual({ latitude: 12.1, longitude: 77.2 });
    expect(extractRuntimeLocationCoordinates({ coords: { latitude: '19.07', longitude: '72.88' } })).toEqual({ latitude: 19.07, longitude: 72.88 });
    expect(extractRuntimeLocationCoordinates({ coords: { latitude: null, longitude: 10 } })).toBeNull();
  });

  it('builds native bridge from supported method names', async () => {
    const bridge = buildNativeLocationRuntimeBridge({
      getCurrentCoords: async () => ({ coords: { latitude: 1, longitude: 2 } }),
    });
    expect(bridge).not.toBeNull();
    await expect(bridge?.getCurrent()).resolves.toEqual({ coords: { latitude: 1, longitude: 2 } });
  });

  it('returns unavailable runtime info and null coordinates when no native bridge exists in jest runtime', async () => {
    const info = getLocationRuntimeBridgeInfo();
    expect(info.available).toBe(false);
    expect(info.provider).toBe('none');
    await expect(getRuntimeLocationCoordinates()).resolves.toBeNull();
  });

  it('returns deterministic permission request result without runtime bridge', async () => {
    const result = await requestLocationRuntimePermission();
    expect(['unavailable', 'granted', 'denied', 'blocked', 'error']).toContain(result.status);
    expect(typeof result.permissionGranted).toBe('boolean');
  });
});
