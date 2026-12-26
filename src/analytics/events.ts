import { classifyRuntimeError } from '@/analytics/errorTaxonomy';

type AnalyticsEventName =
  | 'onboarding_step_viewed'
  | 'onboarding_step_cta_clicked'
  | 'onboarding_step_skipped'
  | 'onboarding_card_browser_opened'
  | 'onboarding_card_added'
  | 'onboarding_card_arsenal_interacted'
  | 'onboarding_consent_preference_updated'
  | 'onboarding_runtime_prompt_context_viewed'
  | 'onboarding_permission_deferred_acknowledged'
  | 'onboarding_completed'
  | 'consent_viewed'
  | 'consent_granted'
  | 'consent_revoked'
  | 'consent_entry_context_viewed'
  | 'consent_entry_context_dismissed'
  | 'consent_entry_context_cta_clicked'
  | 'consent_data_controls_health_viewed'
  | 'consent_data_controls_verification_run'
  | 'sms_mode_changed'
  | 'sms_permission_requested'
  | 'sms_permission_granted'
  | 'sms_permission_denied'
  | 'gmail_filter_policy_changed'
  | 'oauth_connect_started'
  | 'oauth_connect_succeeded'
  | 'oauth_connect_failed'
  | 'oauth_disconnected'
  | 'advisory_guardrail_blocked'
  | 'ingestion_event_received'
  | 'ingestion_parse_failed'
  | 'ingestion_sync_started'
  | 'ingestion_sync_completed'
  | 'ingestion_sync_failed'
  | 'card_autodetect_detected'
  | 'card_autodetect_created'
  | 'card_autodetect_duplicate_skipped'
  | 'card_autodetect_parse_miss'
  | 'recommendation_funnel_viewed'
  | 'recommendation_merchant_selected'
  | 'recommendation_requested'
  | 'recommendation_loaded'
  | 'recommendation_no_cards'
  | 'post_transaction_feedback_shown'
  | 'post_transaction_feedback_opened'
  | 'voice_entry_opened'
  | 'voice_entry_applied'
  | 'voice_entry_disabled'
  | 'voice_runtime_capture'
  | 'share_intake_applied'
  | 'share_intake_no_match'
  | 'share_intake_blocked'
  | 'share_intake_bridge_consumed'
  | 'location_suggestions_permission_requested'
  | 'location_suggestions_permission_denied'
  | 'location_suggestions_loaded'
  | 'milestone_nudge_config_changed'
  | 'milestone_nudge_shown'
  | 'milestone_nudge_dispatched'
  | 'milestone_nudge_suppressed'
  | 'milestone_nudge_dispatch_failed'
  | 'strategy_generated'
  | 'strategy_opened'
  | 'runtime_error'
  | 'search_landing_viewed'
  | 'search_landing_tile_tapped'
  | 'search_landing_category_chip_tapped'
  | 'search_landing_explore_section_viewed'
  | 'user_data_exported'
  | 'user_data_deleted'
  | 'user_data_delete_previewed'
  | 'parser_apply_loop_applied'
  | 'security_enforcement_decision'
  | 'security_session_idle_lock_enabled'
  | 'security_session_idle_lock_disabled'
  | 'security_session_idle_timeout_updated'
  | 'security_session_idle_lock_triggered'
  | 'security_biometric_lock_enabled'
  | 'security_biometric_lock_disabled'
  | 'security_biometric_auth_succeeded'
  | 'security_biometric_auth_failed'
  | 'security_cert_pinning_initialized'
  | 'security_cert_pinning_degraded'
  | 'experiment_assignment_resolved'
  | 'experiment_primary_success'
  | 'experiment_secondary_success';

export interface AnalyticsEvent {
  name: AnalyticsEventName;
  timestamp: number;
  payload: Record<string, unknown>;
}

export interface AnalyticsCoverageReport {
  totalEvents: number;
  coveredDomains: string[];
  missingDomains: string[];
  domainCounts: Record<string, number>;
}

const EVENT_HISTORY_LIMIT = 300;
const DEFAULT_DEDUPE_MS = 1000;

const recentEvents: AnalyticsEvent[] = [];
const lastEventAt = new Map<string, number>();
const SENSITIVE_PAYLOAD_KEYS = [
  // Auth/session
  'accessToken',
  'refreshToken',
  'token',
  'idToken',
  'authorization',
  'secret',
  'password',
  // User identity/PII
  'email',
  'displayName',
  'photoUrl',
  'phoneNumber',
  'mobileNumber',
  // Financial/card details
  'cardNumber',
  'cardName',
  'last4Digits',
  'accountNumber',
  'cvv',
  'pin',
  'amount',
  'merchantLabel',
  'merchantName',
  // Raw source payload fields
  'rawPayload',
  'html',
  'body',
  'snippet',
  'subject',
  'from',
];

function isSensitiveKey(key: string): boolean {
  const normalized = key.trim().toLowerCase();
  return SENSITIVE_PAYLOAD_KEYS.some((candidate) => normalized.includes(candidate.toLowerCase()));
}

function sanitizeAnalyticsValue(value: unknown, depth: number = 0): unknown {
  if (depth > 3) return '[truncated_depth]';
  if (value == null) return value;
  if (typeof value === 'string') {
    return value.length > 240 ? `${value.slice(0, 240)}…` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeAnalyticsValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      out[key] = isSensitiveKey(key) ? '[redacted]' : sanitizeAnalyticsValue(nested, depth + 1);
    }
    return out;
  }
  return String(value);
}

function sanitizeAnalyticsPayload(payload: Record<string, unknown>): Record<string, unknown> {
  return sanitizeAnalyticsValue(payload, 0) as Record<string, unknown>;
}

function buildDedupeKey(name: AnalyticsEventName, payload: Record<string, unknown>) {
  return `${name}:${JSON.stringify(payload)}`;
}

export function trackAnalyticsEvent(
  name: AnalyticsEventName,
  payload: Record<string, unknown> = {},
  options?: { dedupeMs?: number }
) {
  const safePayload = sanitizeAnalyticsPayload(payload);
  const now = Date.now();
  const dedupeKey = buildDedupeKey(name, safePayload);
  const dedupeMs = options?.dedupeMs ?? DEFAULT_DEDUPE_MS;
  const lastAt = lastEventAt.get(dedupeKey);

  if (typeof lastAt === 'number' && now - lastAt < dedupeMs) {
    return;
  }

  lastEventAt.set(dedupeKey, now);

  const event: AnalyticsEvent = {
    name,
    timestamp: now,
    payload: safePayload,
  };

  recentEvents.unshift(event);
  if (recentEvents.length > EVENT_HISTORY_LIMIT) {
    recentEvents.length = EVENT_HISTORY_LIMIT;
  }

  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    console.log(`[analytics] ${name}`, safePayload);
  }
}

export function getRecentAnalyticsEvents(limit: number = 50): AnalyticsEvent[] {
  const clamped = Math.max(1, Math.min(limit, EVENT_HISTORY_LIMIT));
  return recentEvents.slice(0, clamped);
}

export function summarizeRecentAnalyticsEvents(limit: number = 100) {
  const events = getRecentAnalyticsEvents(limit);
  const byName: Record<string, number> = {};
  events.forEach((event) => {
    byName[event.name] = (byName[event.name] ?? 0) + 1;
  });
  return {
    total: events.length,
    byName,
    latest: events[0]?.timestamp ?? null,
  };
}

const COVERAGE_DOMAINS: { name: string; prefixes: string[] }[] = [
  { name: 'onboarding', prefixes: ['onboarding_'] },
  { name: 'consent', prefixes: ['consent_', 'sms_', 'oauth_', 'gmail_filter_'] },
  { name: 'ingestion', prefixes: ['ingestion_', 'card_autodetect_'] },
  { name: 'recommendation', prefixes: ['recommendation_'] },
  { name: 'milestones', prefixes: ['milestone_', 'strategy_'] },
  { name: 'post_transaction', prefixes: ['post_transaction_'] },
  { name: 'runtime', prefixes: ['runtime_error'] },
];

function eventMatchesPrefix(name: string, prefixes: string[]) {
  return prefixes.some((prefix) => (prefix.endsWith('_') ? name.startsWith(prefix) : name === prefix));
}

export function buildAnalyticsCoverageReport(limit: number = 200): AnalyticsCoverageReport {
  const events = getRecentAnalyticsEvents(limit);
  const domainCounts: Record<string, number> = {};

  COVERAGE_DOMAINS.forEach((domain) => {
    domainCounts[domain.name] = 0;
  });

  events.forEach((event) => {
    COVERAGE_DOMAINS.forEach((domain) => {
      if (eventMatchesPrefix(event.name, domain.prefixes)) {
        domainCounts[domain.name] += 1;
      }
    });
  });

  const coveredDomains = Object.entries(domainCounts)
    .filter(([, count]) => count > 0)
    .map(([name]) => name);
  const missingDomains = Object.entries(domainCounts)
    .filter(([, count]) => count === 0)
    .map(([name]) => name);

  return {
    totalEvents: events.length,
    coveredDomains,
    missingDomains,
    domainCounts,
  };
}

export function trackRuntimeError(
  context: string,
  error: unknown,
  payload: Record<string, unknown> = {}
) {
  const message = error instanceof Error ? error.message : String(error);
  const classification = classifyRuntimeError(context, error);
  trackAnalyticsEvent('runtime_error', {
    context,
    message,
    errorCategory: classification.category,
    errorSeverity: classification.severity,
    errorFingerprint: classification.fingerprint,
    ...payload,
  });
}
