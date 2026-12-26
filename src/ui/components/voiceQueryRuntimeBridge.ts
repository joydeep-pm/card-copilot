interface VoiceQueryNativeBridge {
  startVoiceCapture?: (params?: { language?: string; prompt?: string }) => Promise<unknown>;
  captureVoiceQuery?: (params?: { language?: string; prompt?: string }) => Promise<unknown>;
  captureQuery?: (params?: { language?: string; prompt?: string }) => Promise<unknown>;
  requestPermission?: () => Promise<unknown> | unknown;
  requestRecordAudioPermission?: () => Promise<unknown> | unknown;
  getRuntimeInfo?: () => Promise<unknown> | unknown;
  getStatus?: () => Promise<unknown> | unknown;
}

interface VoiceQueryRuntimeBridge {
  capture(params?: { language?: string; prompt?: string }): Promise<unknown>;
}

export interface VoiceQueryRuntimeInfo {
  available: boolean;
  provider: 'native_android' | 'native_ios' | 'none';
  detail: string;
  permissionGranted?: boolean;
  recognizerAvailable?: boolean;
  recognizerIntentAvailable?: boolean;
  supportsRecognizerAvailabilityCheck?: boolean;
  permissionRequestSupported?: boolean;
  permissionRequestMechanism?: 'native_bridge' | 'permissions_android_fallback' | 'none';
}

export interface VoiceQueryRuntimeCaptureResult {
  status: 'success' | 'cancelled' | 'unavailable' | 'error';
  provider: VoiceQueryRuntimeInfo['provider'];
  transcript: string | null;
  detail?: string;
}

export interface VoiceQueryPermissionRequestResult {
  status: 'granted' | 'denied' | 'blocked' | 'unavailable' | 'error';
  provider: VoiceQueryRuntimeInfo['provider'];
  permissionGranted: boolean;
  detail: string;
}

let cachedRuntimeBridge: VoiceQueryRuntimeBridge | null | undefined;
let cachedRuntimeInfoOverride: VoiceQueryRuntimeInfo | null | undefined;

interface ReactNativeRuntimeLike {
  NativeModules: Record<string, unknown>;
  Platform: { OS?: string };
  PermissionsAndroid?: {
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

function normalizeTranscript(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function extractVoiceQueryTranscriptFromPayload(payload: unknown): string | null {
  const direct = normalizeTranscript(payload);
  if (direct) return direct;
  if (!payload || typeof payload !== 'object') return null;

  const candidate = payload as Record<string, unknown>;
  return (
    normalizeTranscript(candidate.transcript) ??
    normalizeTranscript(candidate.text) ??
    normalizeTranscript(candidate.query) ??
    normalizeTranscript(candidate.value) ??
    null
  );
}

function extractVoiceCancelled(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object') return false;
  const candidate = payload as Record<string, unknown>;
  return candidate.cancelled === true || candidate.canceled === true;
}

export function buildVoiceQueryRuntimeBridge(
  bridge: VoiceQueryNativeBridge | null | undefined
): VoiceQueryRuntimeBridge | null {
  if (!bridge) return null;
  const captureFn = bridge.startVoiceCapture ?? bridge.captureVoiceQuery ?? bridge.captureQuery;
  if (typeof captureFn !== 'function') return null;

  return {
    async capture(params) {
      return captureFn(params);
    },
  };
}

function resolveRuntimeBridge(): VoiceQueryRuntimeBridge | null {
  if (cachedRuntimeBridge !== undefined) return cachedRuntimeBridge;

  const runtime = getReactNativeRuntime();
  if (!runtime) {
    cachedRuntimeBridge = null;
    return cachedRuntimeBridge;
  }

  const nativeBridge = runtime.NativeModules.CardCopilotVoiceQuery as VoiceQueryNativeBridge | undefined;
  cachedRuntimeBridge = buildVoiceQueryRuntimeBridge(nativeBridge);
  return cachedRuntimeBridge;
}

function coerceBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function normalizeRuntimeInfoPayload(
  payload: unknown,
  fallbackProvider: VoiceQueryRuntimeInfo['provider']
): Partial<VoiceQueryRuntimeInfo> | null {
  if (!payload || typeof payload !== 'object' || typeof (payload as { then?: unknown }).then === 'function') return null;
  const candidate = payload as Record<string, unknown>;
  return {
    available: coerceBoolean(candidate.available),
    detail: typeof candidate.detail === 'string' ? candidate.detail : undefined,
    provider:
      candidate.provider === 'native_android' || candidate.provider === 'native_ios' || candidate.provider === 'none'
        ? candidate.provider
        : fallbackProvider,
    permissionGranted: coerceBoolean(candidate.permissionGranted),
    recognizerAvailable: coerceBoolean(candidate.recognizerAvailable),
    recognizerIntentAvailable: coerceBoolean(candidate.recognizerIntentAvailable),
    supportsRecognizerAvailabilityCheck: coerceBoolean(candidate.supportsRecognizerAvailabilityCheck),
    permissionRequestSupported: coerceBoolean(candidate.permissionRequestSupported),
    permissionRequestMechanism:
      candidate.permissionRequestMechanism === 'native_bridge'
      || candidate.permissionRequestMechanism === 'permissions_android_fallback'
      || candidate.permissionRequestMechanism === 'none'
        ? candidate.permissionRequestMechanism
        : undefined,
  };
}

function getVoicePermissionRequestCapability(
  runtime: ReactNativeRuntimeLike | null,
  nativeBridge: VoiceQueryNativeBridge | undefined
): Pick<VoiceQueryRuntimeInfo, 'permissionRequestSupported' | 'permissionRequestMechanism'> {
  if (!runtime || !nativeBridge) {
    return { permissionRequestSupported: false, permissionRequestMechanism: 'none' };
  }

  const hasNativeRequest = typeof (nativeBridge.requestRecordAudioPermission ?? nativeBridge.requestPermission) === 'function';
  if (hasNativeRequest) {
    return { permissionRequestSupported: true, permissionRequestMechanism: 'native_bridge' };
  }

  const hasAndroidFallback =
    runtime.Platform.OS === 'android'
    && typeof runtime.PermissionsAndroid?.request === 'function'
    && typeof runtime.PermissionsAndroid?.PERMISSIONS?.RECORD_AUDIO === 'string';
  if (hasAndroidFallback) {
    return { permissionRequestSupported: true, permissionRequestMechanism: 'permissions_android_fallback' };
  }

  return { permissionRequestSupported: false, permissionRequestMechanism: 'none' };
}

function resolveNativeRuntimeInfoOverride(): VoiceQueryRuntimeInfo | null {
  if (cachedRuntimeInfoOverride !== undefined) return cachedRuntimeInfoOverride;

  const runtime = getReactNativeRuntime();
  if (!runtime) {
    cachedRuntimeInfoOverride = null;
    return cachedRuntimeInfoOverride;
  }

  const nativeBridge = runtime.NativeModules.CardCopilotVoiceQuery as VoiceQueryNativeBridge | undefined;
  const getInfo = nativeBridge?.getStatus;
  if (typeof getInfo !== 'function') {
    cachedRuntimeInfoOverride = null;
    return cachedRuntimeInfoOverride;
  }

  try {
    const raw = getInfo();
    const provider = runtime.Platform.OS === 'ios' ? 'native_ios' : 'native_android';
    const normalized = normalizeRuntimeInfoPayload(raw, provider);
    const permissionCapability = getVoicePermissionRequestCapability(runtime, nativeBridge);
    cachedRuntimeInfoOverride = normalized
      ? {
          available: normalized.available ?? true,
          provider: normalized.provider ?? provider,
          detail: normalized.detail ?? 'Native voice-capture bridge is available.',
          permissionGranted: normalized.permissionGranted,
          recognizerAvailable: normalized.recognizerAvailable,
          recognizerIntentAvailable: normalized.recognizerIntentAvailable,
          supportsRecognizerAvailabilityCheck: normalized.supportsRecognizerAvailabilityCheck,
          permissionRequestSupported: normalized.permissionRequestSupported ?? permissionCapability.permissionRequestSupported,
          permissionRequestMechanism: normalized.permissionRequestMechanism ?? permissionCapability.permissionRequestMechanism,
        }
      : null;
  } catch {
    cachedRuntimeInfoOverride = null;
  }

  return cachedRuntimeInfoOverride;
}

async function resolveVoiceNativeRuntimeInfoAsync(): Promise<VoiceQueryRuntimeInfo | null> {
  const runtime = getReactNativeRuntime();
  if (!runtime) return null;
  const nativeBridge = runtime.NativeModules.CardCopilotVoiceQuery as VoiceQueryNativeBridge | undefined;
  const getInfo = nativeBridge?.getRuntimeInfo ?? nativeBridge?.getStatus;
  if (typeof getInfo !== 'function') return null;

  try {
    const raw = await getInfo();
    const provider = runtime.Platform.OS === 'ios' ? 'native_ios' : 'native_android';
    const normalized = normalizeRuntimeInfoPayload(raw, provider);
    if (!normalized) return null;
    const permissionCapability = getVoicePermissionRequestCapability(runtime, nativeBridge);
    return {
      available: normalized.available ?? true,
      provider: normalized.provider ?? provider,
      detail: normalized.detail ?? 'Native voice-capture bridge is available.',
      permissionGranted: normalized.permissionGranted,
      recognizerAvailable: normalized.recognizerAvailable,
      recognizerIntentAvailable: normalized.recognizerIntentAvailable,
      supportsRecognizerAvailabilityCheck: normalized.supportsRecognizerAvailabilityCheck,
      permissionRequestSupported: normalized.permissionRequestSupported ?? permissionCapability.permissionRequestSupported,
      permissionRequestMechanism: normalized.permissionRequestMechanism ?? permissionCapability.permissionRequestMechanism,
    };
  } catch {
    return null;
  }
}

export function getVoiceQueryRuntimeInfo(): VoiceQueryRuntimeInfo {
  const nativeInfo = resolveNativeRuntimeInfoOverride();
  if (nativeInfo) return nativeInfo;
  const bridge = resolveRuntimeBridge();
  if (!bridge) {
    return {
      available: false,
      provider: 'none',
      detail: 'No native voice-capture bridge detected. Using typed voice draft fallback.',
      permissionRequestSupported: false,
      permissionRequestMechanism: 'none',
    };
  }

  const runtime = getReactNativeRuntime();
  const nativeBridge = runtime?.NativeModules.CardCopilotVoiceQuery as VoiceQueryNativeBridge | undefined;
  const permissionCapability = getVoicePermissionRequestCapability(runtime, nativeBridge);
  return {
    available: true,
    provider: runtime?.Platform.OS === 'ios' ? 'native_ios' : 'native_android',
    detail: 'Native voice-capture bridge is available.',
    ...permissionCapability,
  };
}

export async function captureVoiceQueryFromRuntime(
  params?: { language?: string; prompt?: string }
): Promise<VoiceQueryRuntimeCaptureResult> {
  const runtime = getVoiceQueryRuntimeInfo();
  if (!runtime.available) {
    return {
      status: 'unavailable',
      provider: runtime.provider,
      transcript: null,
      detail: runtime.detail,
    };
  }

  const bridge = resolveRuntimeBridge();
  if (!bridge) {
    return {
      status: 'unavailable',
      provider: runtime.provider,
      transcript: null,
      detail: runtime.detail,
    };
  }

  try {
    const payload = await bridge.capture(params);
    if (extractVoiceCancelled(payload)) {
      return {
        status: 'cancelled',
        provider: runtime.provider,
        transcript: null,
        detail: 'User cancelled voice capture.',
      };
    }

    const transcript = extractVoiceQueryTranscriptFromPayload(payload);
    if (!transcript) {
      return {
        status: 'cancelled',
        provider: runtime.provider,
        transcript: null,
        detail: 'Voice capture returned no transcript.',
      };
    }

    return {
      status: 'success',
      provider: runtime.provider,
      transcript,
    };
  } catch (error) {
    return {
      status: 'error',
      provider: runtime.provider,
      transcript: null,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function fetchVoiceQueryRuntimeInfoFromNative(): Promise<VoiceQueryRuntimeInfo> {
  return (await resolveVoiceNativeRuntimeInfoAsync()) ?? getVoiceQueryRuntimeInfo();
}

function normalizePermissionRequestPayload(
  payload: unknown,
  provider: VoiceQueryRuntimeInfo['provider']
): VoiceQueryPermissionRequestResult | null {
  if (typeof payload === 'boolean') {
    return {
      status: payload ? 'granted' : 'denied',
      provider,
      permissionGranted: payload,
      detail: payload ? 'Voice permission granted.' : 'Voice permission denied.',
    };
  }
  if (!payload || typeof payload !== 'object') return null;
  const candidate = payload as Record<string, unknown>;
  const permissionGranted = candidate.permissionGranted === true || candidate.granted === true;
  const rawStatus = typeof candidate.status === 'string' ? candidate.status : null;
  const status: VoiceQueryPermissionRequestResult['status'] =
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
          ? 'Voice permission granted.'
          : 'Voice permission denied.',
  };
}

export async function requestVoiceQueryRuntimePermission(): Promise<VoiceQueryPermissionRequestResult> {
  const runtime = getReactNativeRuntime();
  const provider: VoiceQueryRuntimeInfo['provider'] = runtime?.Platform.OS === 'ios' ? 'native_ios' : 'native_android';
  if (!runtime) {
    return {
      status: 'unavailable',
      provider: 'none',
      permissionGranted: false,
      detail: 'React Native runtime unavailable.',
    };
  }

  const nativeBridge = runtime.NativeModules.CardCopilotVoiceQuery as VoiceQueryNativeBridge | undefined;
  const nativeRequest = nativeBridge?.requestRecordAudioPermission ?? nativeBridge?.requestPermission;
  if (typeof nativeRequest === 'function') {
    try {
      const normalized = normalizePermissionRequestPayload(await nativeRequest(), provider);
      if (normalized) {
        cachedRuntimeInfoOverride = undefined;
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

  const currentInfo = await fetchVoiceQueryRuntimeInfoFromNative();
  if (currentInfo.permissionGranted === true) {
    return {
      status: 'granted',
      provider: currentInfo.provider,
      permissionGranted: true,
      detail: 'Voice permission already granted.',
    };
  }

  const permissions = runtime.PermissionsAndroid;
  const request = permissions?.request;
  const perm = permissions?.PERMISSIONS?.RECORD_AUDIO;
  if (typeof request !== 'function' || typeof perm !== 'string') {
    return {
      status: 'unavailable',
      provider,
      permissionGranted: false,
      detail: 'PermissionsAndroid API unavailable for voice permission request.',
    };
  }

  try {
    const result = await request(perm);
    cachedRuntimeInfoOverride = undefined;
    const grantedToken = permissions?.RESULTS?.GRANTED ?? 'granted';
    const blockedToken = permissions?.RESULTS?.NEVER_ASK_AGAIN ?? 'never_ask_again';
    const granted = result === grantedToken;
    return {
      status: granted ? 'granted' : result === blockedToken ? 'blocked' : 'denied',
      provider,
      permissionGranted: granted,
      detail: granted ? 'Voice permission granted.' : 'Voice permission not granted.',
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

export function resetVoiceQueryRuntimeBridgeCacheForTests() {
  cachedRuntimeBridge = undefined;
  cachedRuntimeInfoOverride = undefined;
}
