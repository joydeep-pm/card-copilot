import { createIngestionEvent, listIngestionEvents } from '@/db/operations/ingestionEvents';
import { upsertDetectedCardPlaceholder } from '@/db/operations/userCards';
import { clearUserPreference, getUserPreference, setUserPreference } from '@/db/operations/preferences';
import {
  categorizeMerchantHybrid,
  getAllMerchants,
  type MerchantCategoryMatch,
} from '@/db/operations/merchants';
import { deriveMerchantCategorizationHints } from '@/db/operations/merchantCategorizationHints';
import {
  connectGoogleGmailScope,
  getGmailAccessToken,
  isGoogleAuthConfigured,
  disconnectGoogleGmailScope,
} from '@/auth/google';
import { trackAnalyticsEvent, trackRuntimeError } from '@/analytics/events';
import { getSecurityControlsReport } from '@/security/controls';
import { buildSecurityPostureScorecard } from '@/security/posture';
import { checkGmailConnectEnforcement, checkGmailSyncEnforcement } from '@/security/enforcementCheck';
import { parseGmailEmail } from '@/remote/parsers/gmailEmailParser';
import { parsePromoOfferDetails } from '@/remote/parsers/promoOfferParser';
import { minimizeIngestionPayloads } from '@/remote/connectors/payloadMinimization';
import {
  buildGmailAttachmentCandidateSummary,
  type GmailPayloadPart,
} from '@/remote/connectors/gmailAttachmentCandidates';
import { normalizeMerchantKey } from '@/recommendation/merchantKey';
import type { Merchant } from '@/db/schema';
import { resolveGmailIncrementalMode } from '@/remote/connectors/gmailIncrementalMode';
import { collectPagedGmailMessageRefs, type GmailMessageListPage } from '@/remote/connectors/gmailSyncPagination';
import {
  collectPagedGmailHistoryMessageRefs,
  type GmailHistoryListPage,
  type GmailHistorySyncDiagnostics,
} from '@/remote/connectors/gmailHistorySyncPagination';
import {
  detectCardCandidatesFromGmailMessage,
  normalizeIssuerHint,
  resolveConfidenceBand,
} from '@/remote/connectors/gmailCardDetection';
import {
  buildGmailQuery,
  resolveFilterPolicy,
} from '@/remote/connectors/gmailFilterStrategy';
import {
  getConfiguredGmailWatchTopic,
  registerGmailPushWatch,
  shouldRefreshGmailWatch,
} from '@/remote/connectors/gmailWatch';
import type {
  IngestionConnectResult,
  IngestionConnector,
  IngestionConnectorStatus,
  IngestionRunResult,
} from './types';

const GMAIL_PREFS = {
  consent: 'gmail_data_access_consent',
  connected: 'gmail_connector_connected',
  lastSyncAt: 'gmail_connector_last_sync_at',
  lastError: 'gmail_connector_last_error',
  syncCursorSeconds: 'gmail_connector_sync_cursor_seconds',
  historyId: 'gmail_connector_history_id',
  watchTopic: 'gmail_watch_topic_name',
  watchExpirationMs: 'gmail_watch_expiration_ms',
  watchLastError: 'gmail_watch_last_error',
  filterPolicy: 'gmail_filter_policy',
  cardAutoprefillV1: 'gmail_card_autoprefill_v1',
} as const;
const GMAIL_REQUEST_TIMEOUT_MS = 15_000;

type GmailMessageResponse = {
  id: string;
  threadId: string;
  snippet?: string;
  internalDate?: string;
  payload?: GmailPayloadPart & {
    headers?: { name: string; value: string }[];
  };
};

function getHeaderValue(message: GmailMessageResponse, headerName: string): string {
  const headers = message.payload?.headers ?? [];
  const match = headers.find((header) => header.name.toLowerCase() === headerName.toLowerCase());
  return match?.value?.trim() ?? '';
}

function isUniqueConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /UNIQUE constraint failed/i.test(error.message);
}

function parsePositiveInt(value: string): number | null {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  const integer = Math.floor(numeric);
  return integer > 0 ? integer : null;
}

function parsePositiveNumericString(value: string): string | null {
  const normalized = value.trim();
  if (!/^\d+$/.test(normalized)) return null;
  return normalized === '0' ? null : normalized;
}

function shouldResetHistoryCursor(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  return (
    message.includes('starthistoryid') ||
    message.includes('historyid') ||
    message.includes('gmail_api_error_404')
  );
}

function resolveCategorizedMerchant(input: {
  parserMerchantLabel: string;
  parserMerchantKey: string | null;
  eventKind: string;
  subject: string;
  snippet: string;
  from: string;
  merchantsList: Merchant[];
}) {
  const hints = deriveMerchantCategorizationHints({
    merchantLabel: input.parserMerchantLabel,
    contextText: `${input.subject} ${input.snippet}`,
    sender: input.from,
    eventKind: input.eventKind,
  });
  const categoryMatch = categorizeMerchantHybrid({
    merchantLabel: input.parserMerchantLabel,
    contextText: `${input.subject} ${input.snippet} ${input.from}`,
    merchantsList: input.merchantsList,
    externalCategoryHints: hints.externalCategoryHints,
    llmCategoryHints: hints.llmCategoryHints,
  });

  const merchantLabel = categoryMatch.merchantName ?? input.parserMerchantLabel;
  const merchantKey = categoryMatch.merchantName
    ? normalizeMerchantKey(categoryMatch.merchantName)
    : input.parserMerchantKey;

  return {
    merchantLabel,
    merchantKey,
    categoryMatch,
  };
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

function normalizeLast4Digits(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, '').slice(-4);
  return digits.length === 4 ? digits : null;
}

function buildDetectedCardRunKey(input: {
  issuerHint: string | null;
  last4Digits: string | null;
}): string | null {
  const issuer = normalizeIssuerHint(input.issuerHint);
  const last4 = normalizeLast4Digits(input.last4Digits);
  if (!issuer || !last4) return null;
  return `${issuer}:${last4}`;
}

function extractGmailRawMessageParts(rawPayload: unknown): {
  subject: string;
  snippet: string;
  from: string;
} | null {
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) return null;
  const row = rawPayload as Record<string, unknown>;
  const subject = typeof row.subject === 'string' ? row.subject : '';
  const snippet = typeof row.snippet === 'string' ? row.snippet : '';
  const from = typeof row.from === 'string' ? row.from : '';
  if (!subject && !snippet && !from) return null;
  return { subject, snippet, from };
}

async function gmailRequest<T>(
  accessToken: string,
  path: string,
  query: Record<string, string | number | boolean> = {}
): Promise<T> {
  const url = new URL(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`);
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, String(value));
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GMAIL_REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    const payload = await response.text();
    if (!response.ok) {
      const detail = payload
        .slice(0, 240)
        .replace(/\s+/g, ' ')
        .trim() || `HTTP ${response.status}`;
      throw new Error(`gmail_api_error_${response.status}:${detail}`);
    }

    return JSON.parse(payload) as T;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('gmail_api_timeout');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function resolveStatus(userId: number): Promise<IngestionConnectorStatus> {
  const [consentValue, connectedValue, lastSyncRaw] = await Promise.all([
    getUserPreference(userId, GMAIL_PREFS.consent, 'false'),
    getUserPreference(userId, GMAIL_PREFS.connected, 'false'),
    getUserPreference(userId, GMAIL_PREFS.lastSyncAt, ''),
  ]);

  if (!isGoogleAuthConfigured) {
    return {
      provider: 'gmail',
      mode: 'unavailable',
      consentGranted: consentValue === 'true',
      connected: false,
      lastSyncAt: null,
      issue: 'google_auth_not_configured',
      detail: 'Google client IDs are not configured for this build.',
    };
  }

  return {
    provider: 'gmail',
    mode: 'oauth',
    consentGranted: consentValue === 'true',
    connected: connectedValue === 'true',
    lastSyncAt: lastSyncRaw ? Number(lastSyncRaw) || null : null,
  };
}

async function connectConnector(userId: number): Promise<IngestionConnectResult> {
  const status = await resolveStatus(userId);
  if (!status.consentGranted) {
    return { connected: false, reason: 'consent_required' };
  }
  if (status.mode === 'unavailable') {
    return {
      connected: false,
      reason: 'google_auth_not_configured',
      detail: status.detail,
    };
  }

  // Security enforcement gate
  const scorecard = buildSecurityPostureScorecard(getSecurityControlsReport());
  const enforcement = checkGmailConnectEnforcement(scorecard);
  trackAnalyticsEvent('security_enforcement_decision', enforcement.telemetry);
  if (enforcement.verdict === 'block') {
    return {
      connected: false,
      reason: 'security_enforcement_blocked',
      detail: enforcement.reasons.join(' '),
    };
  }

  const result = await connectGoogleGmailScope();
  if (!result.connected) {
    await setUserPreference(userId, GMAIL_PREFS.connected, 'false');
    const errorLabel = (result.detail ?? result.reason ?? 'unknown_error').slice(0, 180);
    await setUserPreference(userId, GMAIL_PREFS.lastError, errorLabel);
    return {
      connected: false,
      reason: result.reason,
      detail: result.detail,
    };
  }

  await setUserPreference(userId, GMAIL_PREFS.connected, 'true');
  await clearUserPreference(userId, GMAIL_PREFS.lastError);
  return { connected: true };
}

export const gmailIngestionConnector: IngestionConnector = {
  provider: 'gmail',

  async getStatus(userId: number) {
    return resolveStatus(userId);
  },

  async connect(userId: number) {
    return connectConnector(userId);
  },

  async setConnected(userId: number, connected: boolean) {
    if (connected) {
      await connectConnector(userId);
      return;
    }
    await this.disconnect(userId);
  },

  async disconnect(userId: number) {
    try {
      await disconnectGoogleGmailScope();
    } catch (error) {
      trackRuntimeError('gmail_scope_disconnect', error, { userId });
    }
    await setUserPreference(userId, GMAIL_PREFS.connected, 'false');
    await clearUserPreference(userId, GMAIL_PREFS.lastSyncAt);
    await clearUserPreference(userId, GMAIL_PREFS.lastError);
    await clearUserPreference(userId, GMAIL_PREFS.syncCursorSeconds);
    await clearUserPreference(userId, GMAIL_PREFS.historyId);
    await clearUserPreference(userId, GMAIL_PREFS.watchTopic);
    await clearUserPreference(userId, GMAIL_PREFS.watchExpirationMs);
    await clearUserPreference(userId, GMAIL_PREFS.watchLastError);
  },

  async ingestRecent(userId: number): Promise<IngestionRunResult> {
    const status = await resolveStatus(userId);
    if (!status.consentGranted) {
      return { created: 0, skippedReason: 'consent_required' };
    }
    if (status.mode === 'unavailable') {
      return {
        created: 0,
        skippedReason: 'google_auth_not_configured',
        detail: status.detail,
      };
    }
    if (!status.connected) {
      return { created: 0, skippedReason: 'connector_disconnected' };
    }

    // Security enforcement gate (sync surface)
    const scorecard = buildSecurityPostureScorecard(getSecurityControlsReport());
    const enforcement = checkGmailSyncEnforcement(scorecard);
    trackAnalyticsEvent('security_enforcement_decision', enforcement.telemetry);
    if (enforcement.verdict === 'block') {
      return {
        created: 0,
        skippedReason: 'security_enforcement_blocked',
        detail: enforcement.reasons.join(' '),
      };
    }

    const accessToken = await getGmailAccessToken();
    if (!accessToken) {
      await setUserPreference(userId, GMAIL_PREFS.connected, 'false');
      await setUserPreference(userId, GMAIL_PREFS.lastError, 'token_unavailable');
      return {
        created: 0,
        skippedReason: 'token_unavailable',
      };
    }

    try {
      const now = Date.now();
      const cursorRaw = await getUserPreference(userId, GMAIL_PREFS.syncCursorSeconds, '');
      const historyIdRaw = await getUserPreference(userId, GMAIL_PREFS.historyId, '');
      const watchExpirationRaw = await getUserPreference(userId, GMAIL_PREFS.watchExpirationMs, '');
      const policyRaw = await getUserPreference(userId, GMAIL_PREFS.filterPolicy, 'transactions_only');
      const cardAutoprefillRaw = await getUserPreference(userId, GMAIL_PREFS.cardAutoprefillV1, 'true');
      const syncCursorSeconds = parsePositiveInt(cursorRaw);
      const storedHistoryId = parsePositiveNumericString(historyIdRaw);
      const watchExpirationMs = parsePositiveInt(watchExpirationRaw);
      const filterPolicy = resolveFilterPolicy(policyRaw);
      const cardAutoprefillEnabled = cardAutoprefillRaw === 'true';
      const query = buildGmailQuery(filterPolicy, syncCursorSeconds);
      const incrementalMode = resolveGmailIncrementalMode({
        preferred: 'history_cursor',
        capabilities: {
          hasHistoryId: Boolean(storedHistoryId),
          oauthScopeCoversHistory: true,
        },
      });
      let syncMode = incrementalMode.activeMode;
      let latestHistoryId: string | null = storedHistoryId;
      const merchantsList = await getAllMerchants();
      let messages: { id: string; threadId: string }[] = [];
      let historyDiagnostics: GmailHistorySyncDiagnostics | null = null;
      let fallbackReason: string | null = null;
      if (syncMode === 'history_cursor' && storedHistoryId) {
        try {
          const historySync = await collectPagedGmailHistoryMessageRefs(
            async (pageToken?: string) =>
              gmailRequest<GmailHistoryListPage>(accessToken, 'history', {
                startHistoryId: storedHistoryId,
                historyTypes: 'messageAdded',
                maxResults: 100,
                ...(pageToken ? { pageToken } : {}),
              }),
            { maxPages: 5, maxMessages: 80 },
          );
          messages = historySync.messages;
          latestHistoryId = historySync.historyId ?? latestHistoryId;
          historyDiagnostics = historySync.diagnostics;
        } catch (historyError) {
          trackRuntimeError('gmail_history_cursor_sync', historyError, { userId });
          syncMode = 'query_after';
          fallbackReason = historyError instanceof Error ? historyError.message.slice(0, 120) : 'unknown';
          if (shouldResetHistoryCursor(historyError)) {
            await clearUserPreference(userId, GMAIL_PREFS.historyId);
            latestHistoryId = null;
            fallbackReason = `history_reset:${fallbackReason}`;
          }
        }
      }
      if (syncMode === 'query_after') {
        const querySync = await collectPagedGmailMessageRefs(
          async (pageToken?: string) =>
            gmailRequest<GmailMessageListPage>(accessToken, 'messages', {
              q: query,
              maxResults: 25,
              ...(pageToken ? { pageToken } : {}),
            }),
          { maxPages: 4, maxMessages: 80 },
        );
        messages = querySync.messages;
        latestHistoryId = querySync.historyId ?? latestHistoryId;
      }
      let created = 0;
      let duplicates = 0;
      let ambiguous = 0;
      let failed = 0;
      let detectedCardsCreated = 0;
      let detectedCardsSkippedDuplicate = 0;
      let detectedCardsInvalid = 0;
      let detectedCardsBackfillScanned = 0;
      let latestSeenEventMs = syncCursorSeconds ? syncCursorSeconds * 1000 : 0;
      const processedDetectedCardKeys = new Set<string>();

      for (const item of messages) {
        const message = await gmailRequest<GmailMessageResponse>(accessToken, `messages/${item.id}`, {
          format: 'full',
        });

        const subject = getHeaderValue(message, 'Subject');
        const from = getHeaderValue(message, 'From');
        const attachmentSummary = buildGmailAttachmentCandidateSummary({
          messageId: message.id,
          payload: message.payload,
          subject,
          from,
        });
        const parserResult = parseGmailEmail({
          subject,
          snippet: message.snippet ?? '',
          from,
        });
        const parseStatus = parserResult.parseStatus;
        if (cardAutoprefillEnabled) {
          const cardDetection = detectCardCandidatesFromGmailMessage({
            subject,
            snippet: message.snippet ?? '',
            from,
            sourceEventId: message.id,
          });
          for (const invalidDetection of cardDetection.invalidCandidates) {
            detectedCardsInvalid += 1;
            trackAnalyticsEvent('card_autodetect_parse_miss', {
              userId,
              source: 'gmail',
              issuerHint: invalidDetection.issuerHint,
              hasLast4: Boolean(invalidDetection.last4Digits),
              confidenceBand: resolveConfidenceBand(invalidDetection.confidence),
            });
          }
          for (const candidate of cardDetection.candidates) {
            const runKey = buildDetectedCardRunKey({
              issuerHint: candidate.issuerHint,
              last4Digits: candidate.last4Digits,
            });
            if (runKey && processedDetectedCardKeys.has(runKey)) {
              continue;
            }
            if (runKey) {
              processedDetectedCardKeys.add(runKey);
            }
            trackAnalyticsEvent('card_autodetect_detected', {
              userId,
              source: 'gmail',
              issuerHint: candidate.issuerHint,
              hasLast4: Boolean(candidate.last4Digits),
              confidenceBand: resolveConfidenceBand(candidate.confidence),
            });
            try {
              const upsert = await upsertDetectedCardPlaceholder(userId, candidate);
              if (upsert.status === 'created') {
                detectedCardsCreated += 1;
                trackAnalyticsEvent('card_autodetect_created', {
                  userId,
                  source: 'gmail',
                  issuerHint: candidate.issuerHint,
                  hasLast4: Boolean(candidate.last4Digits),
                  confidenceBand: resolveConfidenceBand(candidate.confidence),
                });
                continue;
              }
              if (upsert.status === 'duplicate_skipped') {
                detectedCardsSkippedDuplicate += 1;
                trackAnalyticsEvent('card_autodetect_duplicate_skipped', {
                  userId,
                  source: 'gmail',
                  issuerHint: candidate.issuerHint,
                  hasLast4: Boolean(candidate.last4Digits),
                  confidenceBand: resolveConfidenceBand(candidate.confidence),
                });
                continue;
              }
              detectedCardsInvalid += 1;
              trackAnalyticsEvent('card_autodetect_parse_miss', {
                userId,
                source: 'gmail',
                issuerHint: candidate.issuerHint,
                hasLast4: Boolean(candidate.last4Digits),
                confidenceBand: resolveConfidenceBand(candidate.confidence),
              });
            } catch (detectionError) {
              detectedCardsInvalid += 1;
              trackRuntimeError('gmail_card_autodetect_upsert', detectionError, {
                userId,
                source: 'gmail',
                sourceEventId: candidate.sourceEventId,
              });
            }
          }
        }
        const promoOffer =
          parserResult.eventKind === 'promo'
            ? parsePromoOfferDetails({
                subject,
                body: message.snippet ?? '',
                from,
              })
            : null;
        const categorized =
          parseStatus === 'failed'
            ? {
                merchantLabel: parserResult.merchantLabel,
                merchantKey: parserResult.merchantKey,
                categoryMatch: buildFailedParseCategoryMatch(),
              }
            : resolveCategorizedMerchant({
                parserMerchantLabel: parserResult.merchantLabel,
                parserMerchantKey: parserResult.merchantKey,
                eventKind: parserResult.eventKind,
                subject,
                snippet: message.snippet ?? '',
                from,
                merchantsList,
              });
        if (parseStatus === 'ambiguous') {
          ambiguous += 1;
        } else if (parseStatus === 'failed') {
          failed += 1;
        }
        const eventTimestampMs = Number(message.internalDate || now);
        if (Number.isFinite(eventTimestampMs) && eventTimestampMs > latestSeenEventMs) {
          latestSeenEventMs = eventTimestampMs;
        }

        try {
          const minimizedPayloads = minimizeIngestionPayloads({
            source: 'gmail',
            rawPayload: {
              id: message.id,
              threadId: message.threadId,
              snippet: message.snippet ?? '',
              from,
              subject,
            },
            parsedPayload: {
              merchant: categorized.merchantLabel,
              merchantKey: categorized.merchantKey,
              merchantId: categorized.categoryMatch.merchantId,
              merchantCategory: categorized.categoryMatch.merchantCategory,
              merchantCategoryConfidence: categorized.categoryMatch.confidence,
              merchantCategoryMethod: categorized.categoryMatch.method,
              amount: parserResult.amount,
              channel: parserResult.channel,
              eventKind: parserResult.eventKind,
              confidence: parserResult.confidence,
              reasons: parserResult.reasons,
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
            source: 'gmail',
            sourceEventId: message.id,
            parseStatus,
            merchantKey: categorized.merchantKey,
            merchantLabel: categorized.merchantLabel,
            channel: parserResult.channel,
            amount: parserResult.amount,
            eventKind: parserResult.eventKind,
            currency: parserResult.currency,
            eventTimestamp: Number.isFinite(eventTimestampMs) ? new Date(eventTimestampMs) : new Date(now),
            rawPayload: minimizedPayloads.rawPayload,
            parsedPayload: minimizedPayloads.parsedPayload,
            parseNotes: parserResult.parseNotes,
            parseError: parserResult.parseError,
            metadata: {
              provider: 'gmail_oauth',
              contractVersion: 'ico-3.0-parser-v1',
              parser: {
                name: 'gmail-email-parser',
                version: '1.0',
                confidence: parserResult.confidence,
                reasons: parserResult.reasons,
              },
              merchantCategorization: {
                method: categorized.categoryMatch.method,
                confidence: categorized.categoryMatch.confidence,
                category: categorized.categoryMatch.merchantCategory,
                merchantId: categorized.categoryMatch.merchantId,
              },
              attachments: attachmentSummary,
              promoOffer,
            },
          });
          created += 1;
        } catch (error) {
          if (isUniqueConstraintError(error)) {
            duplicates += 1;
            continue;
          }
          throw error;
        }
      }

      if (cardAutoprefillEnabled && detectedCardsCreated === 0) {
        const recentGmailRows = await listIngestionEvents(userId, {
          source: 'gmail',
          limit: 180,
        });
        for (const row of recentGmailRows) {
          const rawMessage = extractGmailRawMessageParts(row.rawPayload);
          if (!rawMessage) continue;
          detectedCardsBackfillScanned += 1;
          const cardDetection = detectCardCandidatesFromGmailMessage({
            subject: rawMessage.subject,
            snippet: rawMessage.snippet,
            from: rawMessage.from,
            sourceEventId: row.sourceEventId ?? `ingestion:${row.id}`,
          });
          for (const invalidDetection of cardDetection.invalidCandidates) {
            detectedCardsInvalid += 1;
            trackAnalyticsEvent('card_autodetect_parse_miss', {
              userId,
              source: 'gmail',
              issuerHint: invalidDetection.issuerHint,
              hasLast4: Boolean(invalidDetection.last4Digits),
              confidenceBand: resolveConfidenceBand(invalidDetection.confidence),
            });
          }
          for (const candidate of cardDetection.candidates) {
            const runKey = buildDetectedCardRunKey({
              issuerHint: candidate.issuerHint,
              last4Digits: candidate.last4Digits,
            });
            if (runKey && processedDetectedCardKeys.has(runKey)) {
              continue;
            }
            if (runKey) {
              processedDetectedCardKeys.add(runKey);
            }
            trackAnalyticsEvent('card_autodetect_detected', {
              userId,
              source: 'gmail',
              issuerHint: candidate.issuerHint,
              hasLast4: Boolean(candidate.last4Digits),
              confidenceBand: resolveConfidenceBand(candidate.confidence),
            });
            try {
              const upsert = await upsertDetectedCardPlaceholder(userId, candidate);
              if (upsert.status === 'created') {
                detectedCardsCreated += 1;
                trackAnalyticsEvent('card_autodetect_created', {
                  userId,
                  source: 'gmail',
                  issuerHint: candidate.issuerHint,
                  hasLast4: Boolean(candidate.last4Digits),
                  confidenceBand: resolveConfidenceBand(candidate.confidence),
                });
                continue;
              }
              if (upsert.status === 'duplicate_skipped') {
                detectedCardsSkippedDuplicate += 1;
                trackAnalyticsEvent('card_autodetect_duplicate_skipped', {
                  userId,
                  source: 'gmail',
                  issuerHint: candidate.issuerHint,
                  hasLast4: Boolean(candidate.last4Digits),
                  confidenceBand: resolveConfidenceBand(candidate.confidence),
                });
                continue;
              }
              detectedCardsInvalid += 1;
              trackAnalyticsEvent('card_autodetect_parse_miss', {
                userId,
                source: 'gmail',
                issuerHint: candidate.issuerHint,
                hasLast4: Boolean(candidate.last4Digits),
                confidenceBand: resolveConfidenceBand(candidate.confidence),
              });
            } catch (detectionError) {
              detectedCardsInvalid += 1;
              trackRuntimeError('gmail_card_autodetect_upsert_backfill', detectionError, {
                userId,
                source: 'gmail',
                sourceEventId: candidate.sourceEventId,
              });
            }
          }
          if (detectedCardsCreated > 0 && detectedCardsBackfillScanned >= 60) {
            // Bound backfill work once cards are found; no need to keep scanning older events.
            break;
          }
        }
      }

      await setUserPreference(userId, GMAIL_PREFS.lastSyncAt, String(now));
      const shouldStoreInitialCursor = !syncCursorSeconds;
      if (latestSeenEventMs > 0) {
        await setUserPreference(
          userId,
          GMAIL_PREFS.syncCursorSeconds,
          String(Math.floor(latestSeenEventMs / 1000))
        );
      } else if (shouldStoreInitialCursor) {
        await setUserPreference(userId, GMAIL_PREFS.syncCursorSeconds, String(Math.floor(now / 1000)));
      }
      if (latestHistoryId) {
        await setUserPreference(userId, GMAIL_PREFS.historyId, latestHistoryId);
      }
      const watchTopic = getConfiguredGmailWatchTopic();
      let watchStatus = 'not_configured';
      if (watchTopic) {
        if (shouldRefreshGmailWatch(watchExpirationMs, { nowMs: now })) {
          watchStatus = 'refresh_attempted';
          try {
            const watch = await registerGmailPushWatch(accessToken, watchTopic);
            await setUserPreference(userId, GMAIL_PREFS.watchTopic, watch.topicName);
            if (watch.expirationMs) {
              await setUserPreference(userId, GMAIL_PREFS.watchExpirationMs, String(Math.floor(watch.expirationMs)));
            }
            if (watch.historyId) {
              await setUserPreference(userId, GMAIL_PREFS.historyId, watch.historyId);
            }
            await clearUserPreference(userId, GMAIL_PREFS.watchLastError);
            watchStatus = 'refreshed';
          } catch (watchError) {
            const watchErrorDetail = watchError instanceof Error ? watchError.message : String(watchError);
            await setUserPreference(userId, GMAIL_PREFS.watchLastError, watchErrorDetail.slice(0, 180));
            trackRuntimeError('gmail_watch_refresh', watchError, { userId });
            watchStatus = 'refresh_failed';
          }
        } else {
          watchStatus = 'still_valid';
        }
      }
      await clearUserPreference(userId, GMAIL_PREFS.lastError);
      if (ambiguous > 0) {
        trackAnalyticsEvent('ingestion_parse_failed', {
          userId,
          source: 'gmail',
          ambiguous,
          failed,
        });
      }
      const detailParts = [
        `${syncMode}:${syncCursorSeconds ? 'incremental_sync' : 'initial_sync'}:${filterPolicy}`,
        ...(historyDiagnostics ? [
          `historyPages:${historyDiagnostics.totalHistoryEntries}`,
          `emptyPages:${historyDiagnostics.emptyPages}`,
          `retries:${historyDiagnostics.retriesUsed}`,
          ...(historyDiagnostics.cursorAdvancedWithoutMessages ? ['cursorRollover'] : []),
        ] : []),
        ...(fallbackReason ? [`fallback:${fallbackReason}`] : []),
        `watch:${watchStatus}`,
        `cardDetectFlag:${cardAutoprefillEnabled ? 'on' : 'off'}`,
        `cardDetectBackfillScanned:${detectedCardsBackfillScanned}`,
        `cardDetect:created:${detectedCardsCreated}:dupe:${detectedCardsSkippedDuplicate}:invalid:${detectedCardsInvalid}`,
      ];
      return {
        created,
        scanned: messages.length,
        duplicates,
        ambiguous,
        failed,
        detectedCardsCreated,
        detectedCardsSkippedDuplicate,
        detectedCardsInvalid,
        detail: detailParts.join('|'),
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      await setUserPreference(userId, GMAIL_PREFS.lastError, detail.slice(0, 180));
      trackRuntimeError('gmail_ingest_recent', error, { userId });
      return {
        created: 0,
        scanned: 0,
        skippedReason: 'api_error',
        detail,
      };
    }
  },
};
