import { trackAnalyticsEvent, trackRuntimeError } from '@/analytics/events';
import { createIngestionEvent } from '@/db/operations/ingestionEvents';
import {
  categorizeMerchantHybrid,
  getAllMerchants,
  type MerchantCategoryMatch,
} from '@/db/operations/merchants';
import { deriveMerchantCategorizationHints } from '@/db/operations/merchantCategorizationHints';
import { clearUserPreference, getUserPreference, setUserPreference } from '@/db/operations/preferences';
import { normalizeMerchantKey } from '@/recommendation/merchantKey';
import { parseSmsTransaction } from '@/remote/parsers/smsTransactionParser';
import { parsePromoOfferDetails } from '@/remote/parsers/promoOfferParser';
import { minimizeIngestionPayloads } from '@/remote/connectors/payloadMinimization';
import { getSecurityControlsReport } from '@/security/controls';
import { buildSecurityPostureScorecard } from '@/security/posture';
import { checkSmsEnforcement } from '@/security/enforcementCheck';
import { PermissionsAndroid, Platform } from 'react-native';
import type { IngestionConnector, IngestionConnectorStatus, IngestionRunResult } from './types';
import { loadSmsEventsForIngestion } from './smsEventSource';

const SMS_PREFS = {
  mode: 'sms_ingestion_mode',
  connected: 'sms_connector_connected',
  lastSyncAt: 'sms_connector_last_sync_at',
  lastError: 'sms_connector_last_error',
} as const;

type SmsIngestionMode = 'manual' | 'verified' | 'auto';
export type SmsPermissionState = 'granted' | 'required' | 'unsupported';

const ANDROID_SMS_PERMISSIONS = [
  PermissionsAndroid.PERMISSIONS.READ_SMS,
  PermissionsAndroid.PERMISSIONS.RECEIVE_SMS,
] as const;

function resolveMode(raw: string): SmsIngestionMode {
  if (raw === 'manual' || raw === 'verified' || raw === 'auto') return raw;
  return 'manual';
}

export async function getSmsPermissionState(): Promise<SmsPermissionState> {
  if (Platform.OS !== 'android') return 'unsupported';
  try {
    const checks = await Promise.all(
      ANDROID_SMS_PERMISSIONS.map((permission) => PermissionsAndroid.check(permission))
    );
    return checks.every(Boolean) ? 'granted' : 'required';
  } catch {
    return 'required';
  }
}

export async function requestSmsPermission(): Promise<SmsPermissionState> {
  if (Platform.OS !== 'android') return 'unsupported';
  const result = await PermissionsAndroid.requestMultiple([...ANDROID_SMS_PERMISSIONS]);
  const granted = ANDROID_SMS_PERMISSIONS.every(
    (permission) => result[permission] === PermissionsAndroid.RESULTS.GRANTED
  );
  return granted ? 'granted' : 'required';
}

async function resolveStatus(userId: number): Promise<IngestionConnectorStatus> {
  const [modeRaw, connectedRaw, lastSyncRaw] = await Promise.all([
    getUserPreference(userId, SMS_PREFS.mode, 'manual'),
    getUserPreference(userId, SMS_PREFS.connected, 'false'),
    getUserPreference(userId, SMS_PREFS.lastSyncAt, ''),
  ]);
  const mode = resolveMode(modeRaw);
  const permissionState = await getSmsPermissionState();
  const permissionRequired = mode !== 'manual' && permissionState === 'required';
  return {
    provider: 'sms',
    mode: 'local',
    consentGranted: mode !== 'manual',
    connected: connectedRaw === 'true' && !permissionRequired,
    lastSyncAt: lastSyncRaw ? Number(lastSyncRaw) || null : null,
    issue:
      mode === 'manual'
        ? 'mode_manual'
        : permissionRequired
          ? 'permission_required'
          : undefined,
    detail:
      mode === 'manual'
        ? 'SMS mode is manual; no automatic parsing is performed.'
        : permissionRequired
          ? 'Grant Android SMS permissions to use verified or auto parsing.'
          : undefined,
  };
}

function applyModeToParseStatus(
  mode: SmsIngestionMode,
  parseStatus: 'parsed' | 'ambiguous' | 'failed'
) {
  if (mode === 'verified' && parseStatus === 'parsed') return 'ambiguous';
  return parseStatus;
}

function buildFailedParseCategoryMatch(): MerchantCategoryMatch {
  return {
    merchantId: null,
    merchantName: null,
    merchantCategory: 'uncategorized',
    confidence: 0.01,
    method: 'fallback',
    categorySource: 'fallback',
    matchedSignals: ['parse_failed'],
  };
}

export const smsIngestionConnector: IngestionConnector = {
  provider: 'sms',

  async getStatus(userId: number) {
    return resolveStatus(userId);
  },

  async connect(userId: number) {
    const mode = resolveMode(await getUserPreference(userId, SMS_PREFS.mode, 'manual'));
    if (mode === 'manual') {
      await setUserPreference(userId, SMS_PREFS.connected, 'false');
      return { connected: false, reason: 'mode_manual' };
    }
    if (mode === 'auto') {
      const scorecard = buildSecurityPostureScorecard(getSecurityControlsReport());
      const enforcement = checkSmsEnforcement(scorecard);
      trackAnalyticsEvent('security_enforcement_decision', enforcement.telemetry);
      if (enforcement.verdict === 'block') {
        await setUserPreference(userId, SMS_PREFS.connected, 'false');
        return {
          connected: false,
          reason: 'security_enforcement_blocked',
          detail: enforcement.reasons.join(' '),
        };
      }
    }
    const permissionState = await getSmsPermissionState();
    if (permissionState === 'required') {
      await setUserPreference(userId, SMS_PREFS.connected, 'false');
      return {
        connected: false,
        reason: 'permission_required',
        detail: 'Grant SMS permission in Android to enable parsing.',
      };
    }

    await setUserPreference(userId, SMS_PREFS.connected, 'true');
    await clearUserPreference(userId, SMS_PREFS.lastError);
    return { connected: true };
  },

  async setConnected(userId: number, connected: boolean) {
    await setUserPreference(userId, SMS_PREFS.connected, connected ? 'true' : 'false');
  },

  async disconnect(userId: number) {
    await setUserPreference(userId, SMS_PREFS.connected, 'false');
    await clearUserPreference(userId, SMS_PREFS.lastError);
  },

  async ingestRecent(userId: number): Promise<IngestionRunResult> {
    const mode = resolveMode(await getUserPreference(userId, SMS_PREFS.mode, 'manual'));
    if (mode === 'manual') {
      return {
        created: 0,
        scanned: 0,
        skippedReason: 'mode_manual',
        detail: 'Switch to verified/auto mode to parse SMS on-device.',
      };
    }
    if (mode === 'auto') {
      const scorecard = buildSecurityPostureScorecard(getSecurityControlsReport());
      const enforcement = checkSmsEnforcement(scorecard);
      trackAnalyticsEvent('security_enforcement_decision', enforcement.telemetry);
      if (enforcement.verdict === 'block') {
        return {
          created: 0,
          scanned: 0,
          skippedReason: 'security_enforcement_blocked',
          detail: enforcement.reasons.join(' '),
        };
      }
    }
    const permissionState = await getSmsPermissionState();
    if (permissionState === 'required') {
      return {
        created: 0,
        scanned: 0,
        skippedReason: 'permission_required',
        detail: 'Grant Android SMS permission to parse transaction messages.',
      };
    }

    try {
      const now = Date.now();
      const merchantsList = await getAllMerchants();
      const smsEvents = await loadSmsEventsForIngestion(userId, now);
      let created = 0;
      let duplicates = 0;
      let ambiguous = 0;
      let failed = 0;

      for (let i = 0; i < smsEvents.length; i += 1) {
        const sms = smsEvents[i];
        const parsed = parseSmsTransaction({
          body: sms.body,
          sender: sms.sender,
        });
        const parseStatus = applyModeToParseStatus(mode, parsed.parseStatus);
        const categoryMatch =
          parseStatus === 'failed'
            ? buildFailedParseCategoryMatch()
            : (() => {
                const hints = deriveMerchantCategorizationHints({
                  merchantLabel: parsed.merchantLabel,
                  contextText: sms.body,
                  sender: sms.sender,
                  eventKind: parsed.eventKind,
                });
                return categorizeMerchantHybrid({
                  merchantLabel: parsed.merchantLabel,
                  contextText: sms.body,
                  merchantsList,
                  externalCategoryHints: hints.externalCategoryHints,
                  llmCategoryHints: hints.llmCategoryHints,
                });
              })();

        const promoOffer =
          parsed.eventKind === 'promo'
            ? parsePromoOfferDetails({
                body: sms.body,
                from: sms.sender,
              })
            : null;
        if (parseStatus === 'ambiguous') {
          ambiguous += 1;
        } else if (parseStatus === 'failed') {
          failed += 1;
        }

        const merchantLabel = categoryMatch.merchantName ?? parsed.merchantLabel;
        const merchantKey = categoryMatch.merchantName
          ? normalizeMerchantKey(categoryMatch.merchantName)
          : parsed.merchantKey;

        try {
          const minimizedPayloads = minimizeIngestionPayloads({
            source: 'sms',
            rawPayload: {
              id: sms.id,
              sender: sms.sender,
              body: sms.body,
            },
            parsedPayload: {
              merchant: merchantLabel,
              merchantKey,
              merchantId: categoryMatch.merchantId,
              merchantCategory: categoryMatch.merchantCategory,
              merchantCategoryMethod: categoryMatch.method,
              merchantCategoryConfidence: categoryMatch.confidence,
              amount: parsed.amount,
              channel: parsed.channel,
              eventKind: parsed.eventKind,
              confidence: parsed.confidence,
              reasons: parsed.reasons,
              promoOffer: promoOffer
                ? {
                    hasPromoSignals: promoOffer.hasPromoSignals,
                    expiresAt: promoOffer.expiresAt,
                    expiresInDays: promoOffer.expiresInDays,
                    bonusRate: promoOffer.bonusRate,
                    confidence: promoOffer.confidence,
                    reasons: promoOffer.reasons,
                  }
                : undefined,
            },
          });

          await createIngestionEvent({
            userId,
            source: 'sms',
            sourceEventId: sms.id,
            parseStatus,
            merchantKey,
            merchantLabel,
            channel: parsed.channel,
            amount: parsed.amount,
            eventKind: parsed.eventKind,
            currency: parsed.currency,
            eventTimestamp: new Date(sms.receivedAtMs),
            rawPayload: minimizedPayloads.rawPayload,
            parsedPayload: minimizedPayloads.parsedPayload,
            parseNotes:
              mode === 'verified' && parsed.parseStatus === 'parsed'
                ? 'Verified mode: parsed SMS queued for review before scoring.'
                : parsed.parseNotes,
            parseError:
              mode === 'verified' && parsed.parseStatus === 'parsed'
                ? 'requires_user_verification'
                : parsed.parseError,
            metadata: {
              provider: 'sms_local',
              mode,
              parser: {
                name: 'sms-transaction-parser',
                version: '1.0',
                confidence: parsed.confidence,
                reasons: parsed.reasons,
              },
              merchantCategorization: {
                method: categoryMatch.method,
                confidence: categoryMatch.confidence,
                category: categoryMatch.merchantCategory,
                merchantId: categoryMatch.merchantId,
              },
              promoOffer,
            },
          });
          created += 1;
        } catch (error) {
          if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
            duplicates += 1;
            continue;
          }
          throw error;
        }
      }

      await setUserPreference(userId, SMS_PREFS.connected, 'true');
      await setUserPreference(userId, SMS_PREFS.lastSyncAt, String(now));
      await clearUserPreference(userId, SMS_PREFS.lastError);

      return {
        created,
        scanned: smsEvents.length,
        duplicates,
        ambiguous,
        failed,
        detail: `sms_mode:${mode}`,
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      await setUserPreference(userId, SMS_PREFS.lastError, detail.slice(0, 180));
      trackRuntimeError('sms_ingest_recent', error, { userId });
      return {
        created: 0,
        scanned: 0,
        skippedReason: 'api_error',
        detail,
      };
    }
  },
};
