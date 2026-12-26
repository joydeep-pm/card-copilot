import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, ScrollView, Share, Switch, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useIsFocused } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, CaretLeft, CaretRight, Database, DownloadSimple, SignOut, EnvelopeSimple, MapPin, ChatCentered, Microphone, ShieldCheck, ShareNetwork, Sparkle, Lightning, Trash } from 'phosphor-react-native';
import { useAuthStore } from '@/auth/store';
import { signOut } from '@/auth/google';
import { createConsentAuditEvent, exportConsentAuditEvents, listConsentAuditEvents } from '@/db/operations/consentAudit';
import { useUserDataControls } from '@/hooks/useUserDataControls';
import type { DataActionStatus } from '@/hooks/useUserDataControls';
import type { ConsentAuditEvent } from '@/db/schema';
import { deleteUserIngestedData, exportUserIngestedData } from '@/db/operations/userDataControls';
import type { UserIngestedDataDeleteResult } from '@/db/operations/userDataControls';
import { useClearRecents } from '@/hooks/useFavorites';
import { useClearTransactionHistory, useTransactionSummary } from '@/hooks/useTransactions';
import { preferenceQueryKeys, useSetUserPreference, useUserPreference } from '@/hooks/useUserPreference';
import { getSmsPermissionState, gmailIngestionConnector, requestSmsPermission, smsIngestionConnector } from '@/remote/connectors';
import { invalidatePostGmailSyncCaches } from '@/remote/connectors/gmailSyncCache';
import { trackAnalyticsEvent, trackRuntimeError } from '@/analytics/events';
import {
  maskConnectorErrorLabel,
  maskIngestionIssueForUser,
} from '@/errors/errorMasking';
import { ScreenFocusMotion, SegmentedControl } from '@/ui/components/motion';
import { ScalePressable } from '@/ui/design-system/pressables';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { triggerMotionHaptic } from '@/ui/motion/haptics';
import { useReducedMotion, withMotionStagger } from '@/ui/motion/reducedMotion';
import { useColors, useTheme } from '@/ui/design-system/ThemeProvider';
import { ICON_BG_PALETTE } from '@/ui/design-system/theme';
import { PRIMARY_ACTION_GRADIENT } from '@/ui/design-system/gradients';
import { requestVoiceQueryRuntimePermission } from '@/ui/components/voiceQueryRuntimeBridge';
import { requestLocationRuntimePermission } from '@/hooks/locationRuntimeBridge';
import { getConsentCenterStatus } from '@/privacy/consentCenterStatus';
import type { ConsentCenterStatus } from '@/privacy/consentCenterStatus';
import { buildGmailConsentConnectivityOpsHealthReport } from '@/privacy/gmailConsentConnectivityOpsHealth';
import { buildGmailSyncHealthSummary } from '@/remote/connectors/gmailSyncHealth';
import type { GmailSyncHealthSummary } from '@/remote/connectors/gmailSyncHealth';
import { resolveGmailIncrementalMode, toIncrementalHealthMeta } from '@/remote/connectors/gmailIncrementalMode';
import { verifyUserIngestedDataExportBundle } from '@/privacy/exportBundleVerification';
import type { UserDataExportVerificationResult } from '@/privacy/exportBundleVerification';
import { reconcileExportManifestWithDeleteResult } from '@/privacy/exportDeletionReconciliation';
import type { ExportDeletionReconciliationResult } from '@/privacy/exportDeletionReconciliation';
import { buildRetentionPurgePlan } from '@/privacy/retentionPolicy';
import { buildRetentionExecutionBatchPlan } from '@/privacy/retentionExecutionBatches';
import type { RetentionExecutionBatchPlan } from '@/privacy/retentionExecutionBatches';
import { buildDataControlsOpsHealthReport } from '@/privacy/dataControlsOpsHealth';
import type { DataControlsOpsHealthReport } from '@/privacy/dataControlsOpsHealth';
import { getSecurityControlsReport } from '@/security/controls';
import { buildSecurityPostureScorecard } from '@/security/posture';
import { checkSmsEnforcement } from '@/security/enforcementCheck';
import {
  DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES,
  SESSION_IDLE_TIMEOUT_OPTIONS,
  resolveSessionIdleTimeoutMinutes,
} from '@/security/sessionIdleTimeout';
import { getBiometricCapability, verifyBiometricAccess } from '@/security/biometricAuth';
import { createStyles } from '@/ui/settings/styles';
import {
  PREF_KEYS,
  GMAIL_FILTER_OPTIONS,
  GMAIL_FILTER_HELPER,
  SMS_MODE_OPTIONS,
  SMS_MODE_HELPER,
  NUDGE_WINDOW_OPTIONS,
  NUDGE_WINDOW_HELPER,
  NUDGE_COOLDOWN_OPTIONS,
  NUDGE_COOLDOWN_HELPER,
  SESSION_IDLE_TIMEOUT_HELPER,
} from '@/ui/settings/constants';
import {
  humanizeConsentKey,
  formatAuditDate,
  dataRightsStatusLabel,
  dataRightsStatusDotColor,
  dataRightsStatusBadgeBg,
  dataRightsStatusBadgeText,
  consentControlStatusTone,
  consentControlStatusLabel,
  formatConsentLinkageReason,
  opsHealthTone,
  opsHealthLabel,
  complianceStatusTone,
  complianceStatusLabel,
} from '@/ui/settings/formatters';

type SettingsSectionKey = 'general' | 'data_access' | 'automation' | 'advanced';
type SmsPermissionUiState = 'checking' | 'granted' | 'required' | 'unsupported';
type SettingsDataAccessEntryContext = {
  source: string;
  badge: string;
  title: string;
  description: string;
  ctaLabel?: string;
  ctaRoute?: string;
};

type DataControlsVerificationSnapshot = {
  generatedAt: number;
  exportVerification: UserDataExportVerificationResult;
  deleteReconciliation: ExportDeletionReconciliationResult;
  retentionBatchPlan: RetentionExecutionBatchPlan;
  opsHealth: DataControlsOpsHealthReport;
};

type BiometricCapabilitySnapshot = {
  available: boolean;
  hasHardware: boolean;
  isEnrolled: boolean;
  supportedTypes: string[];
} | null;

function parseSettingsSectionKey(value: unknown): SettingsSectionKey | null {
  if (typeof value !== 'string') return null;
  if (value === 'general' || value === 'data_access' || value === 'automation' || value === 'advanced') {
    return value;
  }
  return null;
}

const SETTINGS_SECTIONS: { key: SettingsSectionKey; title: string; description: string; icon: typeof Lightning; palette: 'burnt' | 'blue' | 'orange' | 'grey' }[] = [
  { key: 'data_access', title: 'AI & Data Controls', description: 'Gmail, SMS, voice, share and privacy permissions', icon: ShieldCheck, palette: 'burnt' },
  { key: 'general', title: 'Spending Preferences', description: 'Default channel, reward display and ranking behavior', icon: Lightning, palette: 'blue' },
  { key: 'automation', title: 'Milestone & Notifications', description: 'Reminder timing, cadence and milestone nudges', icon: Bell, palette: 'orange' },
  { key: 'advanced', title: 'App & Support', description: 'Parser review, data reset, account and sign out', icon: Database, palette: 'grey' },
];


function parseSettingsDeepLinkSource(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (normalized.length === 0) return null;
  if (!/^[a-z0-9_-]{2,64}$/.test(normalized)) return null;
  return normalized;
}

function resolveSettingsDataAccessEntryContext(source: string | null): SettingsDataAccessEntryContext | null {
  if (!source) return null;
  if (source === 'onboarding_tutorial') {
    return {
      source,
      badge: 'From onboarding',
      title: 'Smart tracking setup is ready',
      description:
        'You chose to continue from onboarding. Enable any optional data source below to unlock automatic milestone tracking.',
    };
  }
  if (source === 'parser_review_empty_state') {
    return {
      source,
      badge: 'From parser inbox',
      title: 'Parser inbox needs a data source',
      description:
        'Enable Gmail or SMS parsing to ingest events that can be reviewed and applied to improve recommendation quality.',
      ctaLabel: 'Back to parser inbox',
      ctaRoute: '/(tabs)/parser-review',
    };
  }
  if (source === 'merchant_search_share_intake') {
    return {
      source,
      badge: 'From search',
      title: 'Share intake is currently off',
      description:
        'Enable Share-to-search if you want shared merchant links/text to prefill recommendations automatically.',
      ctaLabel: 'Back to search',
      ctaRoute: '/(tabs)/merchant-search',
    };
  }
  if (source === 'merchant_search_voice_query') {
    return {
      source,
      badge: 'From search',
      title: 'Voice query is currently off',
      description:
        'Enable Voice query to capture merchant prompts hands-free and prefill recommendation searches faster.',
      ctaLabel: 'Back to search',
      ctaRoute: '/(tabs)/merchant-search',
    };
  }
  if (source === 'merchant_search_location_suggestions') {
    return {
      source,
      badge: 'From search',
      title: 'Location suggestions are disabled',
      description:
        'Enable location suggestions to surface nearby merchants in search without manually typing every query.',
      ctaLabel: 'Back to search',
      ctaRoute: '/(tabs)/merchant-search',
    };
  }
  return null;
}

export default function SettingsScreen() {
  const { user } = useAuthStore();
  const router = useRouter();
  const localParams = useLocalSearchParams<{ section?: string | string[]; source?: string | string[] }>();
  const userId = user?.dbId ?? -1;
  const reducedMotion = useReducedMotion();
  const isFocused = useIsFocused();
  const tabBarHeight = useBottomTabBarHeight();
  const queryClient = useQueryClient();
  const colors = useColors();
  const { mode } = useTheme();
  const s = useMemo(() => createStyles(colors, mode === 'light'), [colors, mode]);
  const [activeSectionKey, setActiveSectionKey] = useState<SettingsSectionKey | null>(null);
  const [dataAccessEntrySource, setDataAccessEntrySource] = useState<string | null>(null);
  const [dataAccessEntryDismissed, setDataAccessEntryDismissed] = useState(false);
  const consumedDeepLinkParamRef = useRef<string | null>(null);
  const [showGmailDetails, setShowGmailDetails] = useState(false);
  const [showSectionGuide, setShowSectionGuide] = useState(false);
  const [smsPermissionState, setSmsPermissionState] = useState<SmsPermissionUiState>('checking');
  const [consentCenterStatus, setConsentCenterStatus] = useState<ConsentCenterStatus | null>(null);
  const [consentCenterLoading, setConsentCenterLoading] = useState(false);
  const [gmailSyncHealthSummary, setGmailSyncHealthSummary] = useState<GmailSyncHealthSummary | null>(null);
  const lastDataControlsHealthSignature = useRef<string>('');
  const scrollRef = useRef<ScrollView>(null);
  const [auditEvents, setAuditEvents] = useState<ConsentAuditEvent[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [consentAuditExportStatus, setConsentAuditExportStatus] = useState<DataActionStatus>('idle');
  const [consentAuditExportedAt, setConsentAuditExportedAt] = useState<number | null>(null);
  const [deletePreview, setDeletePreview] = useState<UserIngestedDataDeleteResult | null>(null);
  const [deletePreviewGeneratedAt, setDeletePreviewGeneratedAt] = useState<number | null>(null);
  const [deletePreviewLoading, setDeletePreviewLoading] = useState(false);
  const [dataControlsVerificationStatus, setDataControlsVerificationStatus] = useState<DataActionStatus>('idle');
  const [dataControlsVerificationSnapshot, setDataControlsVerificationSnapshot] =
    useState<DataControlsVerificationSnapshot | null>(null);
  const [biometricCapability, setBiometricCapability] = useState<BiometricCapabilitySnapshot>(null);

  const handleSignOut = async () => { await signOut(); };

  const { value: milestoneBoostValue } = useUserPreference(userId, PREF_KEYS.milestoneBoost, 'true');
  const { value: defaultChannel } = useUserPreference(userId, PREF_KEYS.defaultChannel, 'online');
  const { value: milestoneReminder } = useUserPreference(userId, PREF_KEYS.milestoneReminder, 'true');
  const { value: milestoneNudgeWindowRaw } = useUserPreference(userId, PREF_KEYS.milestoneNudgeWindowDays, '7');
  const { value: milestoneNudgeCooldownRaw } = useUserPreference(userId, PREF_KEYS.milestoneNudgeCooldownHours, '12');
  const { value: rewardDisplayMode } = useUserPreference(userId, PREF_KEYS.rewardDisplay, 'cash');
  const { value: gmailDataAccess } = useUserPreference(userId, PREF_KEYS.gmailDataAccess, 'false');
  const { value: gmailConnectorConnectedRaw } = useUserPreference(userId, PREF_KEYS.gmailConnectorConnected, 'false');
  const { value: gmailConnectorLastSyncAtRaw } = useUserPreference(userId, PREF_KEYS.gmailConnectorLastSyncAt, '');
  const { value: gmailConnectorLastErrorRaw } = useUserPreference(userId, PREF_KEYS.gmailConnectorLastError, '');
  const { value: gmailSyncCursorSecondsRaw } = useUserPreference(userId, PREF_KEYS.gmailSyncCursorSeconds, '');
  const { value: gmailFilterPolicyRaw } = useUserPreference(userId, PREF_KEYS.gmailFilterPolicy, 'transactions_only');
  const { value: smsIngestionModeRaw } = useUserPreference(userId, PREF_KEYS.smsIngestionMode, 'manual');
  const { value: smsConnectorLastSyncAtRaw } = useUserPreference(userId, PREF_KEYS.smsConnectorLastSyncAt, '');
  const { value: smsConnectorLastErrorRaw } = useUserPreference(userId, PREF_KEYS.smsConnectorLastError, '');
  const { value: voiceQueryEnabledRaw } = useUserPreference(userId, PREF_KEYS.voiceQueryEnabled, 'false');
  const { value: shareIntentEnabledRaw } = useUserPreference(userId, PREF_KEYS.shareIntentEnabled, 'true');
  const { value: locationSuggestionsEnabledRaw } = useUserPreference(userId, PREF_KEYS.locationSuggestionsEnabled, 'false');
  const { value: securityIdleLockEnabledRaw } = useUserPreference(userId, PREF_KEYS.securityIdleLockEnabled, 'false');
  const { value: securityIdleTimeoutMinutesRaw } = useUserPreference(
    userId,
    PREF_KEYS.securityIdleTimeoutMinutes,
    String(DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES)
  );
  const { value: securityBiometricLockEnabledRaw } = useUserPreference(
    userId,
    PREF_KEYS.securityBiometricLockEnabled,
    'false'
  );

  const setMilestoneBoost = useSetUserPreference(userId, PREF_KEYS.milestoneBoost);
  const setDefaultChannel = useSetUserPreference(userId, PREF_KEYS.defaultChannel);
  const setMilestoneReminder = useSetUserPreference(userId, PREF_KEYS.milestoneReminder);
  const setMilestoneNudgeWindow = useSetUserPreference(userId, PREF_KEYS.milestoneNudgeWindowDays);
  const setMilestoneNudgeCooldown = useSetUserPreference(userId, PREF_KEYS.milestoneNudgeCooldownHours);
  const setRewardDisplay = useSetUserPreference(userId, PREF_KEYS.rewardDisplay);
  const setGmailDataAccess = useSetUserPreference(userId, PREF_KEYS.gmailDataAccess);
  const setGmailFilterPolicy = useSetUserPreference(userId, PREF_KEYS.gmailFilterPolicy);
  const setSmsIngestionMode = useSetUserPreference(userId, PREF_KEYS.smsIngestionMode);
  const setVoiceQueryEnabled = useSetUserPreference(userId, PREF_KEYS.voiceQueryEnabled);
  const setShareIntentEnabled = useSetUserPreference(userId, PREF_KEYS.shareIntentEnabled);
  const setLocationSuggestionsEnabled = useSetUserPreference(userId, PREF_KEYS.locationSuggestionsEnabled);
  const setSecurityIdleLockEnabled = useSetUserPreference(userId, PREF_KEYS.securityIdleLockEnabled);
  const setSecurityIdleTimeoutMinutes = useSetUserPreference(userId, PREF_KEYS.securityIdleTimeoutMinutes);
  const setSecurityBiometricLockEnabled = useSetUserPreference(userId, PREF_KEYS.securityBiometricLockEnabled);
  const clearRecents = useClearRecents(userId);
  const clearHistory = useClearTransactionHistory(userId);
  const { summary } = useTransactionSummary(userId);

  const milestoneBoostEnabled = milestoneBoostValue === 'true';
  const reminderEnabled = milestoneReminder === 'true';
  const milestoneNudgeWindow = NUDGE_WINDOW_OPTIONS.some((o) => o.key === milestoneNudgeWindowRaw) ? milestoneNudgeWindowRaw : '7';
  const milestoneNudgeCooldown = NUDGE_COOLDOWN_OPTIONS.some((o) => o.key === milestoneNudgeCooldownRaw) ? milestoneNudgeCooldownRaw : '12';
  const gmailDataAccessEnabled = gmailDataAccess === 'true';
  const gmailConnectorConnected = gmailConnectorConnectedRaw === 'true';
  const gmailFilterPolicy = GMAIL_FILTER_OPTIONS.some((o) => o.key === gmailFilterPolicyRaw) ? gmailFilterPolicyRaw : 'transactions_only';
  const smsMode = SMS_MODE_OPTIONS.some((o) => o.key === smsIngestionModeRaw) ? smsIngestionModeRaw : 'manual';
  const voiceQueryEnabled = voiceQueryEnabledRaw === 'true';
  const shareIntentEnabled = shareIntentEnabledRaw !== 'false';
  const locationSuggestionsEnabled = locationSuggestionsEnabledRaw === 'true';
  const securityIdleLockEnabled = securityIdleLockEnabledRaw === 'true';
  const securityIdleTimeoutMinutes = String(
    resolveSessionIdleTimeoutMinutes(securityIdleTimeoutMinutesRaw)
  );
  const securityBiometricLockEnabled = securityBiometricLockEnabledRaw === 'true';

  const gmailLastSyncLabel = useMemo(() => { if (!gmailConnectorLastSyncAtRaw) return 'Last sync: never'; const ts = Number(gmailConnectorLastSyncAtRaw); if (!Number.isFinite(ts) || ts <= 0) return 'Last sync: never'; return `Last sync: ${new Date(ts).toLocaleString()}`; }, [gmailConnectorLastSyncAtRaw]);
  const gmailLastErrorLabel = useMemo(
    () => maskConnectorErrorLabel(gmailConnectorLastErrorRaw, 'Last connector error'),
    [gmailConnectorLastErrorRaw]
  );
  const gmailSyncCursorSeconds = useMemo(() => {
    const value = Number(gmailSyncCursorSecondsRaw);
    if (!Number.isFinite(value) || value <= 0) return null;
    return Math.floor(value);
  }, [gmailSyncCursorSecondsRaw]);
  const smsLastSyncLabel = useMemo(() => { if (!smsConnectorLastSyncAtRaw) return 'SMS last sync: never'; const ts = Number(smsConnectorLastSyncAtRaw); if (!Number.isFinite(ts) || ts <= 0) return 'SMS last sync: never'; return `SMS last sync: ${new Date(ts).toLocaleString()}`; }, [smsConnectorLastSyncAtRaw]);
  const smsLastErrorLabel = useMemo(
    () => maskConnectorErrorLabel(smsConnectorLastErrorRaw, 'SMS connector error'),
    [smsConnectorLastErrorRaw]
  );

  useEffect(() => { if (userId <= 0) return; trackAnalyticsEvent('consent_viewed', { userId, screen: 'settings' }, { dedupeMs: 10_000 }); }, [userId]);
  useEffect(() => {
    setShowSectionGuide(false);
    if (activeSectionKey !== 'data_access') {
      setShowGmailDetails(false);
      setDeletePreview(null);
      setDeletePreviewGeneratedAt(null);
      setDeletePreviewLoading(false);
    }
  }, [activeSectionKey]);

  const openSettingsSection = useCallback(
    (section: SettingsSectionKey | null, source?: string | null) => {
      setActiveSectionKey(section);
      if (section === 'data_access') {
        setDataAccessEntrySource(source ?? null);
        setDataAccessEntryDismissed(false);
        return;
      }
      setDataAccessEntrySource(null);
      setDataAccessEntryDismissed(false);
    },
    []
  );

  useEffect(() => {
    const rawSection = Array.isArray(localParams.section) ? localParams.section[0] : localParams.section;
    const rawSource = Array.isArray(localParams.source) ? localParams.source[0] : localParams.source;
    if (typeof rawSection !== 'string' || rawSection.trim().length === 0) return;
    const normalized = rawSection.trim();
    const parsedSource = parseSettingsDeepLinkSource(rawSource);
    const consumedParamKey = `${normalized}::${parsedSource ?? ''}`;
    if (consumedDeepLinkParamRef.current === consumedParamKey) return;
    consumedDeepLinkParamRef.current = consumedParamKey;
    if (typeof rawSource === 'string' && rawSource.trim().length > 0 && !parsedSource) {
      trackRuntimeError('settings_invalid_source_param', new Error('Invalid settings source param'), {
        userId,
        source: rawSource.trim(),
      });
    }

    const parsedSection = parseSettingsSectionKey(normalized);
    if (parsedSection) {
      openSettingsSection(parsedSection, parsedSection === 'data_access' ? parsedSource : null);
      const eventPayload: Record<string, string | number> = {
        userId,
        screen: 'settings',
        source: 'deep_link',
        section: parsedSection,
      };
      if (parsedSource) {
        eventPayload.deepLinkSource = parsedSource;
      }
      trackAnalyticsEvent(
        'consent_viewed',
        eventPayload,
        { dedupeMs: 5_000 }
      );
      return;
    }

    trackRuntimeError('settings_invalid_section_param', new Error('Invalid settings section param'), {
      userId,
      section: normalized,
    });
  }, [localParams.section, localParams.source, openSettingsSection, userId]);

  const logConsentAudit = useCallback((
    consentKey: string,
    eventType: string,
    previousValue: string | null,
    newValue: string | null,
    source:
      | 'settings_data_access'
      | 'settings_advanced'
      | 'settings_automation'
      | 'settings_general'
      | 'system' = 'system',
    metadata?: Record<string, unknown>
  ) => {
    if (userId <= 0) return;
    void createConsentAuditEvent({
      userId,
      source,
      consentKey,
      eventType,
      previousValue,
      newValue,
      metadata: metadata ?? null,
    }).catch((error) => {
      trackRuntimeError('consent_audit_settings', error, { userId, consentKey, eventType, source });
    });
  }, [userId]);
  const {
    exportStatus,
    deleteStatus,
    lastExportAt,
    lastDeleteAt,
    handleExportData,
    handleDeleteData,
  } = useUserDataControls(userId, logConsentAudit as (consentKey: string, eventType: string, previousValue: string | null, newValue: string | null, source?: string) => void);
  useEffect(() => {
    if (activeSectionKey !== 'data_access') return;
    logConsentAudit('data_access_controls', 'viewed', null, null, 'settings_data_access');
  }, [activeSectionKey, logConsentAudit]);

  const refreshSmsPermissionState = useCallback(async () => { const state = await getSmsPermissionState(); if (state === 'granted' || state === 'required' || state === 'unsupported') { setSmsPermissionState(state); return state; } setSmsPermissionState('required'); return 'required'; }, []);
  useEffect(() => { refreshSmsPermissionState(); }, [refreshSmsPermissionState]);
  useEffect(() => { if (activeSectionKey !== 'data_access') return; refreshSmsPermissionState(); }, [activeSectionKey, refreshSmsPermissionState]);
  useEffect(() => {
    let cancelled = false;
    getBiometricCapability()
      .then((capability) => {
        if (cancelled) return;
        setBiometricCapability({
          available: capability.available,
          hasHardware: capability.hasHardware,
          isEnrolled: capability.isEnrolled,
          supportedTypes: capability.supportedTypes,
        });
      })
      .catch((error) => {
        trackRuntimeError('biometric_capability_settings', error, { userId });
        if (!cancelled) {
          setBiometricCapability({
            available: false,
            hasHardware: false,
            isEnrolled: false,
            supportedTypes: [],
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);
  useEffect(() => {
    if (activeSectionKey !== 'data_access' || userId <= 0) { setAuditEvents([]); return; }
    let cancelled = false;
    setAuditLoading(true);
    listConsentAuditEvents(userId, { limit: 15 }).then((rows) => {
      if (!cancelled) setAuditEvents(rows);
    }).catch(() => {}).finally(() => { if (!cancelled) setAuditLoading(false); });
    return () => { cancelled = true; };
  }, [activeSectionKey, userId]);
  useEffect(() => {
    if (activeSectionKey !== 'data_access' || userId <= 0) {
      setConsentCenterStatus(null);
      return;
    }
    let cancelled = false;
    setConsentCenterLoading(true);
    getConsentCenterStatus(userId)
      .then((snapshot) => {
        if (!cancelled) setConsentCenterStatus(snapshot);
      })
      .catch((error) => {
        trackRuntimeError('consent_center_status_settings', error, { userId });
        if (!cancelled) setConsentCenterStatus(null);
      })
      .finally(() => {
        if (!cancelled) setConsentCenterLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSectionKey, userId, gmailDataAccessEnabled, gmailConnectorConnected, smsMode, smsPermissionState]);
  useEffect(() => {
    if (activeSectionKey !== 'data_access' || userId <= 0) {
      setGmailSyncHealthSummary(null);
      return;
    }
    let cancelled = false;
    gmailIngestionConnector
      .getStatus(userId)
      .then((status) => {
        const incrementalMode = toIncrementalHealthMeta(
          resolveGmailIncrementalMode({
            preferred: 'query_after',
            capabilities: {
              hasHistoryId: gmailSyncCursorSeconds != null,
              oauthScopeCoversHistory: status.mode === 'oauth',
            },
          }),
        );
        const summary = buildGmailSyncHealthSummary({
          status,
          now: new Date(),
          lastError: gmailConnectorLastErrorRaw || null,
          syncCursorSeconds: gmailSyncCursorSeconds,
          filterPolicy: gmailFilterPolicy,
          incrementalMode,
        });
        if (!cancelled) setGmailSyncHealthSummary(summary);
      })
      .catch((error) => {
        trackRuntimeError('gmail_sync_health_settings', error, { userId });
        if (!cancelled) setGmailSyncHealthSummary(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSectionKey, userId, gmailConnectorLastErrorRaw, gmailSyncCursorSeconds, gmailFilterPolicy]);
  useEffect(() => {
    if (!isFocused) return;
    const id = setTimeout(() => {
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    }, 0);
    return () => clearTimeout(id);
  }, [activeSectionKey, isFocused]);

  const channelOptions = useMemo(() => [{ key: 'online', label: 'Online' }, { key: 'app', label: 'App' }, { key: 'offline', label: 'POS' }, { key: 'upi', label: 'UPI' }], []);
  const selectedChannelIndex = Math.max(channelOptions.findIndex((o) => o.key === defaultChannel), 0);
  const displayOptions = useMemo(() => [{ key: 'cash', label: 'Cash Value' }, { key: 'points', label: 'Points' }], []);
  const sessionIdleTimeoutOptions = useMemo(
    () => SESSION_IDLE_TIMEOUT_OPTIONS.map((option) => ({ key: option.key, label: option.label })),
    []
  );
  const displayModeIndex = Math.max(displayOptions.findIndex((o) => o.key === rewardDisplayMode), 0);
  const gmailFilterIndex = Math.max(GMAIL_FILTER_OPTIONS.findIndex((o) => o.key === gmailFilterPolicy), 0);
  const smsModeIndex = Math.max(SMS_MODE_OPTIONS.findIndex((o) => o.key === smsMode), 0);
  const nudgeWindowIndex = Math.max(NUDGE_WINDOW_OPTIONS.findIndex((o) => o.key === milestoneNudgeWindow), 0);
  const nudgeCooldownIndex = Math.max(NUDGE_COOLDOWN_OPTIONS.findIndex((o) => o.key === milestoneNudgeCooldown), 0);
  const sessionIdleTimeoutIndex = Math.max(
    SESSION_IDLE_TIMEOUT_OPTIONS.findIndex((o) => o.key === securityIdleTimeoutMinutes),
    0
  );
  const activeSectionMeta = activeSectionKey ? SETTINGS_SECTIONS.find((sec) => sec.key === activeSectionKey) ?? null : null;
  const activeSectionPalette = activeSectionMeta ? ICON_BG_PALETTE[activeSectionMeta.palette] : ICON_BG_PALETTE.burnt;
  const safeProfilePhotoUri = typeof user?.photoUrl === 'string' && user.photoUrl.trim().length > 0 ? user.photoUrl : undefined;
  const dataAccessEntryContext = useMemo(
    () => (activeSectionKey === 'data_access' ? resolveSettingsDataAccessEntryContext(dataAccessEntrySource) : null),
    [activeSectionKey, dataAccessEntrySource]
  );
  const gmailConsentConnectivityOpsHealth = useMemo(() => {
    if (!consentCenterStatus && !gmailSyncHealthSummary) return null;
    return buildGmailConsentConnectivityOpsHealthReport({
      consentCenter: consentCenterStatus ?? undefined,
      gmailSyncHealth: gmailSyncHealthSummary ?? undefined,
      now: new Date(),
    });
  }, [consentCenterStatus, gmailSyncHealthSummary]);
  const consentLinkageRows = useMemo(() => {
    if (!consentCenterStatus) return [];
    return [
      {
        key: 'gmail',
        label: 'Gmail ingestion',
        status: consentCenterStatus.gmailDataAccess.status,
        effective: consentCenterStatus.gmailDataAccess.effective,
        reason: consentCenterStatus.gmailDataAccess.reason,
      },
      {
        key: 'sms',
        label: `SMS ingestion (${consentCenterStatus.smsIngestion.mode.toUpperCase()})`,
        status: consentCenterStatus.smsIngestion.status,
        effective: consentCenterStatus.smsIngestion.effective,
        reason: consentCenterStatus.smsIngestion.reason,
      },
    ];
  }, [consentCenterStatus]);
  const dataControlsQuickHealth = useMemo(() => {
    const blockedConsentCount = consentLinkageRows.filter((row) => row.status === 'blocked').length;
    const failedActionCount = [exportStatus, deleteStatus, consentAuditExportStatus].filter(
      (status) => status === 'failed'
    ).length;
    const retentionRecent =
      typeof lastDeleteAt === 'number'
        ? Date.now() - lastDeleteAt <= 30 * 24 * 60 * 60 * 1000
        : false;
    const exportRecent =
      typeof lastExportAt === 'number'
        ? Date.now() - lastExportAt <= 30 * 24 * 60 * 60 * 1000
        : false;

    const issues: string[] = [];
    if (blockedConsentCount > 0) {
      issues.push(`${blockedConsentCount} consent control${blockedConsentCount > 1 ? 's are' : ' is'} blocked.`);
    }
    if (failedActionCount > 0) {
      issues.push(`${failedActionCount} data-rights action${failedActionCount > 1 ? 's have' : ' has'} failed recently.`);
    }
    if (!exportRecent) {
      issues.push('No recent export verification run in the last 30 days.');
    }
    if (!retentionRecent) {
      issues.push('No recent delete/retention cleanup run in the last 30 days.');
    }

    const recommendedActions: string[] = [];
    if (blockedConsentCount > 0) {
      recommendedActions.push('Review blocked consent controls and reconnect any required data source.');
    }
    if (failedActionCount > 0) {
      recommendedActions.push('Retry failed export/delete operations and confirm outcomes.');
    }
    if (!exportRecent) {
      recommendedActions.push('Run a fresh data export to validate current ingested-data bundle integrity.');
    }
    if (!retentionRecent) {
      recommendedActions.push('Run a delete dry-run or cleanup cycle to verify retention controls are operational.');
    }

    return {
      status: issues.length > 0 ? ('warn' as const) : ('pass' as const),
      checks: {
        consent: blockedConsentCount > 0 ? 'warn' : 'pass',
        export: exportStatus === 'failed' ? 'fail' : exportRecent ? 'pass' : 'warn',
        delete: deleteStatus === 'failed' ? 'fail' : retentionRecent ? 'pass' : 'warn',
        retention: retentionRecent ? 'pass' : 'warn',
      },
      blockedConsentCount,
      failedActionCount,
      issues,
      recommendedActions,
      retentionRecent,
      exportRecent,
    };
  }, [consentAuditExportStatus, consentLinkageRows, deleteStatus, exportStatus, lastDeleteAt, lastExportAt]);

  useEffect(() => {
    if (userId <= 0 || !dataAccessEntryContext || dataAccessEntryDismissed) return;
    trackAnalyticsEvent(
      'consent_entry_context_viewed',
      {
        userId,
        screen: 'settings',
        section: 'data_access',
        entrySource: dataAccessEntryContext.source,
      },
      { dedupeMs: 5_000 }
    );
  }, [dataAccessEntryContext, dataAccessEntryDismissed, userId]);

  useEffect(() => {
    if (userId <= 0 || activeSectionKey !== 'data_access') return;
    const signature = [
      dataControlsQuickHealth.status,
      dataControlsQuickHealth.checks.consent,
      dataControlsQuickHealth.checks.export,
      dataControlsQuickHealth.checks.delete,
      dataControlsQuickHealth.checks.retention,
      dataControlsQuickHealth.blockedConsentCount,
      dataControlsQuickHealth.failedActionCount,
      dataControlsQuickHealth.retentionRecent ? 'retention_recent' : 'retention_stale',
      dataControlsQuickHealth.exportRecent ? 'export_recent' : 'export_stale',
    ].join(':');
    if (signature === lastDataControlsHealthSignature.current) return;
    lastDataControlsHealthSignature.current = signature;

    trackAnalyticsEvent(
      'consent_data_controls_health_viewed',
      {
        userId,
        screen: 'settings',
        section: 'data_access',
        status: dataControlsQuickHealth.status,
        consentCheck: dataControlsQuickHealth.checks.consent,
        exportCheck: dataControlsQuickHealth.checks.export,
        deleteCheck: dataControlsQuickHealth.checks.delete,
        retentionCheck: dataControlsQuickHealth.checks.retention,
        blockedConsentCount: dataControlsQuickHealth.blockedConsentCount,
        failedActionCount: dataControlsQuickHealth.failedActionCount,
      },
      { dedupeMs: 15_000 }
    );
  }, [activeSectionKey, dataControlsQuickHealth, userId]);

  useEffect(() => {
    if (!activeSectionKey) return;
    if (activeSectionMeta) return;
    trackRuntimeError('settings_invalid_section_key', new Error('Invalid settings section key'), {
      userId,
      activeSectionKey,
    });
    openSettingsSection(null);
  }, [activeSectionKey, activeSectionMeta, openSettingsSection, userId]);

  const smsPermissionStatus = useMemo(() => {
    if (smsMode === 'manual') return { label: 'Not enabled', detail: 'Turn on Verified or Auto to start SMS parsing.', tone: 'neutral' as const };
    if (smsPermissionState === 'unsupported') return { label: 'Unavailable', detail: 'SMS parsing is available on Android only.', tone: 'neutral' as const };
    if (smsPermissionState === 'required') return { label: 'Permission required', detail: 'Grant Android SMS permission to complete setup.', tone: 'warning' as const };
    return { label: 'Ready', detail: 'Permission granted and parsing can run on device.', tone: 'success' as const };
  }, [smsMode, smsPermissionState]);

  const handleDataAccessEntryDismiss = useCallback(() => {
    if (!dataAccessEntryContext) return;
    triggerMotionHaptic('selection');
    setDataAccessEntryDismissed(true);
    trackAnalyticsEvent('consent_entry_context_dismissed', {
      userId,
      screen: 'settings',
      section: 'data_access',
      entrySource: dataAccessEntryContext.source,
    });
  }, [dataAccessEntryContext, userId]);

  const handleDataAccessEntryCta = useCallback(() => {
    if (!dataAccessEntryContext?.ctaRoute || !dataAccessEntryContext.ctaLabel) return;
    triggerMotionHaptic('selection');
    trackAnalyticsEvent('consent_entry_context_cta_clicked', {
      userId,
      screen: 'settings',
      section: 'data_access',
      entrySource: dataAccessEntryContext.source,
      actionRoute: dataAccessEntryContext.ctaRoute,
      actionLabel: dataAccessEntryContext.ctaLabel,
    });
    router.push(dataAccessEntryContext.ctaRoute as never);
  }, [dataAccessEntryContext, router, userId]);

  const handleExportConsentAuditLog = useCallback(async () => {
    if (userId <= 0) return;
    setConsentAuditExportStatus('running');
    try {
      const bundle = await exportConsentAuditEvents(userId, { limit: 2000 });
      if (bundle.summary.total === 0) {
        setConsentAuditExportStatus('idle');
        Alert.alert('Nothing to export', 'No consent activity has been recorded yet.');
        return;
      }
      await Share.share({
        title: 'Card Co-Pilot Consent Audit Export',
        message: bundle.csv,
      });
      triggerMotionHaptic('selection');
      setConsentAuditExportStatus('success');
      setConsentAuditExportedAt(Date.now());
      trackAnalyticsEvent('user_data_exported', {
        userId,
        items: bundle.summary.total,
        source: 'consent_audit_csv',
      });
      logConsentAudit(
        'user_data_export',
        'updated',
        null,
        `${bundle.summary.total} consent events`,
        'settings_data_access',
        { exportType: 'consent_audit_csv' }
      );
    } catch (error) {
      trackRuntimeError('consent_audit_export_settings', error, { userId });
      setConsentAuditExportStatus('failed');
      Alert.alert('Export failed', 'Could not prepare consent log export. Please try again.');
    }
  }, [logConsentAudit, userId]);

  const handlePreviewDeleteData = useCallback(async () => {
    if (userId <= 0) return;
    setDeletePreviewLoading(true);
    try {
      const preview = await deleteUserIngestedData(userId, { dryRun: true });
      const total =
        preview.deleted.ingestionEvents +
        preview.deleted.consentAuditEvents +
        preview.deleted.preferences;
      setDeletePreview(preview);
      setDeletePreviewGeneratedAt(Date.now());
      triggerMotionHaptic('selection');
      trackAnalyticsEvent('user_data_delete_previewed', {
        userId,
        items: total,
        ingestionEvents: preview.deleted.ingestionEvents,
        consentAuditEvents: preview.deleted.consentAuditEvents,
        preferences: preview.deleted.preferences,
      });
      logConsentAudit(
        'user_data_delete',
        'previewed',
        null,
        `${total} items`,
        'settings_data_access',
        { ingestionEvents: preview.deleted.ingestionEvents, consentAuditEvents: preview.deleted.consentAuditEvents, preferences: preview.deleted.preferences }
      );
    } catch (error) {
      trackRuntimeError('user_data_delete_preview_settings', error, { userId });
      Alert.alert('Preview failed', 'Could not generate a delete preview right now. Please try again.');
    } finally {
      setDeletePreviewLoading(false);
    }
  }, [logConsentAudit, userId]);

  const handleRunDataControlsVerification = useCallback(async () => {
    if (userId <= 0) return;
    setDataControlsVerificationStatus('running');
    try {
      const bundle = await exportUserIngestedData(userId);
      const exportVerification = verifyUserIngestedDataExportBundle(bundle);
      const deletePreviewResult = await deleteUserIngestedData(userId, { dryRun: true });
      const deleteReconciliation = reconcileExportManifestWithDeleteResult({
        beforeExport: exportVerification.manifest,
        deleteResult: deletePreviewResult,
      });

      const retentionRecords = [
        ...bundle.ingestionEvents.map((row) => ({
          id: String(row.id ?? ''),
          dataset: 'ingestion_events' as const,
          createdAt: typeof row.createdAt === 'string' ? row.createdAt : bundle.exportedAt,
          hasRawPayload: Boolean(row.rawPayload),
        })),
        ...bundle.consentAuditEvents.map((row) => ({
          id: String(row.id ?? ''),
          dataset: 'consent_audit_events' as const,
          createdAt: typeof row.createdAt === 'string' ? row.createdAt : bundle.exportedAt,
        })),
        ...bundle.preferences.map((row) => ({
          id: String(row.id),
          dataset: 'user_preferences' as const,
          createdAt: bundle.exportedAt,
          category: row.category,
        })),
      ];
      const retentionPurgePlan = buildRetentionPurgePlan(retentionRecords, { now: new Date() });
      const retentionBatchPlan = buildRetentionExecutionBatchPlan(retentionPurgePlan);
      const opsHealth = buildDataControlsOpsHealthReport({
        consentCenter: consentCenterStatus,
        exportVerification,
        exportDeleteReconciliation: deleteReconciliation,
        retentionExecutionPlan: retentionBatchPlan,
        now: new Date(),
      });

      const generatedAt = Date.now();
      setDeletePreview(deletePreviewResult);
      setDeletePreviewGeneratedAt(generatedAt);
      setDataControlsVerificationSnapshot({
        generatedAt,
        exportVerification,
        deleteReconciliation,
        retentionBatchPlan,
        opsHealth,
      });
      setDataControlsVerificationStatus('success');

      trackAnalyticsEvent('consent_data_controls_verification_run', {
        userId,
        screen: 'settings',
        section: 'data_access',
        status: opsHealth.status,
        exportVerificationStatus: exportVerification.status,
        exportVerificationIssues: exportVerification.issues.length,
        deleteReconciliationStatus: deleteReconciliation.status,
        deleteReconciliationIssues: deleteReconciliation.issues.length,
        retentionWarnings: retentionBatchPlan.warnings.length,
        retentionDeleteItems: retentionBatchPlan.totals.deleteItems,
      });
      logConsentAudit(
        'data_access_controls',
        'verified',
        null,
        opsHealth.status,
        'settings_data_access',
        {
          exportVerificationStatus: exportVerification.status,
          deleteReconciliationStatus: deleteReconciliation.status,
          retentionWarnings: retentionBatchPlan.warnings.length,
        }
      );
      triggerMotionHaptic('selection');
    } catch (error) {
      trackRuntimeError('data_controls_verification_settings', error, { userId });
      setDataControlsVerificationStatus('failed');
      triggerMotionHaptic('error');
      Alert.alert(
        'Verification failed',
        'Could not run data-controls verification right now. Please try again.'
      );
    }
  }, [consentCenterStatus, logConsentAudit, userId]);

  const handleClearRecents = () => { Alert.alert('Clear recent merchants?', 'This removes your recent searches.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Clear', style: 'destructive', onPress: async () => { await clearRecents.mutateAsync(); triggerMotionHaptic('selection'); } }]); };
  const handleClearHistory = () => { Alert.alert('Clear transaction history?', 'This removes all logged transactions.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Clear', style: 'destructive', onPress: async () => { await clearHistory.mutateAsync(); triggerMotionHaptic('selection'); } }]); };

  const ensureSmsPermission = async () => { const currentState = await refreshSmsPermissionState(); if (currentState === 'granted') return true; if (currentState === 'unsupported') { Alert.alert('Not available', 'SMS parsing is currently available on Android only.'); return false; } trackAnalyticsEvent('sms_permission_requested', { userId }); logConsentAudit('android_sms_permission', 'permission_requested', currentState, 'prompted', 'settings_data_access', { mode: smsMode }); const requestedState = await requestSmsPermission(); await refreshSmsPermissionState(); if (requestedState === 'granted') { trackAnalyticsEvent('sms_permission_granted', { userId }); logConsentAudit('android_sms_permission', 'permission_granted', currentState, 'granted', 'settings_data_access', { mode: smsMode }); return true; } trackAnalyticsEvent('sms_permission_denied', { userId }); logConsentAudit('android_sms_permission', 'permission_denied', currentState, String(requestedState), 'settings_data_access', { mode: smsMode }); triggerMotionHaptic('error'); Alert.alert('Permission required', 'SMS permission is needed for verified or auto parsing.'); return false; };

  const applySmsModeChange = async (nextMode: string) => {
    const prevMode = smsMode;
    if (nextMode === 'auto') {
      const scorecard = buildSecurityPostureScorecard(getSecurityControlsReport());
      const enforcement = checkSmsEnforcement(scorecard);
      trackAnalyticsEvent('security_enforcement_decision', {
        ...enforcement.telemetry,
        source: 'settings_sms_mode_change',
      });
      if (enforcement.verdict === 'block') {
        triggerMotionHaptic('error');
        logConsentAudit('sms_ingestion_mode', 'blocked', prevMode, nextMode, 'settings_data_access', {
          reason: enforcement.reasons.join(' '),
          requiredActions: enforcement.requiredActions,
        });
        Alert.alert(
          'Auto SMS mode blocked',
          enforcement.reasons[0] || 'Security posture checks blocked auto SMS mode. Resolve required actions first.'
        );
        return;
      }
    }

    if (nextMode !== 'manual') {
      const allowed = await ensureSmsPermission();
      if (!allowed) return;
    }

    triggerMotionHaptic('selection');
    await setSmsIngestionMode.mutateAsync(nextMode);
    if (nextMode === 'manual') {
      await smsIngestionConnector.disconnect(userId);
    } else {
      await smsIngestionConnector.connect(userId);
    }
    invalidateSmsConnectorPrefs();
    await refreshSmsPermissionState();
    trackAnalyticsEvent('sms_mode_changed', { userId, mode: nextMode });
    logConsentAudit('sms_ingestion_mode', 'updated', prevMode, nextMode, 'settings_data_access');
  };

  const handleSmsModeChange = (index: number) => { const nextMode = SMS_MODE_OPTIONS[index]?.key ?? 'manual'; if (nextMode === smsMode) return; if (nextMode === 'auto') { Alert.alert('Enable auto SMS parsing?', 'Card Co-Pilot will parse bank transaction SMS on-device. You can change this anytime in Settings.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Enable', onPress: async () => { await applySmsModeChange(nextMode); } }]); return; } void applySmsModeChange(nextMode); };

  const invalidateGmailConnectorPrefs = () => { queryClient.invalidateQueries({ queryKey: preferenceQueryKeys.item(userId, PREF_KEYS.gmailConnectorConnected) }); queryClient.invalidateQueries({ queryKey: preferenceQueryKeys.item(userId, PREF_KEYS.gmailConnectorLastSyncAt) }); queryClient.invalidateQueries({ queryKey: preferenceQueryKeys.item(userId, PREF_KEYS.gmailConnectorLastError) }); };
  const invalidateSmsConnectorPrefs = () => { queryClient.invalidateQueries({ queryKey: preferenceQueryKeys.item(userId, PREF_KEYS.smsConnectorLastSyncAt) }); queryClient.invalidateQueries({ queryKey: preferenceQueryKeys.item(userId, PREF_KEYS.smsConnectorLastError) }); };

  const handleConnectGmail = async () => {
    if (!gmailDataAccessEnabled) {
      Alert.alert('Enable Gmail access first', 'Turn on Gmail data access, then connect your account.');
      return;
    }

    triggerMotionHaptic('selection');
    const result = await gmailIngestionConnector.connect(userId);
    invalidateGmailConnectorPrefs();
    if (!result.connected) {
      trackAnalyticsEvent('oauth_connect_failed', { userId, provider: 'gmail', reason: result.reason ?? 'unknown_error' });
      Alert.alert(
        'Could not connect Gmail',
        maskIngestionIssueForUser(result.reason, result.detail)
      );
      return;
    }

    trackAnalyticsEvent('oauth_connect_succeeded', { userId, provider: 'gmail' });
    trackAnalyticsEvent('consent_granted', { userId, source: 'gmail_connector_oauth' });
    logConsentAudit('gmail_oauth_connector', 'connector_connected', gmailConnectorConnected ? 'true' : 'false', 'true', 'settings_data_access');

    // First-run UX: run an immediate sync so users don't have to manually trigger it.
    trackAnalyticsEvent('ingestion_sync_started', { userId, source: 'gmail_auto', trigger: 'connect' });
    const autoSyncResult = await gmailIngestionConnector.ingestRecent(userId);
    invalidateGmailConnectorPrefs();
    if (!autoSyncResult.skippedReason) {
      invalidatePostGmailSyncCaches(queryClient, userId);
      trackAnalyticsEvent('ingestion_sync_completed', {
        userId,
        source: 'gmail_auto',
        trigger: 'connect',
        created: autoSyncResult.created,
        scanned: autoSyncResult.scanned ?? 0,
        duplicates: autoSyncResult.duplicates ?? 0,
        ambiguous: autoSyncResult.ambiguous ?? 0,
        failed: autoSyncResult.failed ?? 0,
        detectedCardsCreated: autoSyncResult.detectedCardsCreated ?? 0,
        detectedCardsSkippedDuplicate: autoSyncResult.detectedCardsSkippedDuplicate ?? 0,
        detectedCardsInvalid: autoSyncResult.detectedCardsInvalid ?? 0,
      });
      const detectedSummary =
        (autoSyncResult.detectedCardsCreated ?? 0) > 0
          ? `\nCards auto-added: ${autoSyncResult.detectedCardsCreated ?? 0}`
          : '';
      Alert.alert(
        'Gmail connected',
        `Auto-sync completed.\nScanned: ${autoSyncResult.scanned ?? 0}\nNeeds review: ${autoSyncResult.ambiguous ?? 0}${detectedSummary}`,
      );
      return;
    }

    trackAnalyticsEvent('ingestion_sync_failed', {
      userId,
      source: 'gmail_auto',
      trigger: 'connect',
      reason: autoSyncResult.skippedReason,
      detail: autoSyncResult.detail ?? '',
    });
    Alert.alert(
      'Gmail connected',
      `Card Co-Pilot is connected. ${maskIngestionIssueForUser(
        autoSyncResult.skippedReason,
        autoSyncResult.detail
      )}`
    );
  };

  const handleRunGmailSync = async () => {
    trackAnalyticsEvent('ingestion_sync_started', { userId, source: 'gmail' });
    const result = await gmailIngestionConnector.ingestRecent(userId);
    invalidateGmailConnectorPrefs();

    if (!result.skippedReason) {
      invalidatePostGmailSyncCaches(queryClient, userId);
      triggerMotionHaptic('selection');
      if (result.created > 0) {
        trackAnalyticsEvent('ingestion_event_received', { userId, source: 'gmail', created: result.created });
      }
      trackAnalyticsEvent('ingestion_sync_completed', {
        userId,
        source: 'gmail',
        created: result.created,
        scanned: result.scanned ?? 0,
        duplicates: result.duplicates ?? 0,
        ambiguous: result.ambiguous ?? 0,
        failed: result.failed ?? 0,
        detectedCardsCreated: result.detectedCardsCreated ?? 0,
        detectedCardsSkippedDuplicate: result.detectedCardsSkippedDuplicate ?? 0,
        detectedCardsInvalid: result.detectedCardsInvalid ?? 0,
      });
      const detectedSummary =
        (result.detectedCardsCreated ?? 0) > 0
          ? `\nCards auto-added: ${result.detectedCardsCreated ?? 0}`
          : '';
      if (result.created > 0) {
        Alert.alert(
          'Sync complete',
          `${result.created} new Gmail items found.\nScanned: ${result.scanned ?? 0}\nDuplicates: ${result.duplicates ?? 0}\nNeeds review: ${result.ambiguous ?? 0}${detectedSummary}`
        );
      } else {
        Alert.alert(
          'Sync complete',
          `No new Gmail items found.\nScanned: ${result.scanned ?? 0}\nDuplicates: ${result.duplicates ?? 0}\nNeeds review: ${result.ambiguous ?? 0}${detectedSummary}`
        );
      }
      return;
    }

    const message = maskIngestionIssueForUser(result.skippedReason, result.detail);
    trackAnalyticsEvent('ingestion_sync_failed', {
      userId,
      source: 'gmail',
      reason: result.skippedReason,
      detail: result.detail ?? '',
    });
    Alert.alert("Couldn't sync Gmail", message);
  };
  const handleGmailFilterChange = (index: number) => { const nextPolicy = GMAIL_FILTER_OPTIONS[index]?.key ?? 'transactions_only'; if (nextPolicy === gmailFilterPolicy) return; triggerMotionHaptic('selection'); setGmailFilterPolicy.mutate(nextPolicy); trackAnalyticsEvent('gmail_filter_policy_changed', { userId, policy: nextPolicy }); logConsentAudit('gmail_filter_policy', 'updated', gmailFilterPolicy, nextPolicy, 'settings_data_access'); };

  const handleRunSmsSync = async () => {
    if (smsMode !== 'manual') {
      const allowed = await ensureSmsPermission();
      if (!allowed) return;
    }
    trackAnalyticsEvent('ingestion_sync_started', { userId, source: 'sms' });
    const result = await smsIngestionConnector.ingestRecent(userId);
    invalidateSmsConnectorPrefs();

    if (!result.skippedReason) {
      triggerMotionHaptic('selection');
      if (result.created > 0) {
        trackAnalyticsEvent('ingestion_event_received', { userId, source: 'sms', created: result.created });
      }
      trackAnalyticsEvent('ingestion_sync_completed', {
        userId,
        source: 'sms',
        created: result.created,
        scanned: result.scanned ?? 0,
        duplicates: result.duplicates ?? 0,
        ambiguous: result.ambiguous ?? 0,
        failed: result.failed ?? 0,
      });
      if (result.created > 0) {
        Alert.alert(
          'SMS sync complete',
          `${result.created} new SMS items found. Scanned: ${result.scanned ?? 0}, duplicates: ${result.duplicates ?? 0}, needs review: ${result.ambiguous ?? 0}.`
        );
      } else {
        Alert.alert(
          'SMS sync complete',
          `No new SMS items found. Scanned: ${result.scanned ?? 0}, duplicates: ${result.duplicates ?? 0}, needs review: ${result.ambiguous ?? 0}.`
        );
      }
      return;
    }

    const messageByReason: Record<string, string> = {
      mode_manual: 'Switch SMS mode to Verified or Auto to enable parsing.',
      connector_disconnected: 'Enable SMS mode first before running sync.',
      permission_required: 'Android SMS permission is required before sync can run.',
      api_error: result.detail ?? 'SMS parsing failed. Please retry.',
    };
    const message = messageByReason[result.skippedReason] ?? 'SMS sync could not run right now.';
    trackAnalyticsEvent('ingestion_sync_failed', {
      userId,
      source: 'sms',
      reason: result.skippedReason,
      detail: result.detail ?? '',
    });
    Alert.alert("Couldn't sync SMS", message);
  };

  const ensureVoiceQueryPermission = async () => {
    const result = await requestVoiceQueryRuntimePermission();
    if (result.status === 'granted') return true;
    if (result.status === 'unavailable') {
      Alert.alert('Voice query unavailable', result.detail || 'Voice capture is not available in this build on this device.');
      return false;
    }
    triggerMotionHaptic('error');
    Alert.alert('Microphone permission required', result.detail || 'Enable microphone permission to use voice query.');
    return false;
  };

  const ensureLocationPermission = async () => {
    const result = await requestLocationRuntimePermission();
    if (result.status === 'granted') return true;
    if (result.status === 'unavailable') {
      Alert.alert('Location suggestions unavailable', result.detail || 'Location runtime access is not available in this build on this device.');
      return false;
    }
    triggerMotionHaptic('error');
    Alert.alert('Location permission required', result.detail || 'Enable location permission to use nearby merchant suggestions.');
    return false;
  };

  const handleNudgeWindowChange = (index: number) => { const nextValue = NUDGE_WINDOW_OPTIONS[index]?.key ?? '7'; if (nextValue === milestoneNudgeWindow) return; triggerMotionHaptic('selection'); setMilestoneNudgeWindow.mutate(nextValue); trackAnalyticsEvent('milestone_nudge_config_changed', { userId, key: 'window_days', value: nextValue }); };
  const handleNudgeCooldownChange = (index: number) => { const nextValue = NUDGE_COOLDOWN_OPTIONS[index]?.key ?? '12'; if (nextValue === milestoneNudgeCooldown) return; triggerMotionHaptic('selection'); setMilestoneNudgeCooldown.mutate(nextValue); trackAnalyticsEvent('milestone_nudge_config_changed', { userId, key: 'cooldown_hours', value: nextValue }); };
  const handleSessionIdleTimeoutChange = (index: number) => {
    const nextValue = SESSION_IDLE_TIMEOUT_OPTIONS[index]?.key ?? String(DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES);
    if (nextValue === securityIdleTimeoutMinutes) return;
    triggerMotionHaptic('selection');
    setSecurityIdleTimeoutMinutes.mutate(nextValue);
    trackAnalyticsEvent('security_session_idle_timeout_updated', {
      userId,
      source: 'settings',
      timeoutMinutes: Number(nextValue),
    });
    logConsentAudit(
      'security_idle_timeout_minutes',
      'updated',
      securityIdleTimeoutMinutes,
      nextValue,
      'settings_advanced'
    );
  };
  const handleBiometricLockToggle = async (value: boolean) => {
    const prevValue = securityBiometricLockEnabled ? 'true' : 'false';
    const nextValue = value ? 'true' : 'false';

    if (value) {
      const capability = biometricCapability ?? (await getBiometricCapability());
      if (!capability.available) {
        triggerMotionHaptic('error');
        const reason = !capability.hasHardware
          ? 'This device does not support biometric authentication.'
          : 'No biometric profile is enrolled on this device.';
        Alert.alert('Biometric lock unavailable', reason);
        return;
      }

      const verification = await verifyBiometricAccess({
        promptMessage: 'Confirm biometric lock setup',
      });
      if (!verification.success) {
        triggerMotionHaptic('error');
        trackAnalyticsEvent('security_biometric_auth_failed', {
          userId,
          source: 'settings_toggle',
          reason: verification.reason,
        });
        Alert.alert('Verification required', 'Biometric verification was not completed.');
        return;
      }
      trackAnalyticsEvent('security_biometric_auth_succeeded', {
        userId,
        source: 'settings_toggle',
        method: 'device_biometric',
      });
    }

    triggerMotionHaptic('selection');
    await setSecurityBiometricLockEnabled.mutateAsync(nextValue);
    trackAnalyticsEvent(
      value ? 'security_biometric_lock_enabled' : 'security_biometric_lock_disabled',
      { userId, source: 'settings' }
    );
    logConsentAudit(
      'security_biometric_lock_enabled',
      value ? 'enabled' : 'disabled',
      prevValue,
      nextValue,
      'settings_advanced'
    );
  };


  const statusBadgeStyle = (tone: 'success' | 'warning' | 'neutral') => {
    if (tone === 'success') return { backgroundColor: colors.accent.success + '14', borderColor: colors.accent.success + '30' };
    if (tone === 'warning') return { backgroundColor: colors.accent.warning + '14', borderColor: colors.accent.warning + '30' };
    return { backgroundColor: colors.interactive.secondaryBg, borderColor: colors.border.subtle };
  };
  const statusBadgeTextColor = (tone: 'success' | 'warning' | 'neutral') => {
    if (tone === 'success') return colors.accent.success;
    if (tone === 'warning') return colors.accent.warning;
    return colors.text.muted;
  };

  const renderGuidePanel = (
    title: string,
    summary: string,
    details?: string[],
  ) => (
    <View style={s.helperPanel}>
      <View style={s.helperPanelHeaderRow}>
        <View style={{ flex: 1 }}>
          <Text style={s.helperPanelTitle}>{title}</Text>
          <Text style={s.helperPanelText}>{summary}</Text>
        </View>
        {details && details.length > 0 ? (
          <ScalePressable
            onPress={() => {
              triggerMotionHaptic('selection');
              setShowSectionGuide((prev) => !prev);
            }}
            style={s.helperPanelToggle}
            hapticStyle="light"
            accessibilityRole="button"
            accessibilityLabel={showSectionGuide ? 'Hide guide details' : 'Show guide details'}
          >
            <Text style={s.helperPanelToggleText}>{showSectionGuide ? 'Hide' : 'Guide'}</Text>
          </ScalePressable>
        ) : null}
      </View>
      {details && details.length > 0 && showSectionGuide ? (
        <View style={s.helperBulletList}>
          {details.map((detail) => (
            <View key={detail} style={s.helperBulletRow}>
              <View style={s.helperBulletDot} />
              <Text style={s.helperBulletText}>{detail}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );

  const renderSettingsOverview = () => {
    try {
      return (
        <>
          <Text style={s.sectionTitle}>Preferences</Text>
          <View style={s.sectionsList}>
            {SETTINGS_SECTIONS.map((section, index) => {
              const SectionIcon = section.icon;
              const pal = ICON_BG_PALETTE[section.palette] ?? ICON_BG_PALETTE.burnt;
              return (
                <Animated.View
                  key={section.key}
                  entering={FadeInUp
                    .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
                    .delay(withMotionStagger(index, 50, reducedMotion))}
                >
                  <ScalePressable onPress={() => { triggerMotionHaptic('selection'); openSettingsSection(section.key); }} style={s.sectionTile} hapticStyle="light" accessibilityRole="button" accessibilityLabel={section.title} accessibilityHint={section.description}>
                    <View style={[s.sectionTileRail, { backgroundColor: pal.icon + (mode === 'light' ? 'AA' : 'CC') }]} pointerEvents="none" />
                    <View style={[s.sectionTileIcon, { backgroundColor: pal.bg }]}>
                      <SectionIcon size={19} color={pal.icon} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.sectionTileTitle}>{section.title}</Text>
                      <Text style={s.sectionTileDesc}>{section.description}</Text>
                    </View>
                    <View style={s.sectionTileChevron}>
                      <CaretRight size={16} color={colors.text.muted} />
                    </View>
                  </ScalePressable>
                </Animated.View>
              );
            })}
          </View>
          <ScalePressable onPress={handleSignOut} style={s.signOutBtn} hapticStyle="medium" scaleValue={0.94} accessibilityRole="button" accessibilityLabel="Sign out">
            <SignOut size={18} color={colors.accent.danger} />
            <Text style={s.signOutText}>Sign Out</Text>
          </ScalePressable>
        </>
      );
    } catch (error) {
      trackRuntimeError('settings_overview_render', error, { userId, activeSectionKey: activeSectionKey ?? 'overview' });
      return (
        <View style={s.settingCard}>
          <Text style={s.settingLabel}>Couldn&apos;t load settings options</Text>
          <Text style={s.settingDesc}>A UI error occurred while rendering this screen. Reopen Settings or go back to Home and try again.</Text>
          <ScalePressable onPress={() => openSettingsSection(null)} style={s.subtleButton} hapticStyle="light" accessibilityRole="button" accessibilityLabel="Reload settings overview">
            <Text style={s.subtleButtonText}>Reload settings</Text>
          </ScalePressable>
        </View>
      );
    }
  };

  const renderContentBody = () => {
    try {
      return (
        <>
          {user && !activeSectionKey && (
            <Animated.View
              style={s.profileCard}
              entering={FadeInUp
                .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
                .delay(withMotionStagger(1, 60, reducedMotion))}
            >
              {safeProfilePhotoUri ? <Image source={{ uri: safeProfilePhotoUri }} style={s.avatar} /> : null}
              <View style={{ flex: 1 }}>
                <Text style={s.profileName}>{user.displayName}</Text>
                <Text style={s.profileEmail}>{user.email}</Text>
              </View>
            </Animated.View>
          )}

          {!activeSectionKey ? (
            renderSettingsOverview()
          ) : (
            <View style={s.sectionHeaderRow}>
              <View style={s.sectionDetailHero}>
                <LinearGradient
                  colors={PRIMARY_ACTION_GRADIENT.colors}
                  locations={PRIMARY_ACTION_GRADIENT.locations}
                  start={PRIMARY_ACTION_GRADIENT.start}
                  end={PRIMARY_ACTION_GRADIENT.end}
                  style={s.sectionDetailHeroTopRule}
                />
                <View style={s.sectionDetailHeroTopRow}>
                  <ScalePressable onPress={() => { triggerMotionHaptic('selection'); openSettingsSection(null); }} style={s.backButton} hapticStyle="light" accessibilityRole="button" accessibilityLabel="Back to settings categories">
                    <CaretLeft size={16} color={colors.text.primary} />
                    <Text style={s.backButtonText}>Back</Text>
                  </ScalePressable>
                  <View style={s.detailHeroPill}>
                    <Text style={s.detailHeroPillText}>Preferences</Text>
                  </View>
                </View>
                <View style={s.sectionDetailHeroBody}>
                  {activeSectionMeta ? (
                    <View style={[s.sectionDetailHeroIcon, { backgroundColor: activeSectionPalette.bg }]}>
                      <activeSectionMeta.icon size={18} color={activeSectionPalette.icon} />
                    </View>
                  ) : null}
                  <View style={{ flex: 1 }}>
                    <Text style={s.sectionHeaderTitle}>{activeSectionMeta?.title}</Text>
                    <View style={[s.sectionHeaderAccentLine, { backgroundColor: activeSectionPalette.icon + (mode === 'light' ? '26' : '30') }]} />
                    <Text style={s.sectionHeaderDesc}>{activeSectionMeta?.description}</Text>
                  </View>
                </View>
              </View>
            </View>
          )}
        </>
      );
    } catch (error) {
      trackRuntimeError('settings_content_render', error, { userId, activeSectionKey: activeSectionKey ?? 'overview' });
      return (
        <View style={s.settingCard}>
          <Text style={s.settingLabel}>Couldn&apos;t load settings content</Text>
          <Text style={s.settingDesc}>A runtime UI error prevented this section from rendering. Go back to Home or reopen Settings and try again.</Text>
          <ScalePressable onPress={() => openSettingsSection(null)} style={s.subtleButton} hapticStyle="light" accessibilityRole="button" accessibilityLabel="Reload settings">
            <Text style={s.subtleButtonText}>Reload settings</Text>
          </ScalePressable>
        </View>
      );
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenFocusMotion>
      <View style={s.header}>
        <LinearGradient
          colors={PRIMARY_ACTION_GRADIENT.colors}
          locations={PRIMARY_ACTION_GRADIENT.locations}
          start={PRIMARY_ACTION_GRADIENT.start}
          end={PRIMARY_ACTION_GRADIENT.end}
          style={s.headerBottomRule}
        />
        <Animated.Text style={s.title} entering={FadeInDown.duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter).delay(withMotionStagger(0, 60, reducedMotion))}>Settings</Animated.Text>
      </View>

      <View style={s.contentCanvas}>
      <ScrollView ref={scrollRef} style={s.content} contentContainerStyle={[s.contentContainer, { paddingBottom: tabBarHeight + 28 }]} showsVerticalScrollIndicator={false}>
        {renderContentBody()}

        {activeSectionKey === 'data_access' && (
          <>
            <Text style={s.sectionTitle}>Privacy & Data Access</Text>
            {dataAccessEntryContext && !dataAccessEntryDismissed ? (
              <View style={s.settingCard}>
                <View style={[s.statusBadge, statusBadgeStyle('warning'), { alignSelf: 'flex-start' }]}>
                  <Sparkle size={13} color={statusBadgeTextColor('warning')} />
                  <Text style={[s.statusBadgeText, { color: statusBadgeTextColor('warning') }]}>
                    {dataAccessEntryContext.badge}
                  </Text>
                </View>
                <Text style={[s.settingLabel, { marginTop: 10 }]}>{dataAccessEntryContext.title}</Text>
                <Text style={s.settingDesc}>{dataAccessEntryContext.description}</Text>
                <View style={s.inlineActionsWrap}>
                  {dataAccessEntryContext.ctaRoute && dataAccessEntryContext.ctaLabel ? (
                    <ScalePressable
                      onPress={handleDataAccessEntryCta}
                      style={s.revokeButton}
                      hapticStyle="light"
                      accessibilityRole="button"
                      accessibilityLabel={dataAccessEntryContext.ctaLabel}
                    >
                      <Text style={s.revokeButtonText}>{dataAccessEntryContext.ctaLabel}</Text>
                    </ScalePressable>
                  ) : null}
                  <ScalePressable
                    onPress={handleDataAccessEntryDismiss}
                    style={s.revokeButton}
                    hapticStyle="none"
                    accessibilityRole="button"
                    accessibilityLabel="Dismiss entry context"
                  >
                    <Text style={s.revokeButtonText}>Dismiss</Text>
                  </ScalePressable>
                </View>
              </View>
            ) : null}
            <View style={s.settingCard}>
              <Text style={s.miniSectionTitle}>Consent linkage status</Text>
              <Text style={s.settingDesc}>
                Indicates whether current consent toggles are effectively connected for ingestion.
              </Text>
              {consentCenterLoading ? (
                <Text style={[s.settingDesc, { marginTop: 8 }]}>Loading status snapshot...</Text>
              ) : consentLinkageRows.length === 0 ? (
                <Text style={[s.settingDesc, { marginTop: 8 }]}>Status snapshot unavailable right now.</Text>
              ) : (
                <View style={s.labelValueGrid}>
                  {consentLinkageRows.map((row) => {
                    const tone = consentControlStatusTone(row.status);
                    return (
                      <View key={row.key}>
                        <View style={s.labelValueRow}>
                          <Text style={s.labelValueLabel}>{row.label}</Text>
                          <View style={[s.statusBadge, statusBadgeStyle(tone)]}>
                            <Text style={[s.statusBadgeText, { color: statusBadgeTextColor(tone) }]}>
                              {consentControlStatusLabel(row.status)}
                            </Text>
                          </View>
                        </View>
                        <Text style={s.compactHint}>
                          Effective: {row.effective ? 'yes' : 'no'} · {formatConsentLinkageReason(row.reason)}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
            <View style={s.settingCard}>
              <Text style={s.miniSectionTitle}>Gmail consent-connectivity health</Text>
              <Text style={s.settingDesc}>
                Operational snapshot combining consent state and Gmail sync health diagnostics.
              </Text>
              {gmailConsentConnectivityOpsHealth ? (
                <>
                  <View style={s.statusRow}>
                    <View style={[s.statusBadge, statusBadgeStyle(opsHealthTone(gmailConsentConnectivityOpsHealth.status))]}>
                      <Text
                        style={[
                          s.statusBadgeText,
                          { color: statusBadgeTextColor(opsHealthTone(gmailConsentConnectivityOpsHealth.status)) },
                        ]}
                      >
                        {opsHealthLabel(gmailConsentConnectivityOpsHealth.status)}
                      </Text>
                    </View>
                    <Text style={s.metaLine}>
                      Consent {gmailConsentConnectivityOpsHealth.checks.consentCenter} · Sync {gmailConsentConnectivityOpsHealth.checks.gmailSyncHealth}
                    </Text>
                  </View>
                  {gmailSyncHealthSummary?.incrementalMode ? (
                    <Text style={s.compactHint}>
                      Incremental mode: {gmailSyncHealthSummary.incrementalMode.activeMode}
                      {gmailSyncHealthSummary.incrementalMode.degraded
                        ? ` (fallback from ${gmailSyncHealthSummary.incrementalMode.requestedMode})`
                        : ''}
                    </Text>
                  ) : null}
                  {gmailConsentConnectivityOpsHealth.issues.slice(0, 2).map((issue, index) => (
                    <Text key={`${issue.source}-${index}`} style={s.compactHint}>
                      {issue.message}
                    </Text>
                  ))}
                  {gmailConsentConnectivityOpsHealth.recommendedActions.slice(0, 1).map((action) => (
                    <Text key={action} style={[s.compactHint, { color: colors.text.secondary }]}>
                      Next: {action}
                    </Text>
                  ))}
                </>
              ) : (
                <Text style={[s.settingDesc, { marginTop: 8 }]}>Health snapshot unavailable right now.</Text>
              )}
            </View>
            <View style={s.settingCard}>
              <Text style={s.miniSectionTitle}>Data controls health</Text>
              <Text style={s.settingDesc}>
                Unified operational signal for consent linkage, export/delete controls, and retention checkpoints.
              </Text>
              <View style={s.statusRow}>
                <View style={[s.statusBadge, statusBadgeStyle(dataControlsQuickHealth.status === 'pass' ? 'success' : 'warning')]}>
                  <Text
                    style={[
                      s.statusBadgeText,
                      { color: statusBadgeTextColor(dataControlsQuickHealth.status === 'pass' ? 'success' : 'warning') },
                    ]}
                  >
                    {dataControlsQuickHealth.status === 'pass' ? 'Healthy' : 'Needs attention'}
                  </Text>
                </View>
                <Text style={s.metaLine}>
                  Consent {dataControlsQuickHealth.checks.consent} · Export {dataControlsQuickHealth.checks.export} · Delete {dataControlsQuickHealth.checks.delete}
                </Text>
              </View>
              <Text style={s.compactHint}>
                Retention checkpoint: {dataControlsQuickHealth.retentionRecent ? 'recent cleanup run detected' : 'cleanup run not detected in last 30 days'}
              </Text>
              {dataControlsQuickHealth.issues.slice(0, 2).map((issue) => (
                <Text key={issue} style={s.compactHint}>{issue}</Text>
              ))}
              {dataControlsQuickHealth.recommendedActions.slice(0, 1).map((action) => (
                <Text key={action} style={[s.compactHint, { color: colors.text.secondary }]}>
                  Next: {action}
                </Text>
              ))}
            </View>
            {renderGuidePanel(
              'How this works',
              'All permissions here are optional. Recommendations work without them — these just improve accuracy.',
              [
                'Gmail sync uses OAuth and reads only transaction-like emails. Revoke anytime.',
                'SMS parsing runs entirely on-device. Set mode to Manual to stop at any time.',
              ],
            )}
            <View style={s.settingCard}>
              <Text style={s.miniSectionTitle}>Your permissions</Text>
              <Text style={s.settingDesc}>Every permission is optional. Turn any off at any time.</Text>
              <View style={s.labelValueGrid}>
                <View style={s.labelValueRow}>
                  <Text style={s.labelValueLabel}>Gmail data access</Text>
                  <Text style={[s.labelValueValue, { color: gmailDataAccessEnabled ? colors.accent.success : colors.text.muted }]}>{gmailDataAccessEnabled ? 'Granted \u2014 revocable' : 'Not granted'}</Text>
                </View>
                <View style={s.labelValueRow}>
                  <Text style={s.labelValueLabel}>SMS parsing</Text>
                  <Text style={[s.labelValueValue, { color: smsMode !== 'manual' ? colors.accent.success : colors.text.muted }]}>{smsMode !== 'manual' ? `Granted (${SMS_MODE_OPTIONS.find((o) => o.key === smsMode)?.label ?? smsMode}) \u2014 revocable` : 'Not granted'}</Text>
                </View>
                <View style={s.labelValueRow}>
                  <Text style={s.labelValueLabel}>Voice query</Text>
                  <Text style={[s.labelValueValue, { color: voiceQueryEnabled ? colors.accent.success : colors.text.muted }]}>{voiceQueryEnabled ? 'Granted \u2014 revocable' : 'Not granted'}</Text>
                </View>
                <View style={s.labelValueRow}>
                  <Text style={s.labelValueLabel}>Share intake</Text>
                  <Text style={[s.labelValueValue, { color: shareIntentEnabled ? colors.accent.success : colors.text.muted }]}>{shareIntentEnabled ? 'Granted \u2014 revocable' : 'Not granted'}</Text>
                </View>
                <View style={s.labelValueRow}>
                  <Text style={s.labelValueLabel}>Location suggestions</Text>
                  <Text style={[s.labelValueValue, { color: locationSuggestionsEnabled ? colors.accent.success : colors.text.muted }]}>{locationSuggestionsEnabled ? 'Granted \u2014 revocable' : 'Not granted'}</Text>
                </View>
              </View>
            </View>
            <View style={s.settingCard}>
              <View style={s.settingRow}>
                <View style={[s.settingIcon, { backgroundColor: ICON_BG_PALETTE.burnt.bg }]}><EnvelopeSimple size={18} color={ICON_BG_PALETTE.burnt.icon} /></View>
                <View style={{ flex: 1 }}><Text style={s.settingLabel}>Gmail data access</Text><Text style={s.settingDesc}>Optional — sync transaction emails. Revoke anytime.</Text></View>
                <Switch value={gmailDataAccessEnabled} onValueChange={async (value) => { triggerMotionHaptic('selection'); const prevValue = gmailDataAccessEnabled ? 'true' : 'false'; const nextValue = value ? 'true' : 'false'; await setGmailDataAccess.mutateAsync(nextValue); trackAnalyticsEvent(value ? 'consent_granted' : 'consent_revoked', { userId, source: 'gmail_data_access' }); logConsentAudit('gmail_data_access_consent', value ? 'granted' : 'revoked', prevValue, nextValue, 'settings_data_access'); if (!value) { await gmailIngestionConnector.disconnect(userId); logConsentAudit('gmail_oauth_connector', 'connector_disconnected', gmailConnectorConnected ? 'true' : 'false', 'false', 'settings_data_access', { reason: 'consent_revoked' }); } invalidateGmailConnectorPrefs(); }} trackColor={{ false: colors.switch.trackOff, true: colors.switch.trackOn }} thumbColor={colors.switch.thumb} />
              </View>
              <View style={s.statusRow}>
                <View style={[s.statusBadge, statusBadgeStyle(gmailDataAccessEnabled ? 'success' : 'neutral')]}>
                  <ShieldCheck size={13} color={statusBadgeTextColor(gmailDataAccessEnabled ? 'success' : 'neutral')} />
                  <Text style={[s.statusBadgeText, { color: statusBadgeTextColor(gmailDataAccessEnabled ? 'success' : 'neutral') }]}>{gmailDataAccessEnabled ? 'Enabled' : 'Not set up'}</Text>
                </View>
                <View style={[s.statusBadge, statusBadgeStyle(gmailConnectorConnected ? 'success' : 'neutral')]}>
                  <EnvelopeSimple size={13} color={statusBadgeTextColor(gmailConnectorConnected ? 'success' : 'neutral')} />
                  <Text style={[s.statusBadgeText, { color: statusBadgeTextColor(gmailConnectorConnected ? 'success' : 'neutral') }]}>
                    {gmailConnectorConnected ? 'Connected' : !gmailDataAccessEnabled ? 'Not set up' : 'Not connected'}
                  </Text>
                </View>
              </View>
              <View style={s.inlineActionsWrap}>
                {gmailDataAccessEnabled ? (gmailConnectorConnected ? (
                  <>
                    <ScalePressable onPress={handleRunGmailSync} style={s.revokeButton} hapticStyle="light" accessibilityRole="button" accessibilityLabel="Run Gmail sync"><Text style={s.revokeButtonText}>Run sync</Text></ScalePressable>
                    <ScalePressable onPress={async () => { triggerMotionHaptic('selection'); await gmailIngestionConnector.disconnect(userId); logConsentAudit('gmail_oauth_connector', 'connector_disconnected', gmailConnectorConnected ? 'true' : 'false', 'false', 'settings_data_access', { reason: 'manual_disconnect' }); invalidateGmailConnectorPrefs(); }} style={s.revokeButton} hapticStyle="light" accessibilityRole="button" accessibilityLabel="Disconnect Gmail"><Text style={s.revokeButtonText}>Disconnect</Text></ScalePressable>
                  </>
                ) : (
                  <ScalePressable onPress={handleConnectGmail} style={s.revokeButton} hapticStyle="light" accessibilityRole="button" accessibilityLabel="Connect Gmail"><Text style={s.revokeButtonText}>Connect Gmail</Text></ScalePressable>
                )) : null}
              </View>

              <View style={s.metaCluster}>
                <View style={s.labelValueGrid}>
                  <View style={s.labelValueRow}>
                    <Text style={s.labelValueLabel}>Connector</Text>
                    <Text style={s.labelValueValue}>{gmailConnectorConnected ? 'Connected (OAuth)' : !gmailDataAccessEnabled ? 'Not set up' : 'Not connected'}</Text>
                  </View>
                  <View style={s.labelValueRow}>
                    <Text style={s.labelValueLabel}>Last sync</Text>
                    <Text style={s.labelValueValue}>{gmailLastSyncLabel.replace('Last sync: ', '')}</Text>
                  </View>
                </View>
                {gmailDataAccessEnabled && !gmailConnectorConnected ? (
                  <Text style={[s.compactHint, { marginTop: 8 }]}>Connect your Google account to start sync. You can disconnect anytime.</Text>
                ) : !gmailDataAccessEnabled ? (
                  <Text style={[s.compactHint, { marginTop: 8 }]}>Optional — enable to sync transaction-like emails. You can revoke access anytime.</Text>
                ) : null}
              </View>

              <ScalePressable onPress={() => setShowGmailDetails((prev) => !prev)} style={s.disclosureButton} hapticStyle="light" accessibilityRole="button" accessibilityLabel={showGmailDetails ? 'Hide Gmail advanced settings' : 'Show Gmail advanced settings'}>
                <Text style={s.disclosureButtonText}>{showGmailDetails ? 'Hide advanced Gmail settings' : 'Advanced Gmail settings'}</Text>
                <CaretRight size={16} color={colors.text.muted} />
              </ScalePressable>

              {showGmailDetails ? (
                <View style={s.subCard}>
                  <Text style={s.settingLabel}>Gmail filter policy</Text>
                  <Text style={s.settingDesc}>Control sync scope for speed vs coverage.</Text>
                  <View style={{ marginTop: 10 }}><SegmentedControl options={GMAIL_FILTER_OPTIONS} value={gmailFilterIndex} onChange={handleGmailFilterChange} /></View>
                  <Text style={s.consentHint}>{GMAIL_FILTER_HELPER[gmailFilterPolicy] ?? GMAIL_FILTER_HELPER.transactions_only}</Text>
                  {gmailLastErrorLabel ? <Text style={s.consentHint}>{gmailLastErrorLabel}</Text> : null}
                  <Text style={s.consentHint}>Only minimum transaction metadata required for rewards is processed. Revoke anytime.</Text>
                </View>
              ) : null}
            </View>

            <View style={s.settingCard}>
              <View style={[s.settingRow, { marginBottom: 10 }]}>
                <View style={[s.settingIcon, { backgroundColor: ICON_BG_PALETTE.yellow.bg }]}><ChatCentered size={18} color={ICON_BG_PALETTE.yellow.icon} /></View>
                <View style={{ flex: 1 }}><Text style={s.settingLabel}>SMS parsing mode (Android)</Text><Text style={s.settingDesc}>Optional — on-device SMS parsing. Revert to Manual anytime.</Text></View>
              </View>
              <SegmentedControl options={SMS_MODE_OPTIONS} value={smsModeIndex} onChange={handleSmsModeChange} />
              <Text style={s.consentHint}>{SMS_MODE_HELPER[smsMode] ?? SMS_MODE_HELPER.manual}</Text>
              <View style={s.statusRow}>
                <View style={[s.statusBadge, statusBadgeStyle(smsPermissionStatus.tone === 'success' ? 'success' : smsPermissionStatus.tone === 'warning' ? 'warning' : 'neutral')]}>
                  <ShieldCheck size={13} color={statusBadgeTextColor(smsPermissionStatus.tone === 'success' ? 'success' : smsPermissionStatus.tone === 'warning' ? 'warning' : 'neutral')} />
                  <Text style={[s.statusBadgeText, { color: statusBadgeTextColor(smsPermissionStatus.tone === 'success' ? 'success' : smsPermissionStatus.tone === 'warning' ? 'warning' : 'neutral') }]}>{smsPermissionStatus.label}</Text>
                </View>
                {smsPermissionState === 'required' && smsMode !== 'manual' ? (<ScalePressable onPress={async () => { await ensureSmsPermission(); }} style={s.revokeButton} hapticStyle="light" accessibilityRole="button" accessibilityLabel="Grant SMS permission"><Text style={s.revokeButtonText}>Grant permission</Text></ScalePressable>) : null}
              </View>
              <Text style={s.consentHint}>{smsPermissionStatus.detail}</Text>
              <View style={s.metaCluster}>
                <View style={s.labelValueGrid}>
                  <View style={s.labelValueRow}>
                    <Text style={s.labelValueLabel}>Mode</Text>
                    <Text style={s.labelValueValue}>{SMS_MODE_OPTIONS.find((o) => o.key === smsMode)?.label ?? 'Manual'}</Text>
                  </View>
                  <View style={s.labelValueRow}>
                    <Text style={s.labelValueLabel}>Last sync</Text>
                    <Text style={s.labelValueValue}>{smsLastSyncLabel.replace('SMS last sync: ', '')}</Text>
                  </View>
                </View>
                {smsLastErrorLabel ? <Text style={[s.compactHint, { marginTop: 8 }]}>{smsLastErrorLabel}</Text> : null}
              </View>
              <View style={s.inlineActionsWrap}>
                <ScalePressable onPress={handleRunSmsSync} style={s.revokeButton} hapticStyle="light" accessibilityRole="button" accessibilityLabel="Run SMS parsing sync"><Text style={s.revokeButtonText}>Run SMS sync</Text></ScalePressable>
                {smsPermissionState === 'required' && smsMode !== 'manual' ? (
                  <ScalePressable onPress={async () => { await ensureSmsPermission(); }} style={s.revokeButton} hapticStyle="light" accessibilityRole="button" accessibilityLabel="Grant SMS permission"><Text style={s.revokeButtonText}>Grant permission</Text></ScalePressable>
                ) : null}
              </View>
            </View>

            <View style={s.settingCard}>
              <View style={[s.settingRow, { marginBottom: 10 }]}>
                <View style={[s.settingIcon, { backgroundColor: ICON_BG_PALETTE.blue.bg }]}><ShieldCheck size={18} color={ICON_BG_PALETTE.blue.icon} /></View>
                <View style={{ flex: 1 }}><Text style={s.settingLabel}>Data rights</Text><Text style={s.settingDesc}>Export a copy or permanently delete all ingested data.</Text></View>
              </View>

              <View style={s.dataRightsActions}>
                <ScalePressable onPress={handleExportData} style={s.dataRightsButton} hapticStyle="light" accessibilityRole="button" accessibilityLabel="Export my data">
                  <DownloadSimple size={16} color={ICON_BG_PALETTE.blue.icon} />
                  <Text style={s.dataRightsButtonLabel}>{exportStatus === 'running' ? 'Preparing\u2026' : 'Export my data'}</Text>
                  <View style={[s.dataRightsStatusDot, dataRightsStatusDotColor(exportStatus, colors)]} />
                </ScalePressable>

                <ScalePressable onPress={handleDeleteData} style={s.dataRightsButton} hapticStyle="light" accessibilityRole="button" accessibilityLabel="Delete ingested data">
                  <Trash size={16} color={colors.accent.danger} />
                  <Text style={[s.dataRightsButtonLabel, { color: colors.accent.danger }]}>{deleteStatus === 'running' ? 'Checking\u2026' : 'Delete my data'}</Text>
                  <View style={[s.dataRightsStatusDot, dataRightsStatusDotColor(deleteStatus, colors)]} />
                </ScalePressable>

                <ScalePressable
                  onPress={() => { void handlePreviewDeleteData(); }}
                  style={s.dataRightsButton}
                  hapticStyle="light"
                  accessibilityRole="button"
                  accessibilityLabel="Preview ingested data deletion impact"
                  disabled={deletePreviewLoading}
                >
                  <Sparkle size={16} color={ICON_BG_PALETTE.grey.icon} />
                  <Text style={s.dataRightsButtonLabel}>
                    {deletePreviewLoading ? 'Previewing\u2026' : 'Preview deletion impact'}
                  </Text>
                  <View style={[s.dataRightsStatusDot, { backgroundColor: deletePreview ? colors.status.info : colors.text.muted }]} />
                </ScalePressable>

                <ScalePressable
                  onPress={() => { void handleRunDataControlsVerification(); }}
                  style={s.dataRightsButton}
                  hapticStyle="light"
                  accessibilityRole="button"
                  accessibilityLabel="Run data controls verification snapshot"
                  disabled={dataControlsVerificationStatus === 'running'}
                >
                  <ShieldCheck size={16} color={ICON_BG_PALETTE.burnt.icon} />
                  <Text style={s.dataRightsButtonLabel}>
                    {dataControlsVerificationStatus === 'running' ? 'Verifying…' : 'Verify controls snapshot'}
                  </Text>
                  <View style={[s.dataRightsStatusDot, dataRightsStatusDotColor(dataControlsVerificationStatus, colors)]} />
                </ScalePressable>
              </View>

              <View style={s.dataRightsTimeline}>
                <Text style={s.miniSectionTitle}>Activity</Text>
                <View style={s.dataRightsTimelineRow}>
                  <Text style={s.dataRightsTimelineLabel}>Export</Text>
                  <View style={[s.statusBadge, dataRightsStatusBadgeBg(exportStatus, colors)]}>
                    <Text style={[s.statusBadgeText, dataRightsStatusBadgeText(exportStatus, colors)]}>{dataRightsStatusLabel(exportStatus)}</Text>
                  </View>
                  <Text style={s.dataRightsTimelineValue}>{lastExportAt ? formatAuditDate(lastExportAt) : 'Never run'}</Text>
                </View>
                <View style={s.dataRightsTimelineRow}>
                  <Text style={s.dataRightsTimelineLabel}>Delete</Text>
                  <View style={[s.statusBadge, dataRightsStatusBadgeBg(deleteStatus, colors)]}>
                    <Text style={[s.statusBadgeText, dataRightsStatusBadgeText(deleteStatus, colors)]}>{dataRightsStatusLabel(deleteStatus)}</Text>
                  </View>
                  <Text style={s.dataRightsTimelineValue}>{lastDeleteAt ? formatAuditDate(lastDeleteAt) : 'Never run'}</Text>
                </View>
              </View>

              <Text style={s.consentHint}>Export creates a JSON bundle of your consent log, ingestion events, and preferences. Delete permanently removes all ingested data and cannot be undone.</Text>
              {deletePreview ? (
                <View style={s.subCard}>
                  <Text style={s.miniSectionTitle}>Delete preview</Text>
                  <View style={s.labelValueGrid}>
                    <View style={s.labelValueRow}>
                      <Text style={s.labelValueLabel}>Ingestion events</Text>
                      <Text style={s.labelValueValue}>{deletePreview.deleted.ingestionEvents}</Text>
                    </View>
                    <View style={s.labelValueRow}>
                      <Text style={s.labelValueLabel}>Consent audit events</Text>
                      <Text style={s.labelValueValue}>{deletePreview.deleted.consentAuditEvents}</Text>
                    </View>
                    <View style={s.labelValueRow}>
                      <Text style={s.labelValueLabel}>Preferences</Text>
                      <Text style={s.labelValueValue}>{deletePreview.deleted.preferences}</Text>
                    </View>
                    <View style={s.labelValueRow}>
                      <Text style={s.labelValueLabel}>Favorites prefs</Text>
                      <Text style={s.labelValueValue}>{deletePreview.preferenceBreakdown.favorites}</Text>
                    </View>
                    <View style={s.labelValueRow}>
                      <Text style={s.labelValueLabel}>Connector prefs</Text>
                      <Text style={s.labelValueValue}>{deletePreview.preferenceBreakdown.connector_state}</Text>
                    </View>
                  </View>
                  <Text style={[s.compactHint, { marginTop: 8 }]}>
                    Preview generated: {deletePreviewGeneratedAt ? formatAuditDate(deletePreviewGeneratedAt) : 'just now'}
                  </Text>
                </View>
              ) : null}

              {dataControlsVerificationSnapshot ? (
                <View style={s.subCard}>
                  <Text style={s.miniSectionTitle}>Controls verification snapshot</Text>
                  <View style={s.statusRow}>
                    <View
                      style={[
                        s.statusBadge,
                        statusBadgeStyle(complianceStatusTone(dataControlsVerificationSnapshot.opsHealth.status)),
                      ]}
                    >
                      <Text
                        style={[
                          s.statusBadgeText,
                          {
                            color: statusBadgeTextColor(
                              complianceStatusTone(dataControlsVerificationSnapshot.opsHealth.status)
                            ),
                          },
                        ]}
                      >
                        {complianceStatusLabel(dataControlsVerificationSnapshot.opsHealth.status)}
                      </Text>
                    </View>
                    <Text style={s.metaLine}>Last run: {formatAuditDate(dataControlsVerificationSnapshot.generatedAt)}</Text>
                  </View>
                  <View style={s.labelValueGrid}>
                    <View style={s.labelValueRow}>
                      <Text style={s.labelValueLabel}>Export verification</Text>
                      <Text style={s.labelValueValue}>
                        {complianceStatusLabel(dataControlsVerificationSnapshot.exportVerification.status)} · {dataControlsVerificationSnapshot.exportVerification.issues.length} issues
                      </Text>
                    </View>
                    <View style={s.labelValueRow}>
                      <Text style={s.labelValueLabel}>Delete reconciliation</Text>
                      <Text style={s.labelValueValue}>
                        {complianceStatusLabel(dataControlsVerificationSnapshot.deleteReconciliation.status)} · {dataControlsVerificationSnapshot.deleteReconciliation.issues.length} issues
                      </Text>
                    </View>
                    <View style={s.labelValueRow}>
                      <Text style={s.labelValueLabel}>Retention execution</Text>
                      <Text style={s.labelValueValue}>
                        {dataControlsVerificationSnapshot.retentionBatchPlan.totals.batches} batches · {dataControlsVerificationSnapshot.retentionBatchPlan.warnings.length} warnings
                      </Text>
                    </View>
                  </View>
                  {dataControlsVerificationSnapshot.opsHealth.issues.slice(0, 2).map((issue, index) => (
                    <Text key={`${issue.source}-${index}`} style={s.compactHint}>
                      {issue.message}
                    </Text>
                  ))}
                  {dataControlsVerificationSnapshot.opsHealth.recommendedActions.slice(0, 1).map((action) => (
                    <Text key={action} style={[s.compactHint, { color: colors.text.secondary }]}>
                      Next: {action}
                    </Text>
                  ))}
                </View>
              ) : null}
            </View>

            <View style={s.settingCard}>
              <Text style={s.miniSectionTitle}>Review & support</Text>
              <Text style={s.settingDesc}>Unverified parsed transactions are held for review before they affect recommendations.</Text>
              <ScalePressable onPress={() => router.push('/(tabs)/parser-review' as never)} style={s.subtleButton} hapticStyle="light" accessibilityRole="button" accessibilityLabel="Open parser review inbox"><Text style={s.subtleButtonText}>Open parser review inbox</Text></ScalePressable>
              <Text style={s.trustNote}>You control consent for Gmail and SMS at all times. Recommendations continue to work without these permissions.</Text>
            </View>

            <View style={s.settingCard}>
              <Text style={s.miniSectionTitle}>Consent activity log</Text>
              <Text style={s.settingDesc}>Recent changes to your data permissions.</Text>
              <View style={s.statusRow}>
                <View style={[s.statusBadge, dataRightsStatusBadgeBg(consentAuditExportStatus, colors)]}>
                  <Text style={[s.statusBadgeText, dataRightsStatusBadgeText(consentAuditExportStatus, colors)]}>
                    {dataRightsStatusLabel(consentAuditExportStatus)}
                  </Text>
                </View>
                <Text style={s.metaLine}>
                  {consentAuditExportedAt ? `Last export: ${formatAuditDate(consentAuditExportedAt)}` : 'Last export: never'}
                </Text>
              </View>
              <ScalePressable
                onPress={() => { void handleExportConsentAuditLog(); }}
                style={s.subtleButton}
                hapticStyle="light"
                disabled={consentAuditExportStatus === 'running'}
                accessibilityRole="button"
                accessibilityLabel="Export consent activity log as CSV"
              >
                <Text style={s.subtleButtonText}>
                  {consentAuditExportStatus === 'running' ? 'Preparing consent log...' : 'Export consent log CSV'}
                </Text>
              </ScalePressable>
              {auditLoading ? (
                <Text style={[s.settingDesc, { marginTop: 8 }]}>Loading activity...</Text>
              ) : auditEvents.length === 0 ? (
                <Text style={[s.settingDesc, { marginTop: 8 }]}>No consent changes recorded yet.</Text>
              ) : (
                <View style={[s.labelValueGrid, { marginTop: 8 }]}>
                  {auditEvents.slice(0, 10).map((evt) => (
                    <View key={evt.id} style={s.labelValueRow}>
                      <Text style={s.labelValueLabel} numberOfLines={1}>{humanizeConsentKey(evt.consentKey)} — {evt.eventType}</Text>
                      <Text style={s.labelValueValue}>{formatAuditDate(evt.createdAt)}</Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          </>
        )}

        {activeSectionKey === 'general' && (
          <>
            <Text style={s.sectionTitle}>Recommendations</Text>
            {renderGuidePanel('Recommendation behavior', 'These preferences change ranking defaults and display format. You can still override them on each merchant search.')}
            <View style={s.settingCard}>
              <View style={s.settingRow}>
                <View style={[s.settingIcon, { backgroundColor: ICON_BG_PALETTE.yellow.bg }]}><Lightning size={18} color={ICON_BG_PALETTE.yellow.icon} /></View>
                <View style={{ flex: 1 }}><Text style={s.settingLabel}>Milestone boosting</Text><Text style={s.settingDesc}>Prioritize cards near milestone bonuses</Text></View>
                <Switch value={milestoneBoostEnabled} onValueChange={async (value) => { triggerMotionHaptic('selection'); await setMilestoneBoost.mutateAsync(value ? 'true' : 'false'); queryClient.invalidateQueries({ queryKey: ['recommendations'] }); }} trackColor={{ false: colors.switch.trackOff, true: colors.switch.trackOn }} thumbColor={colors.switch.thumb} />
              </View>
            </View>
            <View style={s.settingCard}>
              <Text style={s.settingLabel}>Default payment channel</Text>
              <Text style={s.settingDesc}>Preselect this channel in merchant search</Text>
              <View style={{ marginTop: 10 }}><SegmentedControl options={channelOptions} value={selectedChannelIndex} onChange={(index) => { triggerMotionHaptic('selection'); setDefaultChannel.mutate(channelOptions[index]?.key ?? 'online'); }} /></View>
            </View>
            <View style={s.settingCard}>
              <Text style={s.settingLabel}>Reward display mode</Text>
              <Text style={s.settingDesc}>Choose cash value or points-first view</Text>
              <View style={{ marginTop: 10 }}><SegmentedControl options={displayOptions} value={displayModeIndex} onChange={(index) => { triggerMotionHaptic('selection'); setRewardDisplay.mutate(displayOptions[index]?.key ?? 'cash'); }} /></View>
            </View>
          </>
        )}

        {activeSectionKey === 'automation' && (
          <>
            <Text style={s.sectionTitle}>Automation</Text>
            {renderGuidePanel('Reminder cadence', 'Use a shorter window for urgent nudges only, or widen the window to plan milestone spend earlier.')}
            <View style={s.settingCard}>
              <View style={s.settingRow}>
                <View style={[s.settingIcon, { backgroundColor: ICON_BG_PALETTE.burnt.bg }]}><Bell size={18} color={ICON_BG_PALETTE.burnt.icon} /></View>
                <View style={{ flex: 1 }}><Text style={s.settingLabel}>Milestone reminders</Text><Text style={s.settingDesc}>Notify when milestone deadlines are near</Text></View>
                <Switch value={reminderEnabled} onValueChange={async (value) => { triggerMotionHaptic('selection'); await setMilestoneReminder.mutateAsync(value ? 'true' : 'false'); }} trackColor={{ false: colors.switch.trackOff, true: colors.switch.trackOn }} thumbColor={colors.switch.thumb} />
              </View>
            </View>
            <View style={s.settingCard}>
              <Text style={s.settingLabel}>Reminder window</Text>
              <Text style={s.settingDesc}>Show milestone nudges for deadlines within this window</Text>
              <View style={{ marginTop: 10 }}><SegmentedControl options={NUDGE_WINDOW_OPTIONS} value={nudgeWindowIndex} onChange={handleNudgeWindowChange} /></View>
              <Text style={s.consentHint}>{NUDGE_WINDOW_HELPER[milestoneNudgeWindow] ?? NUDGE_WINDOW_HELPER['7']}</Text>
            </View>
            <View style={s.settingCard}>
              <Text style={s.settingLabel}>Reminder frequency</Text>
              <Text style={s.settingDesc}>Minimum gap before repeating the same milestone alert</Text>
              <View style={{ marginTop: 10 }}><SegmentedControl options={NUDGE_COOLDOWN_OPTIONS} value={nudgeCooldownIndex} onChange={handleNudgeCooldownChange} /></View>
              <Text style={s.consentHint}>{NUDGE_COOLDOWN_HELPER[milestoneNudgeCooldown] ?? NUDGE_COOLDOWN_HELPER['12']}</Text>
            </View>
          </>
        )}

        {activeSectionKey === 'advanced' && (
          <>
            <Text style={s.sectionTitle}>Tools & Support</Text>
            {renderGuidePanel('Operational tools', 'Use these options for parser review, data resets, and optional input helpers. Core recommendations continue to work without enabling helper inputs.')}
            <Text style={s.sectionTitle}>Data</Text>
            <View style={s.settingCard}>
              <View style={[s.settingRow, { marginBottom: 10 }]}>
                <View style={[s.settingIcon, { backgroundColor: ICON_BG_PALETTE.orange.bg }]}><Database size={18} color={ICON_BG_PALETTE.orange.icon} /></View>
                <View style={{ flex: 1 }}><Text style={s.settingLabel}>Transaction history</Text><Text style={s.settingDesc}>{summary?.totalTransactions ?? 0} logged · ₹{Math.round(summary?.totalExpectedRewards ?? 0)} rewards optimized</Text></View>
              </View>
              <ScalePressable onPress={handleClearRecents} style={s.subtleButton} hapticStyle="light"><Text style={s.subtleButtonText}>Clear recent merchants</Text></ScalePressable>
              <ScalePressable onPress={handleClearHistory} style={s.subtleButton} hapticStyle="light"><Text style={s.subtleButtonText}>Clear transaction history</Text></ScalePressable>
            </View>

            <Text style={s.sectionTitle}>Input Helpers</Text>
            <View style={s.settingCard}>
              <View style={s.settingRow}>
                <View style={[s.settingIcon, { backgroundColor: ICON_BG_PALETTE.orange.bg }]}><ShareNetwork size={18} color={ICON_BG_PALETTE.orange.icon} /></View>
                <View style={{ flex: 1 }}><Text style={s.settingLabel}>Share-to-search intake</Text><Text style={s.settingDesc}>Use shared links/text to prefill merchant search.</Text></View>
                <Switch value={shareIntentEnabled} onValueChange={async (value) => { triggerMotionHaptic('selection'); const prevValue = shareIntentEnabled ? 'true' : 'false'; const nextValue = value ? 'true' : 'false'; await setShareIntentEnabled.mutateAsync(nextValue); trackAnalyticsEvent(value ? 'consent_granted' : 'consent_revoked', { userId, source: 'share_intent' }); logConsentAudit('share_intent_enabled', value ? 'granted' : 'revoked', prevValue, nextValue, 'settings_advanced'); }} trackColor={{ false: colors.switch.trackOff, true: colors.switch.trackOn }} thumbColor={colors.switch.thumb} />
              </View>
            </View>
            <View style={s.settingCard}>
              <View style={s.settingRow}>
                <View style={[s.settingIcon, { backgroundColor: ICON_BG_PALETTE.burnt.bg }]}><Microphone size={18} color={ICON_BG_PALETTE.burnt.icon} /></View>
                <View style={{ flex: 1 }}><Text style={s.settingLabel}>Voice query (beta)</Text><Text style={s.settingDesc}>Enable voice-based merchant search input.</Text></View>
                <Switch value={voiceQueryEnabled} onValueChange={async (value) => { if (value) { const allowed = await ensureVoiceQueryPermission(); if (!allowed) return; } triggerMotionHaptic('selection'); const prevValue = voiceQueryEnabled ? 'true' : 'false'; const nextValue = value ? 'true' : 'false'; await setVoiceQueryEnabled.mutateAsync(nextValue); trackAnalyticsEvent(value ? 'consent_granted' : 'consent_revoked', { userId, source: 'voice_query' }); logConsentAudit('voice_query_enabled', value ? 'granted' : 'revoked', prevValue, nextValue, 'settings_advanced'); }} trackColor={{ false: colors.switch.trackOff, true: colors.switch.trackOn }} thumbColor={colors.switch.thumb} />
              </View>
            </View>
            <View style={s.settingCard}>
              <View style={s.settingRow}>
                <View style={[s.settingIcon, { backgroundColor: ICON_BG_PALETTE.yellow.bg }]}><MapPin size={18} color={ICON_BG_PALETTE.yellow.icon} /></View>
                <View style={{ flex: 1 }}><Text style={s.settingLabel}>Location suggestions</Text><Text style={s.settingDesc}>Suggest nearby merchants using on-device location.</Text></View>
                <Switch value={locationSuggestionsEnabled} onValueChange={async (value) => { if (value) { const allowed = await ensureLocationPermission(); if (!allowed) return; } triggerMotionHaptic('selection'); const prevValue = locationSuggestionsEnabled ? 'true' : 'false'; const nextValue = value ? 'true' : 'false'; await setLocationSuggestionsEnabled.mutateAsync(nextValue); trackAnalyticsEvent(value ? 'consent_granted' : 'consent_revoked', { userId, source: 'location_suggestions' }); logConsentAudit('location_suggestions_enabled', value ? 'granted' : 'revoked', prevValue, nextValue, 'settings_advanced'); }} trackColor={{ false: colors.switch.trackOff, true: colors.switch.trackOn }} thumbColor={colors.switch.thumb} />
              </View>
            </View>

            <Text style={s.sectionTitle}>Session Security</Text>
            <View style={s.settingCard}>
              <View style={s.settingRow}>
                <View style={[s.settingIcon, { backgroundColor: ICON_BG_PALETTE.blue.bg }]}><ShieldCheck size={18} color={ICON_BG_PALETTE.blue.icon} /></View>
                <View style={{ flex: 1 }}><Text style={s.settingLabel}>Idle lock</Text><Text style={s.settingDesc}>Signs out after app stays in background beyond your timeout.</Text></View>
                <Switch value={securityIdleLockEnabled} onValueChange={async (value) => { triggerMotionHaptic('selection'); const prevValue = securityIdleLockEnabled ? 'true' : 'false'; const nextValue = value ? 'true' : 'false'; await setSecurityIdleLockEnabled.mutateAsync(nextValue); trackAnalyticsEvent(value ? 'security_session_idle_lock_enabled' : 'security_session_idle_lock_disabled', { userId, source: 'settings' }); logConsentAudit('security_idle_lock_enabled', value ? 'enabled' : 'disabled', prevValue, nextValue, 'settings_advanced'); }} trackColor={{ false: colors.switch.trackOff, true: colors.switch.trackOn }} thumbColor={colors.switch.thumb} />
              </View>
              <View style={{ marginTop: 10 }}><SegmentedControl options={sessionIdleTimeoutOptions} value={sessionIdleTimeoutIndex} onChange={handleSessionIdleTimeoutChange} /></View>
              <Text style={s.consentHint}>{SESSION_IDLE_TIMEOUT_HELPER[securityIdleTimeoutMinutes] ?? SESSION_IDLE_TIMEOUT_HELPER['15']}</Text>
              <View style={s.statusRow}>
                <View style={[s.statusBadge, statusBadgeStyle(securityIdleLockEnabled ? 'success' : 'neutral')]}>
                  <ShieldCheck size={13} color={statusBadgeTextColor(securityIdleLockEnabled ? 'success' : 'neutral')} />
                  <Text style={[s.statusBadgeText, { color: statusBadgeTextColor(securityIdleLockEnabled ? 'success' : 'neutral') }]}>
                    {securityIdleLockEnabled ? `Enabled · ${securityIdleTimeoutMinutes}m` : 'Disabled'}
                  </Text>
                </View>
              </View>
              <View style={s.separator} />
              <View style={s.settingRow}>
                <View style={[s.settingIcon, { backgroundColor: ICON_BG_PALETTE.burnt.bg }]}><ShieldCheck size={18} color={ICON_BG_PALETTE.burnt.icon} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.settingLabel}>Biometric unlock</Text>
                  <Text style={s.settingDesc}>Require Face ID / fingerprint when signing in or restoring a session.</Text>
                </View>
                <Switch
                  value={securityBiometricLockEnabled}
                  onValueChange={(value) => {
                    void handleBiometricLockToggle(value);
                  }}
                  trackColor={{ false: colors.switch.trackOff, true: colors.switch.trackOn }}
                  thumbColor={colors.switch.thumb}
                />
              </View>
              <Text style={s.consentHint}>
                {biometricCapability?.available
                  ? `Available (${biometricCapability.supportedTypes.join(', ') || 'biometric'})`
                  : biometricCapability && !biometricCapability.hasHardware
                    ? 'Unavailable on this device.'
                    : biometricCapability && !biometricCapability.isEnrolled
                      ? 'Set up biometric authentication in device settings to enable.'
                      : 'Checking biometric capability...'}
              </Text>
            </View>

            <Text style={s.sectionTitle}>About</Text>
            <View style={s.settingCard}>
              <View style={s.settingRow}>
                <View style={[s.settingIcon, { backgroundColor: ICON_BG_PALETTE.grey.bg }]}><Sparkle size={18} color={ICON_BG_PALETTE.grey.icon} /></View>
                <View style={{ flex: 1 }}><Text style={s.settingLabel}>Card Co-Pilot v4</Text><Text style={s.settingDesc}>Built for reward optimization and milestone tracking</Text></View>
              </View>
            </View>
            <ScalePressable onPress={handleSignOut} style={s.signOutBtn} hapticStyle="medium" scaleValue={0.94} accessibilityRole="button" accessibilityLabel="Sign out">
              <SignOut size={18} color={colors.accent.danger} />
              <Text style={s.signOutText}>Sign Out</Text>
            </ScalePressable>
          </>
        )}

        {activeSectionKey && activeSectionKey !== 'data_access' && activeSectionKey !== 'general' && activeSectionKey !== 'automation' && activeSectionKey !== 'advanced' && (
          <View style={s.settingCard}>
            <Text style={s.settingLabel}>Section not available</Text>
            <Text style={s.settingDesc}>This settings section could not be loaded. Go back to see all categories.</Text>
            <ScalePressable onPress={() => { triggerMotionHaptic('selection'); openSettingsSection(null); }} style={s.subtleButton} hapticStyle="light" accessibilityRole="button" accessibilityLabel="Back to settings overview">
              <Text style={s.subtleButtonText}>Back to settings</Text>
            </ScalePressable>
          </View>
        )}
      </ScrollView>
      </View>
      </ScreenFocusMotion>
    </SafeAreaView>
  );
}
