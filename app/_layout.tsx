import 'react-native-gesture-handler';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, type AppStateStatus, View, StyleSheet, StatusBar } from 'react-native';
import { Slot, useRouter, useSegments } from 'expo-router';
import * as Linking from 'expo-linking';
import * as SplashScreen from 'expo-splash-screen';
import * as SecureStore from 'expo-secure-store';
import { useFonts } from 'expo-font';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useAuthStore } from '@/auth/store';
import { useOnboardingStore } from '@/onboarding/store';
import { restoreSession, signOut } from '@/auth/google';
import { initializeDatabase } from '@/db/client';
import { getUserPreference } from '@/db/operations/preferences';
import { gmailIngestionConnector } from '@/remote/connectors';
import { invalidatePostGmailSyncCaches } from '@/remote/connectors/gmailSyncCache';
import { AppErrorBoundary } from '@/ui/components/AppErrorBoundary';
import { NetworkBanner } from '@/ui/components/NetworkBanner';
import { trackAnalyticsEvent, trackRuntimeError } from '@/analytics/events';
import { ThemeProvider, useColors } from '@/ui/design-system/ThemeProvider';
import { assessInboundUrlForAdvisoryMode } from '@/policy/advisoryGuardrails';
import {
  SESSION_IDLE_LOCK_PREF_KEYS,
  resolveSessionIdleTimeoutMinutes,
  shouldLockSessionForIdleDuration,
} from '@/security/sessionIdleTimeout';
import { initializeGmailCertPinning } from '@/security/certPinning';
import {
  consumePendingNativeShareIntentText,
  getShareIntentRuntimeInfo,
} from '@/ui/components/shareIntentRuntimeBridge';
import '../global.css';

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient();
const AUTO_GMAIL_SYNC_COOLDOWN_MS = 30 * 60 * 1000;
const SESSION_IDLE_INACTIVE_AT_KEY_PREFIX = 'security_session_last_inactive_at_';
const GMAIL_PREF_KEYS = {
  consent: 'gmail_data_access_consent',
  connected: 'gmail_connector_connected',
  lastSyncAt: 'gmail_connector_last_sync_at',
} as const;

function getSessionIdleInactiveAtKey(userDbId: number) {
  return `${SESSION_IDLE_INACTIVE_AT_KEY_PREFIX}${userDbId}`;
}

function getOnboardingRoute(step: number) {
  switch (step) {
    case 1:
      return '/(onboarding)/welcome';
    case 2:
      return '/(onboarding)/profile-setup';
    case 3:
      // Step 3 (add-cards) was removed; recover stale progress into tutorial.
      return '/(onboarding)/tutorial';
    case 4:
      return '/(onboarding)/tutorial';
    default:
      return '/(onboarding)/welcome';
  }
}

function firstQueryValue(raw: string | string[] | null | undefined): string | null {
  if (Array.isArray(raw)) {
    return typeof raw[0] === 'string' ? raw[0] : null;
  }
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw;
  }
  return null;
}

function buildSearchShareRoute(url: string): string | null {
  const guardrail = assessInboundUrlForAdvisoryMode(url);
  if (!guardrail.allowed) {
    trackAnalyticsEvent('advisory_guardrail_blocked', {
      source: 'linking',
      reason: guardrail.reason,
      scheme: guardrail.normalizedScheme,
    });
    return null;
  }

  const parsed = Linking.parse(url);
  const params = parsed.queryParams ?? {};
  const sharedText =
    firstQueryValue(params.sharedText as string | string[] | undefined) ??
    firstQueryValue(params.text as string | string[] | undefined) ??
    firstQueryValue(params.q as string | string[] | undefined);

  if (!sharedText) {
    trackAnalyticsEvent('advisory_guardrail_blocked', {
      source: 'linking',
      reason: 'missing_share_payload',
      scheme: guardrail.normalizedScheme,
    });
    return null;
  }
  const encoded = encodeURIComponent(sharedText);
  return `/(tabs)/merchant-search?q=${encoded}&source=share`;
}

function RootLayoutInner() {
  const { user, isAuthenticated, isLoading, setLoading } = useAuthStore();
  const { hasCompletedOnboarding, onboardingUserId, currentStep, syncForUser } = useOnboardingStore();
  const segments = useSegments();
  const router = useRouter();
  const colors = useColors();
  const [databaseFailed, setDatabaseFailed] = useState(false);
  const autoSyncInFlightRef = useRef(false);
  const sessionLockInFlightRef = useRef(false);
  const lastAutoSyncAttemptRef = useRef(0);

  useEffect(() => {
    async function init() {
      try {
        await initializeDatabase();
      } catch (error) {
        console.error('Database initialization failed during app bootstrap:', error);
        trackRuntimeError('bootstrap_initialize_database', error);
        setDatabaseFailed(true);
        return;
      }

      try {
        const pinning = await initializeGmailCertPinning();
        if (pinning.status === 'initialized') {
          trackAnalyticsEvent('security_cert_pinning_initialized', {
            domain: pinning.domain,
            hashCount: pinning.hashCount,
            includeSubdomains: pinning.includeSubdomains,
          });
        } else if (pinning.status === 'failed' || pinning.status === 'missing_hashes') {
          trackAnalyticsEvent('security_cert_pinning_degraded', {
            domain: pinning.domain,
            status: pinning.status,
            hashCount: pinning.hashCount,
            includeSubdomains: pinning.includeSubdomains,
          });
        }
      } catch (error) {
        trackRuntimeError('bootstrap_cert_pinning', error);
      }

      try {
        await restoreSession();
      } catch (error) {
        console.error('Session restore failed during app bootstrap:', error);
        trackRuntimeError('bootstrap_restore_session', error);
        setLoading(false);
      }
    }

    init();
  }, [setLoading]);

  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';
    const inOnboardingGroup = segments[0] === '(onboarding)';

    if (isAuthenticated && user?.id && onboardingUserId !== user.id) {
      syncForUser(user.id);
      if (!inOnboardingGroup) {
        router.replace('/(onboarding)/welcome');
      }
      return;
    }

    // 1. Not authenticated + not onboarded → welcome screen (new user)
    if (!isAuthenticated && !hasCompletedOnboarding) {
      if (!inOnboardingGroup) {
        router.replace('/(onboarding)/welcome');
      }
      return;
    }

    // 2. Not authenticated + already onboarded → sign-in (returning user who signed out)
    if (!isAuthenticated && hasCompletedOnboarding) {
      if (!inAuthGroup) {
        router.replace('/(auth)/sign-in');
      }
      return;
    }

    // 3. Authenticated but not onboarded (or onboarding state mismatched) → onboarding
    if (isAuthenticated && !hasCompletedOnboarding) {
      if (!inOnboardingGroup) {
        router.replace(getOnboardingRoute(currentStep));
      }
      return;
    }

    // 4. Authenticated and onboarded for the same user → tabs
    if (isAuthenticated && hasCompletedOnboarding && user?.id && onboardingUserId === user.id) {
      if (inAuthGroup || inOnboardingGroup) {
        router.replace('/(tabs)');
      }
      return;
    }

  }, [
    user,
    isAuthenticated,
    isLoading,
    hasCompletedOnboarding,
    onboardingUserId,
    currentStep,
    segments,
    syncForUser,
  ]);

  useEffect(() => {
    if (isLoading || !isAuthenticated) return;

    const routeInitialUrl = async () => {
      try {
        const nativeSharedText = await consumePendingNativeShareIntentText();
        if (nativeSharedText) {
          const runtimeInfo = getShareIntentRuntimeInfo();
          trackAnalyticsEvent('share_intake_bridge_consumed', {
            source: 'native_bridge',
            provider: runtimeInfo.provider,
            length: nativeSharedText.length,
          });
          const encoded = encodeURIComponent(nativeSharedText);
          router.replace(`/(tabs)/merchant-search?q=${encoded}&source=share` as never);
          return;
        }
      } catch (error) {
        trackRuntimeError('native_share_intent_consume', error);
      }

      const initialUrl = await Linking.getInitialURL();
      if (!initialUrl) return;
      const searchRoute = buildSearchShareRoute(initialUrl);
      if (!searchRoute) return;
      router.replace(searchRoute as never);
    };

    routeInitialUrl();

    const subscription = Linking.addEventListener('url', ({ url }) => {
      const searchRoute = buildSearchShareRoute(url);
      if (!searchRoute) return;
      router.push(searchRoute as never);
    });

    return () => {
      subscription.remove();
    };
  }, [isAuthenticated, isLoading, router]);

  useEffect(() => {
    if (!isAuthenticated || !user?.dbId) {
      return;
    }
    const userDbId = user.dbId;

    const maybeRunAutoGmailSync = async (trigger: 'session_init' | 'app_foreground') => {
      if (autoSyncInFlightRef.current) return;

      const now = Date.now();
      if (now - lastAutoSyncAttemptRef.current < 10_000) return;
      lastAutoSyncAttemptRef.current = now;

      try {
        const [consentValue, connectedValue, lastSyncRaw] = await Promise.all([
          getUserPreference(userDbId, GMAIL_PREF_KEYS.consent, 'false'),
          getUserPreference(userDbId, GMAIL_PREF_KEYS.connected, 'false'),
          getUserPreference(userDbId, GMAIL_PREF_KEYS.lastSyncAt, ''),
        ]);

        if (consentValue !== 'true' || connectedValue !== 'true') return;

        const lastSyncMs = Number(lastSyncRaw);
        const hasRecentSync =
          Number.isFinite(lastSyncMs) &&
          lastSyncMs > 0 &&
          Date.now() - lastSyncMs < AUTO_GMAIL_SYNC_COOLDOWN_MS;
        if (hasRecentSync) return;

        autoSyncInFlightRef.current = true;
        trackAnalyticsEvent('ingestion_sync_started', { userId: userDbId, source: 'gmail_auto', trigger });
        const result = await gmailIngestionConnector.ingestRecent(userDbId);
        if (!result.skippedReason) {
          invalidatePostGmailSyncCaches(queryClient, userDbId);
          trackAnalyticsEvent('ingestion_sync_completed', {
            userId: userDbId,
            source: 'gmail_auto',
            trigger,
            created: result.created,
            scanned: result.scanned ?? 0,
            duplicates: result.duplicates ?? 0,
            ambiguous: result.ambiguous ?? 0,
            failed: result.failed ?? 0,
            detectedCardsCreated: result.detectedCardsCreated ?? 0,
            detectedCardsSkippedDuplicate: result.detectedCardsSkippedDuplicate ?? 0,
            detectedCardsInvalid: result.detectedCardsInvalid ?? 0,
          });
          if (result.created > 0) {
            trackAnalyticsEvent('ingestion_event_received', {
              userId: userDbId,
              source: 'gmail_auto',
              created: result.created,
            });
          }
        } else {
          trackAnalyticsEvent('ingestion_sync_failed', {
            userId: userDbId,
            source: 'gmail_auto',
            trigger,
            reason: result.skippedReason,
            detail: result.detail ?? '',
          });
        }
      } catch (error) {
        trackRuntimeError('gmail_auto_sync', error, {
          userId: userDbId,
          trigger,
        });
      } finally {
        autoSyncInFlightRef.current = false;
      }
    };

    const readSessionIdlePolicy = async () => {
      const [enabledRaw, timeoutRaw] = await Promise.all([
        getUserPreference(userDbId, SESSION_IDLE_LOCK_PREF_KEYS.enabled, 'false'),
        getUserPreference(
          userDbId,
          SESSION_IDLE_LOCK_PREF_KEYS.timeoutMinutes,
          String(resolveSessionIdleTimeoutMinutes(null))
        ),
      ]);
      return {
        enabled: enabledRaw === 'true',
        timeoutMinutes: resolveSessionIdleTimeoutMinutes(timeoutRaw),
      };
    };

    const clearSessionIdleMarker = async () => {
      try {
        await SecureStore.deleteItemAsync(getSessionIdleInactiveAtKey(userDbId));
      } catch (error) {
        trackRuntimeError('security_session_idle_marker_clear', error, { userId: userDbId });
      }
    };

    const maybeEnforceIdleSessionLock = async (trigger: 'session_init' | 'app_foreground') => {
      if (sessionLockInFlightRef.current) return false;
      sessionLockInFlightRef.current = true;

      try {
        const policy = await readSessionIdlePolicy();
        if (!policy.enabled) {
          await clearSessionIdleMarker();
          return false;
        }

        const markerKey = getSessionIdleInactiveAtKey(userDbId);
        const lastInactiveRaw = await SecureStore.getItemAsync(markerKey);
        const parsedLastInactive = Number(lastInactiveRaw ?? '');
        const lastInactiveAtMs =
          Number.isFinite(parsedLastInactive) && parsedLastInactive > 0 ? parsedLastInactive : null;

        const shouldLock = shouldLockSessionForIdleDuration({
          enabled: policy.enabled,
          lastInactiveAtMs,
          timeoutMinutes: policy.timeoutMinutes,
        });

        if (!shouldLock) {
          if (trigger === 'app_foreground') {
            await clearSessionIdleMarker();
          }
          return false;
        }

        trackAnalyticsEvent('security_session_idle_lock_triggered', {
          userId: userDbId,
          source: 'session_idle_lock',
          trigger,
          timeoutMinutes: policy.timeoutMinutes,
        });
        await clearSessionIdleMarker();
        await signOut();
        return true;
      } catch (error) {
        trackRuntimeError('security_session_idle_lock', error, {
          userId: userDbId,
          trigger,
        });
        return false;
      } finally {
        sessionLockInFlightRef.current = false;
      }
    };

    void (async () => {
      const locked = await maybeEnforceIdleSessionLock('session_init');
      if (!locked) {
        await maybeRunAutoGmailSync('session_init');
      }
    })();

    const appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'background' || nextState === 'inactive') {
        void SecureStore.setItemAsync(getSessionIdleInactiveAtKey(userDbId), String(Date.now())).catch((error) => {
          trackRuntimeError('security_session_idle_marker_set', error, { userId: userDbId, nextState });
        });
        return;
      }

      if (nextState !== 'active') return;
      void (async () => {
        const locked = await maybeEnforceIdleSessionLock('app_foreground');
        if (!locked) {
          await maybeRunAutoGmailSync('app_foreground');
        }
      })();
    });

    return () => {
      appStateSub.remove();
    };
  }, [isAuthenticated, user?.dbId]);

  if (databaseFailed) throw new Error('Database initialization failed.');
  if (isLoading) {
    return (
      <View style={[s.loadingWrap, { backgroundColor: colors.bg.primary }]}>
        <ActivityIndicator size="large" color={colors.accent.primary} />
      </View>
    );
  }

  return (
    <>
      <StatusBar barStyle="dark-content" />
      <Slot />
      <NetworkBanner />
    </>
  );
}

export default function RootLayout() {
  const [fontLoadTimedOut, setFontLoadTimedOut] = useState(false);
  const [fontsLoaded, fontLoadError] = useFonts({
    'Satoshi-Regular': require('../assets/fonts/Satoshi-Regular.ttf'),
    'Satoshi-Medium': require('../assets/fonts/Satoshi-Medium.ttf'),
    'Satoshi-Bold': require('../assets/fonts/Satoshi-Bold.ttf'),
    'Satoshi-Black': require('../assets/fonts/Satoshi-Black.ttf'),
  });

  useEffect(() => {
    let didHide = false;
    const hideSplash = () => {
      if (didHide) return;
      didHide = true;
      SplashScreen.hideAsync().catch((error) => {
        trackRuntimeError('bootstrap_hide_splash', error);
      });
    };

    if (fontLoadError) {
      trackRuntimeError('bootstrap_font_load', fontLoadError);
      hideSplash();
      return undefined;
    }

    if (fontsLoaded) {
      hideSplash();
      return undefined;
    }

    // Fail-open safety: prevent indefinite splash lock if font loading stalls.
    const timeout = setTimeout(() => {
      trackRuntimeError('bootstrap_font_load_timeout', new Error('Timed out waiting for Satoshi fonts to load.'));
      setFontLoadTimedOut(true);
      hideSplash();
    }, 4000);

    return () => {
      clearTimeout(timeout);
    };
  }, [fontsLoaded, fontLoadError]);

  if (!fontsLoaded && !fontLoadError && !fontLoadTimedOut) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <RootLayoutInner />
          </ThemeProvider>
        </QueryClientProvider>
      </AppErrorBoundary>
    </GestureHandlerRootView>
  );
}

const s = StyleSheet.create({
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
