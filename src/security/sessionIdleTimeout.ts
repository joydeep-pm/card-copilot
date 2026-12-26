export const SESSION_IDLE_LOCK_PREF_KEYS = {
  enabled: 'security_idle_lock_enabled',
  timeoutMinutes: 'security_idle_timeout_minutes',
} as const;

export const SESSION_IDLE_TIMEOUT_OPTIONS = [
  { key: '5', label: '5m' },
  { key: '10', label: '10m' },
  { key: '15', label: '15m' },
  { key: '30', label: '30m' },
  { key: '60', label: '60m' },
] as const;

export const DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES = 15;

function normalizePositiveMinutes(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return Math.floor(raw);
  }
  if (typeof raw !== 'string') return null;
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.floor(parsed);
}

export function resolveSessionIdleTimeoutMinutes(raw: string | null | undefined): number {
  const parsed = normalizePositiveMinutes(raw);
  if (!parsed) return DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES;
  const isKnown = SESSION_IDLE_TIMEOUT_OPTIONS.some((option) => Number(option.key) === parsed);
  if (isKnown) return parsed;
  return DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES;
}

export function shouldLockSessionForIdleDuration(input: {
  enabled: boolean;
  lastInactiveAtMs: number | null;
  timeoutMinutes: number;
  nowMs?: number;
}): boolean {
  if (!input.enabled) return false;
  if (typeof input.lastInactiveAtMs !== 'number' || !Number.isFinite(input.lastInactiveAtMs)) return false;
  const timeoutMs = Math.max(1, input.timeoutMinutes) * 60_000;
  const nowMs = typeof input.nowMs === 'number' ? input.nowMs : Date.now();
  const idleMs = nowMs - input.lastInactiveAtMs;
  if (!Number.isFinite(idleMs) || idleMs < 0) return false;
  return idleMs >= timeoutMs;
}
