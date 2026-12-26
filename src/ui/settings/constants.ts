/**
 * Settings screen constants: preference keys and option/helper catalogues.
 * Extracted from app/(tabs)/settings.tsx.
 */

import { SESSION_IDLE_LOCK_PREF_KEYS } from '@/security/sessionIdleTimeout';
import { BIOMETRIC_LOCK_PREF_KEY } from '@/security/biometricAuth';

export const PREF_KEYS = {
  milestoneBoost: 'milestone_boost_enabled',
  defaultChannel: 'default_payment_channel',
  milestoneReminder: 'milestone_reminder_enabled',
  milestoneNudgeWindowDays: 'milestone_nudge_window_days',
  milestoneNudgeCooldownHours: 'milestone_nudge_cooldown_hours',
  rewardDisplay: 'reward_display_mode',
  gmailDataAccess: 'gmail_data_access_consent',
  gmailConnectorConnected: 'gmail_connector_connected',
  gmailConnectorLastSyncAt: 'gmail_connector_last_sync_at',
  gmailConnectorLastError: 'gmail_connector_last_error',
  gmailSyncCursorSeconds: 'gmail_connector_sync_cursor_seconds',
  gmailFilterPolicy: 'gmail_filter_policy',
  smsIngestionMode: 'sms_ingestion_mode',
  smsConnectorLastSyncAt: 'sms_connector_last_sync_at',
  smsConnectorLastError: 'sms_connector_last_error',
  voiceQueryEnabled: 'voice_query_enabled',
  shareIntentEnabled: 'share_intent_enabled',
  locationSuggestionsEnabled: 'location_suggestions_enabled',
  securityIdleLockEnabled: SESSION_IDLE_LOCK_PREF_KEYS.enabled,
  securityIdleTimeoutMinutes: SESSION_IDLE_LOCK_PREF_KEYS.timeoutMinutes,
  securityBiometricLockEnabled: BIOMETRIC_LOCK_PREF_KEY,
} as const;

export const GMAIL_FILTER_OPTIONS = [
  { key: 'transactions_only', label: 'Txns' },
  { key: 'transactions_and_statements', label: 'Txns + Statements' },
  { key: 'transactions_statements_and_promos', label: 'All + Promos' },
];

export const GMAIL_FILTER_HELPER: Record<string, string> = {
  transactions_only: 'Fastest sync. Focus on transaction-like emails only.',
  transactions_and_statements: 'Includes billing/statement emails for milestone and due-date context.',
  transactions_statements_and_promos: 'Also ingests promo/offer emails. Higher volume, broader coverage.',
};

export const SMS_MODE_OPTIONS = [
  { key: 'manual', label: 'Manual' },
  { key: 'verified', label: 'Verified' },
  { key: 'auto', label: 'Auto' },
];

export const SMS_MODE_HELPER: Record<string, string> = {
  manual: 'Manual import only. No automatic SMS parsing.',
  verified: 'On-device parse with your confirmation before save.',
  auto: 'Automatic on-device parsing for bank transaction SMS.',
};

export const NUDGE_WINDOW_OPTIONS = [
  { key: '3', label: '3d' },
  { key: '7', label: '7d' },
  { key: '14', label: '14d' },
];

export const NUDGE_WINDOW_HELPER: Record<string, string> = {
  '3': 'Only urgent milestones nearing deadline are shown.',
  '7': 'Balanced reminder window for weekly planning.',
  '14': 'Early nudges for longer-horizon planning.',
};

export const NUDGE_COOLDOWN_OPTIONS = [
  { key: '6', label: '6h' },
  { key: '12', label: '12h' },
  { key: '24', label: '24h' },
];

export const NUDGE_COOLDOWN_HELPER: Record<string, string> = {
  '6': 'More frequent reminders for active tracking.',
  '12': 'Moderate reminder frequency.',
  '24': 'Maximum once per day per milestone.',
};

export const SESSION_IDLE_TIMEOUT_HELPER: Record<string, string> = {
  '5': 'Locks quickly after you leave the app.',
  '10': 'Balanced lock timing for frequent app switches.',
  '15': 'Recommended default for everyday use.',
  '30': 'More relaxed timeout before lock.',
  '60': 'Longest lock timeout.',
};
