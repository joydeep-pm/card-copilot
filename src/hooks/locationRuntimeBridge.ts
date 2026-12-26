interface NativeLocationPayload {
  latitude?: unknown;
  longitude?: unknown;
  coords?: {
    latitude?: unknown;
    longitude?: unknown;
  } | null;
}

interface LocationRuntimeNativeBridge {
  getCurrentLocation?: (params?: { accuracy?: 'balanced' | 'high' }) => Promise<unknown>;
  getCurrentCoords?: (params?: { accuracy?: 'balanced' | 'high' }) => Promise<unknown>;
  getLastKnownLocation?: () => Promise<unknown>;
  requestPermission?: () => Promise<unknown> | unknown;
  requestLocationPermission?: () => Promise<unknown> | unknown;
  getRuntimeInfo?: () => Promise<unknown> | unknown;
  getStatus?: () => Promise<unknown> | unknown;
}

interface LocationRuntimeBridge {
  getCurrent(params?: { accuracy?: 'balanced' | 'high' }): Promise<unknown>;
}

export interface LocationRuntimeBridgeInfo {
  available: boolean;
  provider: 'native_android' | 'native_ios' | 'none';
  detail: string;
  permissionGranted?: boolean;
  hasLastKnownLocation?: boolean;
  locationManagerAvailable?: boolean;
  gpsProviderEnabled?: boolean;
  networkProviderEnabled?: boolean;
  passiveProviderEnabled?: boolean;
  supportsProviderStatusCheck?: boolean;
  permissionRequestSupported?: boolean;
  permissionRequestMechanism?: 'native_bridge' | 'permissions_android_fallback' | 'none';
}

export interface RuntimeLocationCoordinates {
  latitude: number;
  longitude: number;
}

export interface LocationPermissionRequestResult {
  status: 'granted' | 'denied' | 'blocked' | 'unavailable' | 'error';
  provider: LocationRuntimeBridgeInfo['provider'];
  permissionGranted: boolean;
  detail: string;
}

let cachedLocationRuntimeBridge: LocationRuntimeBridge | null | undefined;
let cachedLocationRuntimeInfoOverride: LocationRuntimeBridgeInfo | null | undefined;

interface ReactNativeRuntimeLike {
  NativeModules: Record<string, unknown>;
  Platform: { OS?: string };
  PermissionsAndroid?: {
    requestMultiple?: (permissions: string[]) => Promise<Record<string, string>>;
    request?: (permission: string) => Promise<string>;
    PERMISSIONS?: Record<string, string>;
    RESULTS?: Record<string, string>;
  };
}

function getReactNativeRuntime(): ReactNativeRuntimeLike | null {
  try {
    // Lazy require keeps unit tests from needing React Native transform support.
    return require('react-native') as ReactNativeRuntimeLike;
  } catch {
    return null;
  }
}

function coerceFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function extractRuntimeLocationCoordinates(payload: unknown): RuntimeLocationCoordinates | null {
  if (!payload || typeof payload !== 'object') return null;
  const candidate = payload as NativeLocationPayload;
  const latitude = coerceFiniteNumber(candidate.latitude ?? candidate.coords?.latitude);
  const longitude = coerceFiniteNumber(candidate.longitude ?? candidate.coords?.longitude);
  if (latitude == null || longitude == null) return null;
  return { latitude, longitude };
}

export function buildNativeLocationRuntimeBridge(
  bridge: LocationRuntimeNativeBridge | null | undefined
): LocationRuntimeBridge | null {
  if (!bridge) return null;
  const getCurrent = bridge.getCurrentLocation ?? bridge.getCurrentCoords ?? bridge.getLastKnownLocation;
  if (typeof getCurrent !== 'function') return null;

  return {
    async getCurrent(params) {
      return getCurrent(params);
    },
  };
}

function resolveLocationRuntimeBridge(): LocationRuntimeBridge | null {
  if (cachedLocationRuntimeBridge !== undefined) return cachedLocationRuntimeBridge;

  const runtime = getReactNativeRuntime();
  if (!runtime) {
    cachedLocationRuntimeBridge = null;
    return cachedLocationRuntimeBridge;
  }

  const nativeBridge = runtime.NativeModules.CardCopilotLocationSource as LocationRuntimeNativeBridge | undefined;
  cachedLocationRuntimeBridge = buildNativeLocationRuntimeBridge(nativeBridge);
  return cachedLocationRuntimeBridge;
}

function coerceBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function normalizeRuntimeInfoPayload(
  payload: unknown,
  fallbackProvider: LocationRuntimeBridgeInfo['provider']
): Partial<LocationRuntimeBridgeInfo> | null {
  if (!payload || typeof payload !== 'object' || typeof (payload as { then?: unknown }).then === 'function') return null;
  const candidate = payload as Record<string, unknown>;
  return {
    available: coerceBoolean(candidate.available),
    provider:
      candidate.provider === 'native_android' || candidate.provider === 'native_ios' || candidate.provider === 'none'
        ? candidate.provider
        : fallbackProvider,
    detail: typeof candidate.detail === 'string' ? candidate.detail : undefined,
    permissionGranted: coerceBoolean(candidate.permissionGranted),
    hasLastKnownLocation: coerceBoolean(candidate.hasLastKnownLocation),
    locationManagerAvailable: coerceBoolean(candidate.locationManagerAvailable),
    gpsProviderEnabled: coerceBoolean(candidate.gpsProviderEnabled),
    networkProviderEnabled: coerceBoolean(candidate.networkProviderEnabled),
    passiveProviderEnabled: coerceBoolean(candidate.passiveProviderEnabled),
    supportsProviderStatusCheck: coerceBoolean(candidate.supportsProviderStatusCheck),
    permissionRequestSupported: coerceBoolean(candidate.permissionRequestSupported),
    permissionRequestMechanism:
      candidate.permissionRequestMechanism === 'native_bridge'
      || candidate.permissionRequestMechanism === 'permissions_android_fallback'
      || candidate.permissionRequestMechanism === 'none'
        ? candidate.permissionRequestMechanism
        : undefined,
  };
}

function getLocationPermissionRequestCapability(
  runtime: ReactNativeRuntimeLike | null,
  nativeBridge: LocationRuntimeNativeBridge | undefined
): Pick<LocationRuntimeBridgeInfo, 'permissionRequestSupported' | 'permissionRequestMechanism'> {
  if (!runtime || !nativeBridge) {
    return { permissionRequestSupported: false, permissionRequestMechanism: 'none' };
  }

  const hasNativeRequest = typeof (nativeBridge.requestLocationPermission ?? nativeBridge.requestPermission) === 'function';
  if (hasNativeRequest) {
    return { permissionRequestSupported: true, permissionRequestMechanism: 'native_bridge' };
  }

  const hasAndroidFallback =
    runtime.Platform.OS === 'android'
    && typeof runtime.PermissionsAndroid?.requestMultiple === 'function'
    && typeof runtime.PermissionsAndroid?.PERMISSIONS?.ACCESS_FINE_LOCATION === 'string'
    && typeof runtime.PermissionsAndroid?.PERMISSIONS?.ACCESS_COARSE_LOCATION === 'string';
  if (hasAndroidFallback) {
    return { permissionRequestSupported: true, permissionRequestMechanism: 'permissions_android_fallback' };
  }

  return { permissionRequestSupported: false, permissionRequestMechanism: 'none' };
}

function resolveLocationRuntimeInfoOverride(): LocationRuntimeBridgeInfo | null {
  if (cachedLocationRuntimeInfoOverride !== undefined) return cachedLocationRuntimeInfoOverride;
  const runtime = getReactNativeRuntime();
  if (!runtime) {
    cachedLocationRuntimeInfoOverride = null;
    return cachedLocationRuntimeInfoOverride;
  }
  const nativeBridge = runtime.NativeModules.CardCopilotLocationSource as LocationRuntimeNativeBridge | undefined;
  const getInfo = nativeBridge?.getStatus;
  if (typeof getInfo !== 'function') {
    cachedLocationRuntimeInfoOverride = null;
    return cachedLocationRuntimeInfoOverride;
  }
  try {
    const provider = runtime.Platform.OS === 'ios' ? 'native_ios' : 'native_android';
    const normalized = normalizeRuntimeInfoPayload(getInfo(), provider);
    const permissionCapability = getLocationPermissionRequestCapability(runtime, nativeBridge);
    cachedLocationRuntimeInfoOverride = normalized
      ? {
          available: normalized.available ?? true,
          provider: normalized.provider ?? provider,
          detail: normalized.detail ?? 'Native location bridge is available.',
          permissionGranted: normalized.permissionGranted,
          hasLastKnownLocation: normalized.hasLastKnownLocation,
          locationManagerAvailable: normalized.locationManagerAvailable,
          gpsProviderEnabled: normalized.gpsProviderEnabled,
          networkProviderEnabled: normalized.networkProviderEnabled,
          passiveProviderEnabled: normalized.passiveProviderEnabled,
          supportsProviderStatusCheck: normalized.supportsProviderStatusCheck,
          permissionRequestSupported: normalized.permissionRequestSupported ?? permissionCapability.permissionRequestSupported,
          permissionRequestMechanism: normalized.permissionRequestMechanism ?? permissionCapability.permissionRequestMechanism,
        }
      : null;
  } catch {
    cachedLocationRuntimeInfoOverride = null;
  }
  return cachedLocationRuntimeInfoOverride;
}

async function resolveLocationRuntimeInfoAsync(): Promise<LocationRuntimeBridgeInfo | null> {
  const runtime = getReactNativeRuntime();
  if (!runtime) return null;
  const nativeBridge = runtime.NativeModules.CardCopilotLocationSource as LocationRuntimeNativeBridge | undefined;
  const getInfo = nativeBridge?.getRuntimeInfo ?? nativeBridge?.getStatus;
  if (typeof getInfo !== 'function') return null;
  try {
    const provider = runtime.Platform.OS === 'ios' ? 'native_ios' : 'native_android';
    const normalized = normalizeRuntimeInfoPayload(await getInfo(), provider);
    if (!normalized) return null;
    const permissionCapability = getLocationPermissionRequestCapability(runtime, nativeBridge);
    return {
      available: normalized.available ?? true,
      provider: normalized.provider ?? provider,
      detail: normalized.detail ?? 'Native location bridge is available.',
      permissionGranted: normalized.permissionGranted,
      hasLastKnownLocation: normalized.hasLastKnownLocation,
      locationManagerAvailable: normalized.locationManagerAvailable,
      gpsProviderEnabled: normalized.gpsProviderEnabled,
      networkProviderEnabled: normalized.networkProviderEnabled,
      passiveProviderEnabled: normalized.passiveProviderEnabled,
      supportsProviderStatusCheck: normalized.supportsProviderStatusCheck,
      permissionRequestSupported: normalized.permissionRequestSupported ?? permissionCapability.permissionRequestSupported,
      permissionRequestMechanism: normalized.permissionRequestMechanism ?? permissionCapability.permissionRequestMechanism,
    };
  } catch {
    return null;
  }
}

export function getLocationRuntimeBridgeInfo(): LocationRuntimeBridgeInfo {
  const nativeInfo = resolveLocationRuntimeInfoOverride();
  if (nativeInfo) return nativeInfo;
  const bridge = resolveLocationRuntimeBridge();
  if (!bridge) {
    return {
      available: false,
      provider: 'none',
      detail: 'No native location bridge detected. Using Expo location fallback.',
      permissionRequestSupported: false,
      permissionRequestMechanism: 'none',
    };
  }
  const runtime = getReactNativeRuntime();
  const nativeBridge = runtime?.NativeModules.CardCopilotLocationSource as LocationRuntimeNativeBridge | undefined;
  const permissionCapability = getLocationPermissionRequestCapability(runtime, nativeBridge);
  return {
    available: true,
    provider: runtime?.Platform.OS === 'ios' ? 'native_ios' : 'native_android',
    detail: 'Native location bridge is available.',
    ...permissionCapability,
  };
}

export async function getRuntimeLocationCoordinates(
  params?: { accuracy?: 'balanced' | 'high' }
): Promise<RuntimeLocationCoordinates | null> {
  const bridge = resolveLocationRuntimeBridge();
  if (!bridge) return null;
  try {
    const payload = await bridge.getCurrent(params);
    return extractRuntimeLocationCoordinates(payload);
  } catch {
    return null;
  }
}

export async function fetchLocationRuntimeBridgeInfoFromNative(): Promise<LocationRuntimeBridgeInfo> {
  return (await resolveLocationRuntimeInfoAsync()) ?? getLocationRuntimeBridgeInfo();
}

function normalizePermissionRequestPayload(
  payload: unknown,
  provider: LocationRuntimeBridgeInfo['provider']
): LocationPermissionRequestResult | null {
  if (typeof payload === 'boolean') {
    return {
      status: payload ? 'granted' : 'denied',
      provider,
      permissionGranted: payload,
      detail: payload ? 'Location permission granted.' : 'Location permission denied.',
    };
  }
  if (!payload || typeof payload !== 'object') return null;
  const candidate = payload as Record<string, unknown>;
  const permissionGranted = candidate.permissionGranted === true || candidate.granted === true;
  const rawStatus = typeof candidate.status === 'string' ? candidate.status : null;
  const status: LocationPermissionRequestResult['status'] =
    rawStatus === 'granted' || rawStatus === 'denied' || rawStatus === 'blocked' || rawStatus === 'unavailable'
      ? rawStatus
      : permissionGranted
        ? 'granted'
        : 'denied';
  return {
    status,
    provider,
    permissionGranted,
    detail:
      typeof candidate.detail === 'string'
        ? candidate.detail
        : status === 'granted'
          ? 'Location permission granted.'
          : 'Location permission denied.',
  };
}

export async function requestLocationRuntimePermission(): Promise<LocationPermissionRequestResult> {
  const runtime = getReactNativeRuntime();
  const provider: LocationRuntimeBridgeInfo['provider'] = runtime?.Platform.OS === 'ios' ? 'native_ios' : 'native_android';
  if (!runtime) {
    return {
      status: 'unavailable',
      provider: 'none',
      permissionGranted: false,
      detail: 'React Native runtime unavailable.',
    };
  }

  const nativeBridge = runtime.NativeModules.CardCopilotLocationSource as LocationRuntimeNativeBridge | undefined;
  const nativeRequest = nativeBridge?.requestLocationPermission ?? nativeBridge?.requestPermission;
  if (typeof nativeRequest === 'function') {
    try {
      const normalized = normalizePermissionRequestPayload(await nativeRequest(), provider);
      if (normalized) {
        cachedLocationRuntimeInfoOverride = undefined;
        return normalized;
      }
    } catch (error) {
      return {
        status: 'error',
        provider,
        permissionGranted: false,
        detail: error instanceof Error ? error.message : String(error),
      };
    }
  }

  if (runtime.Platform.OS !== 'android') {
    return {
      status: 'unavailable',
      provider,
      permissionGranted: false,
      detail: 'Permission request fallback is implemented for Android only.',
    };
  }

  const currentInfo = await fetchLocationRuntimeBridgeInfoFromNative();
  if (currentInfo.permissionGranted === true) {
    return {
      status: 'granted',
      provider: currentInfo.provider,
      permissionGranted: true,
      detail: 'Location permission already granted.',
    };
  }

  const permissionsApi = runtime.PermissionsAndroid;
  const fine = permissionsApi?.PERMISSIONS?.ACCESS_FINE_LOCATION;
  const coarse = permissionsApi?.PERMISSIONS?.ACCESS_COARSE_LOCATION;
  const requestMultiple = permissionsApi?.requestMultiple;
  if (typeof requestMultiple !== 'function' || !fine || !coarse) {
    return {
      status: 'unavailable',
      provider,
      permissionGranted: false,
      detail: 'PermissionsAndroid API unavailable for location permission request.',
    };
  }

  try {
    const results = await requestMultiple([fine, coarse]);
    cachedLocationRuntimeInfoOverride = undefined;
    const grantedToken = permissionsApi?.RESULTS?.GRANTED ?? 'granted';
    const blockedToken = permissionsApi?.RESULTS?.NEVER_ASK_AGAIN ?? 'never_ask_again';
    const values = Object.values(results ?? {});
    const granted = values.some((value) => value === grantedToken);
    const blocked = !granted && values.some((value) => value === blockedToken);
    return {
      status: granted ? 'granted' : blocked ? 'blocked' : 'denied',
      provider,
      permissionGranted: granted,
      detail: granted ? 'Location permission granted.' : 'Location permission not granted.',
    };
  } catch (error) {
    return {
      status: 'error',
      provider,
      permissionGranted: false,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

export function resetLocationRuntimeBridgeCacheForTests() {
  cachedLocationRuntimeBridge = undefined;
  cachedLocationRuntimeInfoOverride = undefined;
}
