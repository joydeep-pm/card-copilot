import {
  GoogleSignin,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import * as SecureStore from 'expo-secure-store';
import { useAuthStore } from './store';
import { useOnboardingStore } from '@/onboarding/store';
import { db } from '@/db/client';
import { userPreferences, users } from '@/db/schema';
import { and, eq } from 'drizzle-orm';
import { queueSupabaseUserSync, syncAllToSupabase } from '@/remote/sync';
import { trackAnalyticsEvent, trackRuntimeError } from '@/analytics/events';
import { BIOMETRIC_LOCK_PREF_KEY, verifyBiometricAccess } from '@/security/biometricAuth';
import { isGoogleAuthConfiguredFromEnv } from '@/auth/googleAuthConfig';

GoogleSignin.configure({
  webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
  iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
  scopes: ['openid', 'email', 'profile'],
});

export const isGoogleAuthConfigured = isGoogleAuthConfiguredFromEnv();
export const GMAIL_READ_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

const AUTH_TOKEN_KEY = 'auth_token';
const USER_INFO_KEY = 'user_info';
const GMAIL_ACCESS_TOKEN_KEY = 'gmail_access_token';
const GMAIL_SCOPE_GRANTED_AT_KEY = 'gmail_scope_granted_at';
const GMAIL_CONNECT_RATE_LIMIT_MAX_ATTEMPTS = 3;
const GMAIL_CONNECT_RATE_LIMIT_WINDOW_MS = 60_000;
const gmailConnectAttempts = new Map<string, number[]>();

async function isBiometricLockEnabledForUser(userDbId: number): Promise<boolean> {
  const [row] = await db
    .select({ value: userPreferences.value })
    .from(userPreferences)
    .where(and(eq(userPreferences.userId, userDbId), eq(userPreferences.key, BIOMETRIC_LOCK_PREF_KEY)))
    .limit(1);
  return row?.value === 'true';
}

async function verifyBiometricIfEnabled(userDbId: number, source: 'sign_in' | 'session_restore') {
  const enabled = await isBiometricLockEnabledForUser(userDbId);
  if (!enabled) return true;
  const verification = await verifyBiometricAccess({
    promptMessage: 'Verify to unlock Card Co-Pilot',
    cancelLabel: 'Cancel',
  });
  if (verification.success) {
    trackAnalyticsEvent('security_biometric_auth_succeeded', {
      userId: userDbId,
      source,
      method: 'device_biometric',
    });
    return true;
  }

  trackAnalyticsEvent('security_biometric_auth_failed', {
    userId: userDbId,
    source,
    reason: verification.reason,
  });
  return false;
}

type GmailConnectResult = {
  connected: boolean;
  reason?:
    | 'google_auth_not_configured'
    | 'google_session_missing'
    | 'scope_denied'
    | 'token_unavailable'
    | 'rate_limited'
    | 'unknown_error';
  detail?: string;
};

function logDevError(message: string, error: unknown) {
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    console.error(message, error);
  }
}

function resolveGmailConnectRateKey(): string {
  const currentUser = GoogleSignin.getCurrentUser();
  return currentUser?.user?.id ?? currentUser?.user?.email ?? 'gmail_scope_connect';
}

function consumeGmailConnectAttemptQuota(rateKey: string): boolean {
  const now = Date.now();
  const attempts = (gmailConnectAttempts.get(rateKey) ?? []).filter(
    (timestamp) => now - timestamp < GMAIL_CONNECT_RATE_LIMIT_WINDOW_MS
  );
  if (attempts.length >= GMAIL_CONNECT_RATE_LIMIT_MAX_ATTEMPTS) {
    gmailConnectAttempts.set(rateKey, attempts);
    return false;
  }
  attempts.push(now);
  gmailConnectAttempts.set(rateKey, attempts);
  return true;
}

function isGoogleSignInCancelled(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === statusCodes.SIGN_IN_CANCELLED
  );
}

function compactErrorDetail(error: unknown): string | undefined {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : String(error ?? '');
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (!normalized) return undefined;
  return normalized.slice(0, 180);
}

function resolveGoogleErrorCode(error: unknown): string {
  if (typeof error !== 'object' || error === null || !('code' in error)) return '';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' || typeof code === 'number' ? String(code) : '';
}

function classifyGmailConnectError(error: unknown): {
  reason: NonNullable<GmailConnectResult['reason']>;
  detail?: string;
} {
  const code = resolveGoogleErrorCode(error);
  const detail = compactErrorDetail(error);
  const normalizedDetail = detail?.toLowerCase() ?? '';

  if (
    code === statusCodes.SIGN_IN_CANCELLED ||
    normalizedDetail.includes('access_denied') ||
    normalizedDetail.includes('consent denied')
  ) {
    return { reason: 'scope_denied', detail };
  }

  if (
    code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE ||
    normalizedDetail.includes('play services')
  ) {
    return { reason: 'google_session_missing', detail: detail ?? 'play_services_not_available' };
  }

  if (
    normalizedDetail.includes('developer_error') ||
    normalizedDetail.includes('12500') ||
    normalizedDetail.includes('invalid_audience')
  ) {
    return { reason: 'google_auth_not_configured', detail };
  }

  if (normalizedDetail.includes('sign_in_required') || normalizedDetail.includes('sign in required')) {
    return { reason: 'google_session_missing', detail };
  }

  return { reason: 'unknown_error', detail };
}

async function ensureGoogleSession(options: { allowInteractive?: boolean } = {}): Promise<'ready' | 'cancelled' | 'missing'> {
  if (!isGoogleAuthConfigured) return 'missing';

  const currentUser = GoogleSignin.getCurrentUser();
  if (currentUser) return 'ready';

  try {
    const hasPreviousSignIn = await GoogleSignin.hasPreviousSignIn();
    if (hasPreviousSignIn) {
      await GoogleSignin.signInSilently();
      if (GoogleSignin.getCurrentUser()) return 'ready';
    }
  } catch (error) {
    trackRuntimeError('gmail_ensure_google_session', error);
  }

  if (!options.allowInteractive) {
    return 'missing';
  }

  try {
    await GoogleSignin.hasPlayServices();
    const response = await GoogleSignin.signIn();
    if (isSuccessResponse(response)) {
      return 'ready';
    }
    return 'missing';
  } catch (error) {
    if (isGoogleSignInCancelled(error)) {
      return 'cancelled';
    }
    trackRuntimeError('gmail_ensure_google_session_interactive', error);
    return 'missing';
  }
}

export async function getGmailAccessToken(): Promise<string | null> {
  try {
    const tokenPayload = await GoogleSignin.getTokens();
    if (tokenPayload?.accessToken) {
      await SecureStore.setItemAsync(GMAIL_ACCESS_TOKEN_KEY, tokenPayload.accessToken);
      return tokenPayload.accessToken;
    }
  } catch (error) {
    trackRuntimeError('gmail_access_token_fetch', error);
    // Fall back to previously persisted token for offline-safe status checks.
  }

  return SecureStore.getItemAsync(GMAIL_ACCESS_TOKEN_KEY);
}

export async function connectGoogleGmailScope(): Promise<GmailConnectResult> {
  if (!isGoogleAuthConfigured) {
    return { connected: false, reason: 'google_auth_not_configured' };
  }

  const rateKey = resolveGmailConnectRateKey();
  if (!consumeGmailConnectAttemptQuota(rateKey)) {
    trackAnalyticsEvent('oauth_connect_failed', {
      provider: 'gmail',
      reason: 'rate_limited',
    });
    return { connected: false, reason: 'rate_limited' };
  }

  const sessionState = await ensureGoogleSession({ allowInteractive: true });
  if (sessionState === 'cancelled') {
    trackAnalyticsEvent('oauth_connect_failed', {
      provider: 'gmail',
      reason: 'scope_denied',
    });
    return { connected: false, reason: 'scope_denied' };
  }
  if (sessionState !== 'ready') {
    trackAnalyticsEvent('oauth_connect_failed', {
      provider: 'gmail',
      reason: 'google_session_missing',
    });
    return { connected: false, reason: 'google_session_missing' };
  }

  try {
    trackAnalyticsEvent('oauth_connect_started', { provider: 'gmail' });
    await GoogleSignin.addScopes({ scopes: [GMAIL_READ_SCOPE] });
    const accessToken = await getGmailAccessToken();

    if (!accessToken) {
      trackAnalyticsEvent('oauth_connect_failed', {
        provider: 'gmail',
        reason: 'token_unavailable',
      });
      return { connected: false, reason: 'token_unavailable' };
    }

    await SecureStore.setItemAsync(GMAIL_SCOPE_GRANTED_AT_KEY, String(Date.now()));
    trackAnalyticsEvent('oauth_connect_succeeded', { provider: 'gmail' });
    return { connected: true };
  } catch (error) {
    const failure = classifyGmailConnectError(error);
    trackRuntimeError('gmail_scope_connect', error);
    trackAnalyticsEvent('oauth_connect_failed', {
      provider: 'gmail',
      reason: failure.reason,
    });
    return { connected: false, reason: failure.reason, detail: failure.detail };
  }
}

export async function disconnectGoogleGmailScope(): Promise<void> {
  const cachedAccessToken = await SecureStore.getItemAsync(GMAIL_ACCESS_TOKEN_KEY);

  if (cachedAccessToken) {
    const googleSignInWithCacheClear = GoogleSignin as unknown as {
      clearCachedAccessToken?: (token: string) => Promise<void>;
    };
    if (typeof googleSignInWithCacheClear.clearCachedAccessToken === 'function') {
      try {
        await googleSignInWithCacheClear.clearCachedAccessToken(cachedAccessToken);
      } catch (error) {
        trackRuntimeError('gmail_cached_access_token_clear', error);
        // Non-fatal: local token cleanup below is sufficient for in-app disconnect semantics.
      }
    }
  }

  await SecureStore.deleteItemAsync(GMAIL_ACCESS_TOKEN_KEY);
  await SecureStore.deleteItemAsync(GMAIL_SCOPE_GRANTED_AT_KEY);
  trackAnalyticsEvent('oauth_disconnected', { provider: 'gmail' });
}

export async function handleGoogleSignIn(): Promise<boolean> {
  try {
    await GoogleSignin.hasPlayServices();
    const response = await GoogleSignin.signIn();

    if (!isSuccessResponse(response)) {
      return false;
    }

    const { idToken, user: googleUser } = response.data;

    // Fetch full profile info using the ID token
    const userInfo = {
      id: googleUser.id,
      email: googleUser.email,
      name: googleUser.name ?? googleUser.email,
      picture: googleUser.photo ?? undefined,
    };

    await SecureStore.setItemAsync(AUTH_TOKEN_KEY, idToken ?? '');
    await SecureStore.setItemAsync(USER_INFO_KEY, JSON.stringify(userInfo));

    // Create or fetch user from database
    let dbUser = await db
      .select()
      .from(users)
      .where(eq(users.googleId, userInfo.id))
      .limit(1);
    const isNewUser = dbUser.length === 0;

    if (isNewUser) {
      const [newUser] = await db
        .insert(users)
        .values({
          googleId: userInfo.id,
          email: userInfo.email,
          displayName: userInfo.name,
          photoUrl: userInfo.picture,
        })
        .returning();
      dbUser = [newUser];
    }

    const biometricVerified = await verifyBiometricIfEnabled(dbUser[0].id, 'sign_in');
    if (!biometricVerified) {
      return false;
    }

    useAuthStore.getState().setUser({
      id: userInfo.id,
      dbId: dbUser[0].id,
      email: userInfo.email,
      displayName: userInfo.name,
      photoUrl: userInfo.picture,
    });
    useOnboardingStore.getState().syncForUser(userInfo.id);

    // Push user + related tables to Supabase in background.
    queueSupabaseUserSync(dbUser[0].id);
    syncAllToSupabase(dbUser[0].id).catch((error) => {
      trackRuntimeError('supabase_sync_after_sign_in', error, { userId: dbUser[0].id });
      logDevError('Supabase sync after sign-in failed:', error);
    });

    return true;
  } catch (error) {
    logDevError('Google sign-in failed:', error);
    trackRuntimeError('google_sign_in', error);
    return false;
  }
}

export async function restoreSession(): Promise<boolean> {
  useAuthStore.getState().setLoading(true);

  try {
    const token = await SecureStore.getItemAsync(AUTH_TOKEN_KEY);
    const userInfoString = await SecureStore.getItemAsync(USER_INFO_KEY);

    if (token && userInfoString) {
      const userInfo = JSON.parse(userInfoString);

      const [dbUser] = await db
        .select()
        .from(users)
        .where(eq(users.googleId, userInfo.id))
        .limit(1);

      if (dbUser) {
        const biometricVerified = await verifyBiometricIfEnabled(dbUser.id, 'session_restore');
        if (!biometricVerified) {
          await SecureStore.deleteItemAsync(AUTH_TOKEN_KEY);
          await SecureStore.deleteItemAsync(USER_INFO_KEY);
          useAuthStore.getState().signOut();
          useAuthStore.getState().setLoading(false);
          return false;
        }

        useAuthStore.getState().setUser({
          id: userInfo.id,
          dbId: dbUser.id,
          email: userInfo.email,
          displayName: userInfo.name,
          photoUrl: userInfo.picture,
        });

        queueSupabaseUserSync(dbUser.id);

        return true;
      }
    }
  } catch (error) {
    logDevError('Failed to restore session:', error);
    trackRuntimeError('restore_session', error);
  }

  useAuthStore.getState().setLoading(false);
  return false;
}

export async function signOut(): Promise<void> {
  try {
    await GoogleSignin.signOut();
  } catch {
    // Ignore sign-out errors from Google SDK
  }
  await disconnectGoogleGmailScope();
  await SecureStore.deleteItemAsync(AUTH_TOKEN_KEY);
  await SecureStore.deleteItemAsync(USER_INFO_KEY);
  useAuthStore.getState().signOut();
}
