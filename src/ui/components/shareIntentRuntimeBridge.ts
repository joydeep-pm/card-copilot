interface ShareIntentNativeBridge {
  consumePendingShareText?: () => Promise<unknown>;
  consumePendingSharedText?: () => Promise<unknown>;
  getInitialSharedText?: () => Promise<unknown>;
  getRuntimeInfo?: () => Promise<unknown> | unknown;
  getStatus?: () => Promise<unknown> | unknown;
}

interface ShareIntentRuntimeBridge {
  consumePendingText(): Promise<string | null>;
}

export interface ShareIntentRuntimeInfo {
  available: boolean;
  provider: 'native_android' | 'native_ios' | 'none';
  detail: string;
  hasPendingText?: boolean;
  pendingTextLength?: number;
  lastCaptureAction?: string;
  lastCaptureSource?: string;
  supportsSendMultiple?: boolean;
  supportsProcessText?: boolean;
  supportsClipData?: boolean;
  supportsSubjectFallback?: boolean;
}

let cachedRuntimeBridge: ShareIntentRuntimeBridge | null | undefined;
let cachedRuntimeInfoOverride: ShareIntentRuntimeInfo | null | undefined;

function getReactNativeRuntime(): { NativeModules: Record<string, unknown>; Platform: { OS?: string } } | null {
  try {
    // Lazy require keeps unit tests from needing React Native transform support.
    return require('react-native') as { NativeModules: Record<string, unknown>; Platform: { OS?: string } };
  } catch {
    return null;
  }
}

function normalizeSharedText(input: unknown): string | null {
  if (typeof input === 'string') {
    const value = input.trim();
    return value.length > 0 ? value : null;
  }
  return null;
}

export function extractShareIntentTextFromPayload(payload: unknown): string | null {
  const direct = normalizeSharedText(payload);
  if (direct) return direct;
  if (!payload || typeof payload !== 'object') return null;

  const candidate = payload as Record<string, unknown>;
  return (
    normalizeSharedText(candidate.sharedText) ??
    normalizeSharedText(candidate.text) ??
    normalizeSharedText(candidate.value) ??
    null
  );
}

export function buildNativeShareIntentRuntimeBridge(
  bridge: ShareIntentNativeBridge | null | undefined
): ShareIntentRuntimeBridge | null {
  if (!bridge) return null;
  const consumeFn = bridge.consumePendingShareText ?? bridge.consumePendingSharedText ?? bridge.getInitialSharedText;
  if (typeof consumeFn !== 'function') return null;

  return {
    async consumePendingText() {
      const payload = await consumeFn();
      return extractShareIntentTextFromPayload(payload);
    },
  };
}

function resolveRuntimeBridge(): ShareIntentRuntimeBridge | null {
  if (cachedRuntimeBridge !== undefined) return cachedRuntimeBridge;

  const runtime = getReactNativeRuntime();
  if (!runtime) {
    cachedRuntimeBridge = null;
    return cachedRuntimeBridge;
  }

  const nativeBridge = runtime.NativeModules.CardCopilotShareIntent as ShareIntentNativeBridge | undefined;
  cachedRuntimeBridge = buildNativeShareIntentRuntimeBridge(nativeBridge);
  return cachedRuntimeBridge;
}

function coerceBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function normalizeRuntimeInfoPayload(
  payload: unknown,
  fallbackProvider: ShareIntentRuntimeInfo['provider']
): Partial<ShareIntentRuntimeInfo> | null {
  if (!payload || typeof payload !== 'object' || typeof (payload as { then?: unknown }).then === 'function') return null;
  const candidate = payload as Record<string, unknown>;
  return {
    available: coerceBoolean(candidate.available),
    provider:
      candidate.provider === 'native_android' || candidate.provider === 'native_ios' || candidate.provider === 'none'
        ? candidate.provider
        : fallbackProvider,
    detail: typeof candidate.detail === 'string' ? candidate.detail : undefined,
    hasPendingText: coerceBoolean(candidate.hasPendingText),
    pendingTextLength:
      typeof candidate.pendingTextLength === 'number' && Number.isFinite(candidate.pendingTextLength)
        ? candidate.pendingTextLength
        : undefined,
    lastCaptureAction: typeof candidate.lastCaptureAction === 'string' ? candidate.lastCaptureAction : undefined,
    lastCaptureSource: typeof candidate.lastCaptureSource === 'string' ? candidate.lastCaptureSource : undefined,
    supportsSendMultiple: coerceBoolean(candidate.supportsSendMultiple),
    supportsProcessText: coerceBoolean(candidate.supportsProcessText),
    supportsClipData: coerceBoolean(candidate.supportsClipData),
    supportsSubjectFallback: coerceBoolean(candidate.supportsSubjectFallback),
  };
}

function resolveNativeRuntimeInfoOverride(): ShareIntentRuntimeInfo | null {
  if (cachedRuntimeInfoOverride !== undefined) return cachedRuntimeInfoOverride;
  const runtime = getReactNativeRuntime();
  if (!runtime) {
    cachedRuntimeInfoOverride = null;
    return cachedRuntimeInfoOverride;
  }
  const nativeBridge = runtime.NativeModules.CardCopilotShareIntent as ShareIntentNativeBridge | undefined;
  const getInfo = nativeBridge?.getStatus;
  if (typeof getInfo !== 'function') {
    cachedRuntimeInfoOverride = null;
    return cachedRuntimeInfoOverride;
  }
  try {
    const provider = runtime.Platform.OS === 'ios' ? 'native_ios' : 'native_android';
    const normalized = normalizeRuntimeInfoPayload(getInfo(), provider);
    cachedRuntimeInfoOverride = normalized
      ? {
          available: normalized.available ?? true,
          provider: normalized.provider ?? provider,
          detail: normalized.detail ?? 'Native share-intent bridge is available.',
          hasPendingText: normalized.hasPendingText,
          pendingTextLength: normalized.pendingTextLength,
          lastCaptureAction: normalized.lastCaptureAction,
          lastCaptureSource: normalized.lastCaptureSource,
          supportsSendMultiple: normalized.supportsSendMultiple,
          supportsProcessText: normalized.supportsProcessText,
          supportsClipData: normalized.supportsClipData,
          supportsSubjectFallback: normalized.supportsSubjectFallback,
        }
      : null;
  } catch {
    cachedRuntimeInfoOverride = null;
  }
  return cachedRuntimeInfoOverride;
}

async function resolveShareIntentRuntimeInfoAsync(): Promise<ShareIntentRuntimeInfo | null> {
  const runtime = getReactNativeRuntime();
  if (!runtime) return null;
  const nativeBridge = runtime.NativeModules.CardCopilotShareIntent as ShareIntentNativeBridge | undefined;
  const getInfo = nativeBridge?.getRuntimeInfo ?? nativeBridge?.getStatus;
  if (typeof getInfo !== 'function') return null;
  try {
    const provider = runtime.Platform.OS === 'ios' ? 'native_ios' : 'native_android';
    const normalized = normalizeRuntimeInfoPayload(await getInfo(), provider);
    if (!normalized) return null;
    return {
      available: normalized.available ?? true,
      provider: normalized.provider ?? provider,
      detail: normalized.detail ?? 'Native share-intent bridge is available.',
      hasPendingText: normalized.hasPendingText,
      pendingTextLength: normalized.pendingTextLength,
      lastCaptureAction: normalized.lastCaptureAction,
      lastCaptureSource: normalized.lastCaptureSource,
      supportsSendMultiple: normalized.supportsSendMultiple,
      supportsProcessText: normalized.supportsProcessText,
      supportsClipData: normalized.supportsClipData,
      supportsSubjectFallback: normalized.supportsSubjectFallback,
    };
  } catch {
    return null;
  }
}

export function getShareIntentRuntimeInfo(): ShareIntentRuntimeInfo {
  const nativeInfo = resolveNativeRuntimeInfoOverride();
  if (nativeInfo) return nativeInfo;
  const bridge = resolveRuntimeBridge();
  if (!bridge) {
    return {
      available: false,
      provider: 'none',
      detail: 'No native share-intent bridge detected. Falling back to deep-link share intake only.',
    };
  }

  return {
    available: true,
    provider: getReactNativeRuntime()?.Platform.OS === 'ios' ? 'native_ios' : 'native_android',
    detail: 'Native share-intent bridge is available.',
  };
}

export async function consumePendingNativeShareIntentText(): Promise<string | null> {
  const bridge = resolveRuntimeBridge();
  if (!bridge) return null;
  try {
    return await bridge.consumePendingText();
  } catch {
    return null;
  }
}

export async function fetchShareIntentRuntimeInfoFromNative(): Promise<ShareIntentRuntimeInfo> {
  return (await resolveShareIntentRuntimeInfoAsync()) ?? getShareIntentRuntimeInfo();
}

export function resetShareIntentRuntimeBridgeCacheForTests() {
  cachedRuntimeBridge = undefined;
  cachedRuntimeInfoOverride = undefined;
}
