export interface SmsSourceEvent {
  id?: string | null;
  sender?: string | null;
  body?: string | null;
  receivedAtMs?: number | null;
}

export interface NormalizedSmsSourceEvent {
  id: string;
  sender: string;
  body: string;
  receivedAtMs: number;
}

export interface SmsEventSourceProvider {
  loadRecent(userId: number): Promise<SmsSourceEvent[]>;
}

interface SmsSourceNativeBridge {
  getRecentEvents?: (params?: { userId?: number; limit?: number }) => Promise<unknown>;
  loadRecentEvents?: (params?: { userId?: number; limit?: number }) => Promise<unknown>;
  consumeCapturedEvents?: (params?: { userId?: number; limit?: number }) => Promise<unknown>;
  requestPermission?: () => Promise<unknown> | unknown;
  requestReadSmsPermission?: () => Promise<unknown> | unknown;
  getRuntimeInfo?: () => Promise<unknown> | unknown;
  getStatus?: () => Promise<unknown> | unknown;
}

export interface SmsEventSourceRuntimeInfo {
  provider: 'custom' | 'native_android' | 'sample_fallback';
  available: boolean;
  detail?: string;
  permissionGranted?: boolean;
  receivePermissionGranted?: boolean;
  nativeBridgeDetected?: boolean;
  permissionRequestSupported?: boolean;
  permissionRequestMechanism?: 'native_bridge' | 'permissions_android_fallback' | 'none';
  receiverCaptureSupported?: boolean;
  receiverRegistered?: boolean;
  capturedBacklogCount?: number;
}

export interface SmsPermissionRequestResult {
  status: 'granted' | 'denied' | 'blocked' | 'unavailable' | 'error';
  provider: SmsEventSourceRuntimeInfo['provider'];
  permissionGranted: boolean;
  detail: string;
}

const SAMPLE_SMS_EVENTS: SmsSourceEvent[] = [
  {
    id: 'sms_sample_1',
    sender: 'HDFCBK',
    body: 'INR 1,250 spent on your card at SWIGGY via UPI Ref 1828',
  },
  {
    id: 'sms_sample_2',
    sender: 'ICICIB',
    body: 'INR 3,899 spent using card at AMAZON SHOPPING online txn',
  },
  {
    id: 'sms_sample_3',
    sender: 'SBICRD',
    body: 'Your monthly statement is ready. Total due INR 14,200. Pay before due date.',
  },
];

let sourceProvider: SmsEventSourceProvider | null = null;
let cachedNativeProvider: SmsEventSourceProvider | null | undefined;
let cachedRuntimeInfoOverride: SmsEventSourceRuntimeInfo | null | undefined;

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
    // Lazy require keeps this module testable in Node/Jest without React Native transforms.
    return require('react-native') as ReactNativeRuntimeLike;
  } catch {
    return null;
  }
}

export function setSmsEventSourceProvider(provider: SmsEventSourceProvider | null) {
  sourceProvider = provider;
}

function coerceBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function normalizeRuntimeInfoPayload(payload: unknown): Partial<SmsEventSourceRuntimeInfo> | null {
  if (!payload || typeof payload !== 'object' || typeof (payload as { then?: unknown }).then === 'function') return null;
  const candidate = payload as Record<string, unknown>;
  return {
    provider:
      candidate.provider === 'custom' || candidate.provider === 'native_android' || candidate.provider === 'sample_fallback'
        ? candidate.provider
        : undefined,
    available: coerceBoolean(candidate.available),
    detail: typeof candidate.detail === 'string' ? candidate.detail : undefined,
    permissionGranted: coerceBoolean(candidate.permissionGranted),
    receivePermissionGranted: coerceBoolean(candidate.receivePermissionGranted),
    nativeBridgeDetected: coerceBoolean(candidate.nativeBridgeDetected),
    permissionRequestSupported: coerceBoolean(candidate.permissionRequestSupported),
    permissionRequestMechanism:
      candidate.permissionRequestMechanism === 'native_bridge'
      || candidate.permissionRequestMechanism === 'permissions_android_fallback'
      || candidate.permissionRequestMechanism === 'none'
        ? candidate.permissionRequestMechanism
        : undefined,
    receiverCaptureSupported: coerceBoolean(candidate.receiverCaptureSupported),
    receiverRegistered: coerceBoolean(candidate.receiverRegistered),
    capturedBacklogCount:
      typeof candidate.capturedBacklogCount === 'number' && Number.isFinite(candidate.capturedBacklogCount)
        ? candidate.capturedBacklogCount
        : undefined,
  };
}

function getSmsPermissionRequestCapability(
  runtime: ReactNativeRuntimeLike | null,
  bridge: SmsSourceNativeBridge | undefined,
  providerOverride?: SmsEventSourceRuntimeInfo['provider']
): Pick<SmsEventSourceRuntimeInfo, 'permissionRequestSupported' | 'permissionRequestMechanism'> {
  if (providerOverride === 'custom') {
    return { permissionRequestSupported: false, permissionRequestMechanism: 'none' };
  }
  if (!runtime || runtime.Platform.OS !== 'android' || !bridge) {
    return { permissionRequestSupported: false, permissionRequestMechanism: 'none' };
  }

  const hasNativeRequest = typeof (bridge.requestReadSmsPermission ?? bridge.requestPermission) === 'function';
  if (hasNativeRequest) {
    return { permissionRequestSupported: true, permissionRequestMechanism: 'native_bridge' };
  }

  const hasAndroidFallback =
    typeof runtime.PermissionsAndroid?.request === 'function'
    && typeof runtime.PermissionsAndroid?.PERMISSIONS?.READ_SMS === 'string';
  if (hasAndroidFallback) {
    return { permissionRequestSupported: true, permissionRequestMechanism: 'permissions_android_fallback' };
  }
  return { permissionRequestSupported: false, permissionRequestMechanism: 'none' };
}

function extractSmsEventsFromNativePayload(payload: unknown): SmsSourceEvent[] {
  if (Array.isArray(payload)) return payload as SmsSourceEvent[];
  if (
    payload
    && typeof payload === 'object'
    && 'events' in payload
    && Array.isArray((payload as { events?: unknown }).events)
  ) {
    return (payload as { events: SmsSourceEvent[] }).events;
  }
  return [];
}

export function buildNativeSmsEventSourceProvider(
  bridge: SmsSourceNativeBridge | null | undefined
): SmsEventSourceProvider | null {
  if (!bridge) return null;
  const loadFn = bridge.loadRecentEvents ?? bridge.getRecentEvents;
  const consumeCapturedFn = bridge.consumeCapturedEvents;
  if (typeof loadFn !== 'function' && typeof consumeCapturedFn !== 'function') return null;

  return {
    async loadRecent(userId: number) {
      const events: SmsSourceEvent[] = [];
      if (typeof consumeCapturedFn === 'function') {
        const capturedPayload = await consumeCapturedFn({ userId, limit: 100 });
        events.push(...extractSmsEventsFromNativePayload(capturedPayload));
      }
      if (typeof loadFn === 'function') {
        const payload = await loadFn({ userId, limit: 100 });
        events.push(...extractSmsEventsFromNativePayload(payload));
      }
      return events;
    },
  };
}

function resolveRuntimeNativeSmsProvider(): SmsEventSourceProvider | null {
  if (cachedNativeProvider !== undefined) return cachedNativeProvider;
  const runtime = getReactNativeRuntime();
  if (!runtime || runtime.Platform.OS !== 'android') {
    cachedNativeProvider = null;
    return cachedNativeProvider;
  }

  const bridge = runtime.NativeModules.CardCopilotSmsSource as SmsSourceNativeBridge | undefined;
  cachedNativeProvider = buildNativeSmsEventSourceProvider(bridge);
  return cachedNativeProvider;
}

function resolveNativeRuntimeInfoOverride(): SmsEventSourceRuntimeInfo | null {
  if (cachedRuntimeInfoOverride !== undefined) return cachedRuntimeInfoOverride;
  const runtime = getReactNativeRuntime();
  if (!runtime || runtime.Platform.OS !== 'android') {
    cachedRuntimeInfoOverride = null;
    return cachedRuntimeInfoOverride;
  }

  const bridge = runtime.NativeModules.CardCopilotSmsSource as SmsSourceNativeBridge | undefined;
  const getInfo = bridge?.getRuntimeInfo ?? bridge?.getStatus;
  if (typeof getInfo !== 'function') {
    cachedRuntimeInfoOverride = null;
    return cachedRuntimeInfoOverride;
  }

  try {
    const normalized = normalizeRuntimeInfoPayload(getInfo());
    const permissionCapability = getSmsPermissionRequestCapability(runtime, bridge);
    cachedRuntimeInfoOverride = normalized
      ? {
          provider: normalized.provider ?? 'native_android',
          available: normalized.available ?? true,
          detail: normalized.detail ?? 'Using Android native SMS source bridge.',
          permissionGranted: normalized.permissionGranted,
          nativeBridgeDetected: normalized.nativeBridgeDetected ?? true,
          permissionRequestSupported: normalized.permissionRequestSupported ?? permissionCapability.permissionRequestSupported,
          permissionRequestMechanism: normalized.permissionRequestMechanism ?? permissionCapability.permissionRequestMechanism,
          receiverCaptureSupported: normalized.receiverCaptureSupported,
          receiverRegistered: normalized.receiverRegistered,
          capturedBacklogCount: normalized.capturedBacklogCount,
        }
      : null;
  } catch {
    cachedRuntimeInfoOverride = null;
  }

  return cachedRuntimeInfoOverride;
}

async function resolveNativeRuntimeInfoOverrideAsync(): Promise<SmsEventSourceRuntimeInfo | null> {
  const runtime = getReactNativeRuntime();
  if (!runtime || runtime.Platform.OS !== 'android') return null;
  const bridge = runtime.NativeModules.CardCopilotSmsSource as SmsSourceNativeBridge | undefined;
  const getInfo = bridge?.getRuntimeInfo ?? bridge?.getStatus;
  if (typeof getInfo !== 'function') return null;
  try {
    const normalized = normalizeRuntimeInfoPayload(await getInfo());
    if (!normalized) return null;
    const permissionCapability = getSmsPermissionRequestCapability(runtime, bridge);
    return {
      provider: normalized.provider ?? 'native_android',
      available: normalized.available ?? true,
      detail: normalized.detail ?? 'Using Android native SMS source bridge.',
      permissionGranted: normalized.permissionGranted,
      nativeBridgeDetected: normalized.nativeBridgeDetected ?? true,
      permissionRequestSupported: normalized.permissionRequestSupported ?? permissionCapability.permissionRequestSupported,
      permissionRequestMechanism: normalized.permissionRequestMechanism ?? permissionCapability.permissionRequestMechanism,
      receiverCaptureSupported: normalized.receiverCaptureSupported,
      receiverRegistered: normalized.receiverRegistered,
      capturedBacklogCount: normalized.capturedBacklogCount,
    };
  } catch {
    return null;
  }
}

function currentProviderKind(): SmsEventSourceRuntimeInfo['provider'] {
  if (sourceProvider) return 'custom';
  if (resolveRuntimeNativeSmsProvider()) return 'native_android';
  return 'sample_fallback';
}

export function getSmsEventSourceRuntimeInfo(): SmsEventSourceRuntimeInfo {
  const runtimeInfo = resolveNativeRuntimeInfoOverride();
  if (runtimeInfo && !sourceProvider) return runtimeInfo;
  const provider = currentProviderKind();
  if (provider === 'custom') {
    return {
      provider,
      available: true,
      detail: 'Using custom SMS source provider override.',
      permissionRequestSupported: false,
      permissionRequestMechanism: 'none',
    };
  }
  if (provider === 'native_android') {
    const runtime = getReactNativeRuntime();
    const bridge = runtime?.NativeModules.CardCopilotSmsSource as SmsSourceNativeBridge | undefined;
    return {
      provider,
      available: true,
      detail: 'Using Android native SMS source bridge.',
      receiverCaptureSupported: true,
      ...getSmsPermissionRequestCapability(runtime, bridge),
    };
  }
  return {
    provider,
    available: false,
    detail: 'No native SMS source bridge detected. Using sample fallback events.',
    permissionRequestSupported: false,
    permissionRequestMechanism: 'none',
  };
}

export async function fetchSmsEventSourceRuntimeInfoFromNative(): Promise<SmsEventSourceRuntimeInfo> {
  if (sourceProvider) {
    return {
      provider: 'custom',
      available: true,
      detail: 'Using custom SMS source provider override.',
      permissionRequestSupported: false,
      permissionRequestMechanism: 'none',
    };
  }
  return (await resolveNativeRuntimeInfoOverrideAsync()) ?? getSmsEventSourceRuntimeInfo();
}

function normalizePermissionRequestPayload(payload: unknown): SmsPermissionRequestResult | null {
  if (typeof payload === 'boolean') {
    return {
      status: payload ? 'granted' : 'denied',
      provider: 'native_android',
      permissionGranted: payload,
      detail: payload ? 'SMS permission granted.' : 'SMS permission denied.',
    };
  }
  if (!payload || typeof payload !== 'object') return null;
  const candidate = payload as Record<string, unknown>;
  const permissionGranted = candidate.permissionGranted === true || candidate.granted === true;
  const rawStatus = typeof candidate.status === 'string' ? candidate.status : null;
  const status: SmsPermissionRequestResult['status'] =
    rawStatus === 'granted' || rawStatus === 'denied' || rawStatus === 'blocked' || rawStatus === 'unavailable'
      ? rawStatus
      : permissionGranted
        ? 'granted'
        : 'denied';
  return {
    status,
    provider:
      candidate.provider === 'custom' || candidate.provider === 'sample_fallback'
        ? candidate.provider
        : 'native_android',
    permissionGranted,
    detail:
      typeof candidate.detail === 'string'
        ? candidate.detail
        : status === 'granted'
          ? 'SMS permission granted.'
          : 'SMS permission denied.',
  };
}

export async function requestSmsEventSourcePermission(): Promise<SmsPermissionRequestResult> {
  if (sourceProvider) {
    return {
      status: 'unavailable',
      provider: 'custom',
      permissionGranted: false,
      detail: 'Custom SMS provider override manages permissions externally.',
    };
  }

  const runtime = getReactNativeRuntime();
  if (!runtime) {
    return {
      status: 'unavailable',
      provider: 'sample_fallback',
      permissionGranted: false,
      detail: 'React Native runtime unavailable.',
    };
  }

  if (runtime.Platform.OS !== 'android') {
    return {
      status: 'unavailable',
      provider: 'sample_fallback',
      permissionGranted: false,
      detail: 'SMS permission requests are supported on Android only.',
    };
  }

  const bridge = runtime.NativeModules.CardCopilotSmsSource as SmsSourceNativeBridge | undefined;
  const nativeRequest = bridge?.requestReadSmsPermission ?? bridge?.requestPermission;
  if (typeof nativeRequest === 'function') {
    try {
      const normalized = normalizePermissionRequestPayload(await nativeRequest());
      if (normalized) {
        cachedRuntimeInfoOverride = undefined;
        return normalized;
      }
    } catch (error) {
      return {
        status: 'error',
        provider: 'native_android',
        permissionGranted: false,
        detail: error instanceof Error ? error.message : String(error),
      };
    }
  }

  const currentInfo = await fetchSmsEventSourceRuntimeInfoFromNative();
  if (currentInfo.permissionGranted === true) {
    return {
      status: 'granted',
      provider: 'native_android',
      permissionGranted: true,
      detail: 'SMS permission already granted.',
    };
  }

  const permissionsApi = runtime.PermissionsAndroid;
  const request = permissionsApi?.request;
  const perm = permissionsApi?.PERMISSIONS?.READ_SMS;
  if (typeof request !== 'function' || typeof perm !== 'string') {
    return {
      status: 'unavailable',
      provider: 'sample_fallback',
      permissionGranted: false,
      detail: 'PermissionsAndroid API unavailable for SMS permission request.',
    };
  }

  try {
    const result = await request(perm);
    cachedRuntimeInfoOverride = undefined;
    const grantedToken = permissionsApi?.RESULTS?.GRANTED ?? 'granted';
    const blockedToken = permissionsApi?.RESULTS?.NEVER_ASK_AGAIN ?? 'never_ask_again';
    const granted = result === grantedToken;
    return {
      status: granted ? 'granted' : result === blockedToken ? 'blocked' : 'denied',
      provider: 'native_android',
      permissionGranted: granted,
      detail: granted ? 'SMS permission granted.' : 'SMS permission not granted.',
    };
  } catch (error) {
    return {
      status: 'error',
      provider: 'native_android',
      permissionGranted: false,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

export function resetSmsEventSourceRuntimeForTests() {
  sourceProvider = null;
  cachedNativeProvider = undefined;
  cachedRuntimeInfoOverride = undefined;
}

export function buildSmsSourceFingerprint(event: Pick<SmsSourceEvent, 'sender' | 'body'>): string {
  const sender = (event.sender ?? '').trim().toUpperCase();
  const body = (event.body ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 160)
    .toLowerCase();
  return `${sender}::${body}`;
}

export function normalizeSmsSourceEvent(
  event: SmsSourceEvent,
  index: number,
  fallbackNowMs: number
): NormalizedSmsSourceEvent | null {
  const sender = (event.sender ?? '').trim();
  const body = (event.body ?? '').replace(/\s+/g, ' ').trim();
  if (!sender || !body) return null;

  const receivedAtMs = Number.isFinite(event.receivedAtMs) && (event.receivedAtMs ?? 0) > 0
    ? Number(event.receivedAtMs)
    : fallbackNowMs - index * 60_000;

  const id = (event.id ?? '').trim()
    || `sms_${receivedAtMs}_${buildSmsSourceFingerprint({ sender, body })}`;

  return {
    id,
    sender,
    body,
    receivedAtMs,
  };
}

export function dedupeNormalizedSmsEvents(events: NormalizedSmsSourceEvent[]): NormalizedSmsSourceEvent[] {
  const seen = new Set<string>();
  const output: NormalizedSmsSourceEvent[] = [];

  for (const event of events) {
    const fingerprint = `${event.id}::${buildSmsSourceFingerprint(event)}`;
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    output.push(event);
  }

  return output;
}

export async function loadSmsEventsForIngestion(
  userId: number,
  nowMs: number = Date.now()
): Promise<NormalizedSmsSourceEvent[]> {
  let rawEvents: SmsSourceEvent[] = SAMPLE_SMS_EVENTS;
  const provider = sourceProvider ?? resolveRuntimeNativeSmsProvider();
  if (provider) {
    try {
      rawEvents = await provider.loadRecent(userId);
    } catch {
      rawEvents = SAMPLE_SMS_EVENTS;
    }
  }

  const normalized = rawEvents
    .map((event, index) => normalizeSmsSourceEvent(event, index, nowMs))
    .filter((event): event is NormalizedSmsSourceEvent => event !== null);

  normalized.sort((a, b) => b.receivedAtMs - a.receivedAtMs);
  return dedupeNormalizedSmsEvents(normalized);
}
