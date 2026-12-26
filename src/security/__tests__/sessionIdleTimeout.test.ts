import {
  DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES,
  resolveSessionIdleTimeoutMinutes,
  shouldLockSessionForIdleDuration,
} from '@/security/sessionIdleTimeout';

describe('security/sessionIdleTimeout', () => {
  describe('resolveSessionIdleTimeoutMinutes', () => {
    it('uses default timeout when preference is missing or invalid', () => {
      expect(resolveSessionIdleTimeoutMinutes(undefined)).toBe(DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES);
      expect(resolveSessionIdleTimeoutMinutes(null)).toBe(DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES);
      expect(resolveSessionIdleTimeoutMinutes('')).toBe(DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES);
      expect(resolveSessionIdleTimeoutMinutes('abc')).toBe(DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES);
      expect(resolveSessionIdleTimeoutMinutes('-10')).toBe(DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES);
      expect(resolveSessionIdleTimeoutMinutes('0')).toBe(DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES);
    });

    it('returns known timeout options as-is', () => {
      expect(resolveSessionIdleTimeoutMinutes('5')).toBe(5);
      expect(resolveSessionIdleTimeoutMinutes('10')).toBe(10);
      expect(resolveSessionIdleTimeoutMinutes('15')).toBe(15);
      expect(resolveSessionIdleTimeoutMinutes('30')).toBe(30);
      expect(resolveSessionIdleTimeoutMinutes('60')).toBe(60);
    });

    it('falls back to default for unknown values', () => {
      expect(resolveSessionIdleTimeoutMinutes('7')).toBe(DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES);
      expect(resolveSessionIdleTimeoutMinutes('120')).toBe(DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES);
    });
  });

  describe('shouldLockSessionForIdleDuration', () => {
    it('returns false when lock is disabled or timestamp is unavailable', () => {
      expect(
        shouldLockSessionForIdleDuration({
          enabled: false,
          lastInactiveAtMs: Date.now() - 20 * 60_000,
          timeoutMinutes: 15,
        })
      ).toBe(false);

      expect(
        shouldLockSessionForIdleDuration({
          enabled: true,
          lastInactiveAtMs: null,
          timeoutMinutes: 15,
        })
      ).toBe(false);
    });

    it('returns true when idle duration meets threshold', () => {
      expect(
        shouldLockSessionForIdleDuration({
          enabled: true,
          lastInactiveAtMs: 1_000_000,
          timeoutMinutes: 10,
          nowMs: 1_000_000 + 10 * 60_000,
        })
      ).toBe(true);
    });

    it('returns false when idle duration is below threshold', () => {
      expect(
        shouldLockSessionForIdleDuration({
          enabled: true,
          lastInactiveAtMs: 1_000_000,
          timeoutMinutes: 10,
          nowMs: 1_000_000 + 9 * 60_000 + 59_000,
        })
      ).toBe(false);
    });

    it('returns false for negative clock drift', () => {
      expect(
        shouldLockSessionForIdleDuration({
          enabled: true,
          lastInactiveAtMs: 2_000_000,
          timeoutMinutes: 10,
          nowMs: 1_999_000,
        })
      ).toBe(false);
    });
  });
});
