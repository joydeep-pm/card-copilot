import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { CheckCircle, Export, PencilSimple, Play, Warning, XCircle } from 'phosphor-react-native';
import { useAuthStore } from '@/auth/store';
import {
  ingestionStatusesForFilter,
  useIngestionEvents,
  useParserAdaptationPlan,
  useIngestionQualityMetrics,
  useUpdateIngestionEvent,
} from '@/hooks/useIngestionEvents';
import type { IngestionEvent } from '@/db/schema';
import { normalizeMerchantKey } from '@/recommendation/merchantKey';
import { trackAnalyticsEvent } from '@/analytics/events';
import { applyParserAdaptationPlanExecution } from '@/db/operations/parserApplyLoopExecution';
import { ScalePressable } from '@/ui/design-system/pressables';
import { SegmentedControl, type SegmentedOption } from '@/ui/components/motion';
import { useColors } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';
import { triggerMotionHaptic } from '@/ui/motion/haptics';
import {
  buildParserReviewDiagnosticsSnapshot,
  buildApplyLoopUiSummary,
  runApplyLoopDryRun,
  formatParserDiagnosticsExportText,
  type ApplyLoopDryRunResult,
} from '@/analytics/parserReviewDiagnostics';

type FilterMode = 'all' | 'ambiguous' | 'parsed' | 'failed';
type EditableEventKind = 'transaction' | 'statement' | 'promo' | 'unknown';

const FILTER_OPTIONS: SegmentedOption[] = [
  { key: 'all', label: 'All' },
  { key: 'ambiguous', label: 'Ambiguous' },
  { key: 'parsed', label: 'Parsed' },
  { key: 'failed', label: 'Failed' },
];

const ADAPTATION_ACTION_LABELS: Record<string, string> = {
  merchant_alias_expansion: 'Alias expansion',
  parser_pattern_review: 'Pattern review',
  channel_normalization_review: 'Channel normalization',
  event_kind_review: 'Event-kind review',
  observe_only: 'Observe',
};

function buildReviewMetadata(
  event: IngestionEvent,
  action: 'accept' | 'edit' | 'reject',
  patch: {
    parseStatus: 'parsed' | 'failed';
    eventKind?: EditableEventKind;
    merchantLabel?: string | null;
    merchantKey?: string | null;
    amount?: number | null;
    channel?: string;
    notes?: string | null;
  }
) {
  const existingMetadata =
    event.metadata && typeof event.metadata === 'object' && !Array.isArray(event.metadata)
      ? { ...(event.metadata as Record<string, unknown>) }
      : {};

  const existingHistory = Array.isArray(existingMetadata.reviewHistory)
    ? (existingMetadata.reviewHistory as unknown[])
    : [];
  const reviewVersion =
    typeof existingMetadata.reviewVersion === 'number' && Number.isFinite(existingMetadata.reviewVersion)
      ? Math.floor(existingMetadata.reviewVersion) + 1
      : 1;

  const reviewEntry: Record<string, unknown> = {
    at: new Date().toISOString(),
    action,
    parseStatus: patch.parseStatus,
    eventKind: patch.eventKind ?? null,
    merchantLabel: patch.merchantLabel ?? null,
    merchantKey: patch.merchantKey ?? null,
    amount: patch.amount ?? null,
    channel: patch.channel ?? null,
    notes: patch.notes ?? null,
    previousParseStatus: event.parseStatus,
    previousMerchantLabel: event.merchantLabel,
    previousAmount: event.amount,
  };

  return {
    ...existingMetadata,
    reviewVersion,
    reviewLastAction: action,
    reviewLastAt: reviewEntry.at,
    reviewHistory: [...existingHistory, reviewEntry].slice(-30),
  };
}

export default function ParserReviewScreen() {
  const user = useAuthStore((state) => state.user);
  const userId = user?.dbId ?? -1;
  const router = useRouter();
  const tabBarHeight = useBottomTabBarHeight();
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [editingEventId, setEditingEventId] = useState<number | null>(null);
  const [editingMerchantLabel, setEditingMerchantLabel] = useState('');
  const [editingAmount, setEditingAmount] = useState('');
  const [editingChannel, setEditingChannel] = useState('online');
  const [editingEventKind, setEditingEventKind] = useState<EditableEventKind>('transaction');
  const [lastActionFeedback, setLastActionFeedback] = useState<{ eventId: number; message: string } | null>(null);
  const [dryRunResult, setDryRunResult] = useState<ApplyLoopDryRunResult | null>(null);
  const [applyStatus, setApplyStatus] = useState<'idle' | 'applied'>('idle');
  const filterStatuses = ingestionStatusesForFilter(filter as 'all' | 'ambiguous' | 'parsed' | 'failed');
  const { events, isLoading, error, refetch } = useIngestionEvents(userId, {
    statuses: filterStatuses,
    limit: 200,
  });
  const qualityWindowStart = useMemo(() => {
    const date = new Date();
    date.setDate(date.getDate() - 30);
    return date;
  }, []);
  const { metrics } = useIngestionQualityMetrics(userId, { from: qualityWindowStart });
  const { plan: adaptationPlan, isLoading: adaptationLoading } = useParserAdaptationPlan(userId, {
    windowDays: 30,
    limit: 200,
    planLimit: 6,
  });
  const updateEvent = useUpdateIngestionEvent(userId, {
    statuses: filterStatuses,
    limit: 200,
  });

  const selectedFilterIndex = Math.max(FILTER_OPTIONS.findIndex((option) => option.key === filter), 0);

  const eventCounts = useMemo(() => {
    const parsed = events.filter((event) => event.parseStatus === 'parsed').length;
    const ambiguous = events.filter((event) => event.parseStatus === 'ambiguous').length;
    const failed = events.filter((event) => event.parseStatus === 'failed').length;
    return { total: events.length, parsed, ambiguous, failed, pending: ambiguous };
  }, [events]);

  const summaryText = useMemo(() => {
    if (eventCounts.total === 0) return 'No events to review';
    const parts = [`${eventCounts.total} events`];
    if (eventCounts.ambiguous > 0) parts.push(`${eventCounts.ambiguous} pending review`);
    if (eventCounts.parsed > 0) parts.push(`${eventCounts.parsed} verified`);
    if (eventCounts.failed > 0) parts.push(`${eventCounts.failed} rejected`);
    return parts.join(' · ');
  }, [eventCounts]);

  const activeAdaptationPlan = useMemo(
    () => adaptationPlan.filter((item) => item.action !== 'observe_only').slice(0, 3),
    [adaptationPlan]
  );

  const diagnosticsSnapshot = useMemo(() => {
    if (events.length === 0 && adaptationPlan.length === 0) return null;
    return buildParserReviewDiagnosticsSnapshot({ userId, events, adaptationPlan });
  }, [userId, events, adaptationPlan]);

  const applyLoopSummary = useMemo(() => {
    if (!diagnosticsSnapshot) return null;
    return buildApplyLoopUiSummary(diagnosticsSnapshot, adaptationPlan);
  }, [diagnosticsSnapshot, adaptationPlan]);

  if (!user) {
    return <Redirect href="/(auth)/sign-in" />;
  }

  const openEdit = (
    eventId: number,
    merchantLabel: string | null,
    amount: number | null,
    channel: string,
    eventKind: EditableEventKind
  ) => {
    setEditingEventId(eventId);
    setEditingMerchantLabel(merchantLabel ?? '');
    setEditingAmount(amount ? String(Math.round(amount)) : '');
    setEditingChannel(channel || 'online');
    setEditingEventKind(eventKind);
  };

  const parseEventMeta = (event: {
    parsedPayload: unknown;
  }) => {
    if (!event.parsedPayload || typeof event.parsedPayload !== 'object') {
      return {
        confidence: null as number | null,
        reasons: [] as string[],
        eventKind: 'unknown' as EditableEventKind,
        merchantCategory: null as string | null,
        merchantCategoryMethod: null as string | null,
        merchantCategoryConfidence: null as number | null,
      };
    }
    const payload = event.parsedPayload as {
      confidence?: unknown;
      reasons?: unknown;
      eventKind?: unknown;
      merchantCategory?: unknown;
      merchantCategoryMethod?: unknown;
      merchantCategoryConfidence?: unknown;
    };
    const confidence =
      typeof payload.confidence === 'number' && Number.isFinite(payload.confidence)
        ? Math.max(0, Math.min(0.99, payload.confidence))
        : null;
    const reasons = Array.isArray(payload.reasons)
      ? payload.reasons.filter((item): item is string => typeof item === 'string')
      : [];
    const eventKindRaw = typeof payload.eventKind === 'string' ? payload.eventKind : 'unknown';
    const eventKind: EditableEventKind =
      eventKindRaw === 'transaction' || eventKindRaw === 'statement' || eventKindRaw === 'promo'
        ? eventKindRaw
        : 'unknown';
    const merchantCategory =
      typeof payload.merchantCategory === 'string' && payload.merchantCategory.trim()
        ? payload.merchantCategory.trim()
        : null;
    const merchantCategoryMethod =
      typeof payload.merchantCategoryMethod === 'string' && payload.merchantCategoryMethod.trim()
        ? payload.merchantCategoryMethod.trim()
        : null;
    const merchantCategoryConfidence =
      typeof payload.merchantCategoryConfidence === 'number' && Number.isFinite(payload.merchantCategoryConfidence)
        ? Math.max(0, Math.min(0.99, payload.merchantCategoryConfidence))
        : null;

    return {
      confidence,
      reasons,
      eventKind,
      merchantCategory,
      merchantCategoryMethod,
      merchantCategoryConfidence,
    };
  };

  const handleAccept = async (event: IngestionEvent, amount: number | null) => {
    const patch = {
      parseStatus: 'parsed' as const,
      eventKind: amount && amount > 0 ? 'transaction' as const : 'unknown' as const,
      parseError: null as string | null,
    };
    await updateEvent.mutateAsync({
      eventId: event.id,
      patch: {
        ...patch,
        metadata: buildReviewMetadata(event, 'accept', patch),
      },
    });
    triggerMotionHaptic('selection');
    setLastActionFeedback({ eventId: event.id, message: 'Verified — will be scored in next recommendation.' });
  };

  const handleReject = async (event: IngestionEvent) => {
    const patch = {
      parseStatus: 'failed' as const,
      parseError: 'Rejected in parser review inbox',
      notes: 'Rejected in parser review inbox',
    };
    await updateEvent.mutateAsync({
      eventId: event.id,
      patch: {
        parseStatus: patch.parseStatus,
        parseError: patch.parseError,
        metadata: buildReviewMetadata(event, 'reject', patch),
      },
    });
    trackAnalyticsEvent('ingestion_parse_failed', { userId, eventId: event.id, source: 'parser_inbox_reject' });
    triggerMotionHaptic('error');
    setLastActionFeedback({ eventId: event.id, message: 'Rejected — excluded from scoring.' });
  };

  const saveEdit = async () => {
    if (!editingEventId) return;
    if (!editingMerchantLabel.trim()) {
      Alert.alert('Merchant required', 'Enter merchant label before saving.');
      return;
    }
    const numericAmount = Number(editingAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      Alert.alert('Amount required', 'Enter a valid positive amount.');
      return;
    }

    const targetEvent = events.find((event) => event.id === editingEventId);
    const merchantLabel = editingMerchantLabel.trim();
    const merchantKey = normalizeMerchantKey(editingMerchantLabel);
    const patch = {
      parseStatus: 'parsed' as const,
      eventKind: editingEventKind,
      merchantLabel,
      merchantKey,
      amount: numericAmount,
      channel: editingChannel || 'online',
      parseError: null as string | null,
      notes: 'Edited in parser review inbox',
    };

    await updateEvent.mutateAsync({
      eventId: editingEventId,
      patch: {
        ...patch,
        metadata: targetEvent ? buildReviewMetadata(targetEvent, 'edit', patch) : undefined,
      },
    });

    triggerMotionHaptic('selection');
    setLastActionFeedback({ eventId: editingEventId, message: 'Edited and verified — will improve scoring accuracy.' });
    setEditingEventId(null);
  };

  const handleDryRun = () => {
    if (!diagnosticsSnapshot) return;
    const result = runApplyLoopDryRun(adaptationPlan, diagnosticsSnapshot);
    setDryRunResult(result);
    triggerMotionHaptic('selection');
  };

  const handleApplyRules = async () => {
    if (!applyLoopSummary?.canApply || !diagnosticsSnapshot) return;
    const result = await applyParserAdaptationPlanExecution({
      userId,
      adaptationPlan,
      applyLoopGateStatus: diagnosticsSnapshot.packet.checks.applyLoopGate,
    });
    trackAnalyticsEvent('parser_apply_loop_applied', {
      userId,
      rulesReady: applyLoopSummary.rulesReady,
      rulesTotal: applyLoopSummary.rulesTotal,
      attempted: result.attempted,
      applied: result.applied,
      skipped: result.skipped,
      aliasUpdates: result.aliasUpdates,
    });
    setApplyStatus(result.applied > 0 ? 'applied' : 'idle');
    setDryRunResult(null);
    triggerMotionHaptic(result.applied > 0 ? 'milestoneTracked' : 'selection');
    Alert.alert(
      'Apply-loop execution',
      `Attempted ${result.attempted}, applied ${result.applied}, skipped ${result.skipped}, alias updates ${result.aliasUpdates}.`
    );
    await refetch();
  };

  const handleShareDiagnostics = async () => {
    if (!diagnosticsSnapshot) return;
    try {
      await Share.share({
        message: formatParserDiagnosticsExportText(diagnosticsSnapshot.exportPayload),
        title: 'Parser Diagnostics Report',
      });
    } catch {
      // user cancelled
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>Parser Review Inbox</Text>
        <Text style={styles.subtitle}>Review ingestion events. Accept, edit, or reject before they affect recommendations.</Text>
      </View>

      <View style={styles.content}>
        <SegmentedControl
          options={FILTER_OPTIONS}
          value={selectedFilterIndex}
          onChange={(index) => setFilter((FILTER_OPTIONS[index]?.key ?? 'all') as FilterMode)}
        />
        <Text style={styles.summaryText}>{summaryText}</Text>
        {metrics ? (
          <View style={styles.metricsRow}>
            <Text style={styles.metricPill}>
              30d failures {metrics.parseFailureRatePct.toFixed(1)}%
            </Text>
            <Text style={styles.metricPill}>
              reviewed {metrics.reviewCoveragePct.toFixed(1)}%
            </Text>
            <Text style={styles.metricPill}>
              edits {metrics.edited}
            </Text>
          </View>
        ) : null}
        <View style={styles.queueSummaryCard}>
          <Text style={styles.queueTitle}>Review Queue</Text>
          <View style={styles.queueCountsRow}>
            <View style={styles.queueCountItem}>
              <Text style={[styles.queueCountValue, { color: colors.accent.success }]}>{eventCounts.parsed}</Text>
              <Text style={styles.queueCountLabel}>Verified</Text>
            </View>
            <View style={styles.queueCountItem}>
              <Text style={[styles.queueCountValue, { color: colors.accent.warning }]}>{eventCounts.pending}</Text>
              <Text style={styles.queueCountLabel}>Pending</Text>
            </View>
            <View style={styles.queueCountItem}>
              <Text style={[styles.queueCountValue, { color: colors.accent.danger }]}>{eventCounts.failed}</Text>
              <Text style={styles.queueCountLabel}>Rejected</Text>
            </View>
          </View>
        </View>
        <View style={styles.adaptationCard}>
          <Text style={styles.adaptationTitle}>Rule adaptation queue</Text>
          <Text style={styles.adaptationSubtitle}>
            Highest-priority parser/rule updates inferred from recent edits and failures.
          </Text>
          {adaptationLoading ? (
            <Text style={styles.adaptationLoading}>Scanning recent parser signals…</Text>
          ) : activeAdaptationPlan.length === 0 ? (
            <Text style={styles.adaptationEmpty}>No high-priority adaptation actions right now.</Text>
          ) : (
            <View style={styles.adaptationList}>
              {activeAdaptationPlan.map((item) => (
                <View key={item.id} style={styles.adaptationRow}>
                  <View style={styles.adaptationRowMain}>
                    <Text style={styles.adaptationMerchant} numberOfLines={1}>
                      {item.merchantLabel}
                    </Text>
                    <Text style={styles.adaptationMeta}>
                      {ADAPTATION_ACTION_LABELS[item.action] ?? item.action} · {(item.confidence * 100).toFixed(0)}% confidence
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.priorityBadge,
                      item.priority === 'high'
                        ? styles.priorityHigh
                        : item.priority === 'medium'
                          ? styles.priorityMedium
                          : styles.priorityLow,
                    ]}
                  >
                    {item.priority}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>

        {applyLoopSummary && (
          <View style={styles.applyCard}>
            <View style={styles.applyCardHeader}>
              <Text style={styles.applyTitle}>Apply Loop</Text>
              <ScalePressable onPress={handleShareDiagnostics} hapticStyle="light">
                <Export size={16} color={colors.text.secondary} />
              </ScalePressable>
            </View>
            <View style={styles.applyGateRow}>
              <View style={[styles.applyGateDot, {
                backgroundColor: applyLoopSummary.gateStatus === 'pass' ? colors.accent.success
                  : applyLoopSummary.gateStatus === 'warn' ? colors.accent.warning
                  : applyLoopSummary.gateStatus === 'fail' ? colors.accent.danger
                  : colors.text.muted,
              }]} />
              <Text style={styles.applyHeadline}>{applyLoopSummary.headline}</Text>
            </View>
            <Text style={styles.applyDetail}>{applyLoopSummary.detail}</Text>
            {applyLoopSummary.nextAction && (
              <Text style={styles.applyNextAction}>Next: {applyLoopSummary.nextAction}</Text>
            )}
            <View style={styles.applyButtonRow}>
              <ScalePressable style={styles.dryRunButton} onPress={handleDryRun} hapticStyle="light">
                <Play size={13} color={colors.text.primary} />
                <Text style={styles.dryRunButtonText}>Dry-run</Text>
              </ScalePressable>
              <ScalePressable
                style={[styles.applyActionButton, !applyLoopSummary.canApply && styles.applyButtonDisabled]}
                onPress={applyLoopSummary.canApply ? handleApplyRules : undefined}
                hapticStyle="medium"
              >
                <Text style={[styles.applyActionButtonText, !applyLoopSummary.canApply && styles.applyButtonDisabledText]}>
                  Apply {applyLoopSummary.rulesReady} rule{applyLoopSummary.rulesReady === 1 ? '' : 's'}
                </Text>
              </ScalePressable>
            </View>
            {applyStatus === 'applied' && (
              <View style={styles.applyResultPanel}>
                <CheckCircle size={14} color={colors.accent.success} />
                <Text style={styles.applyResultText}>
                  {applyLoopSummary.rulesReady} rule{applyLoopSummary.rulesReady === 1 ? '' : 's'} applied. Counts refresh after next sync.
                </Text>
              </View>
            )}
            {dryRunResult && (
              <View style={styles.dryRunResultPanel}>
                <Text style={styles.dryRunResultTitle}>
                  Dry-run: {dryRunResult.wouldApply} apply · {dryRunResult.wouldSkip} skip
                </Text>
                {dryRunResult.ruleDetails.map((rule, idx) => (
                  <View key={idx} style={styles.dryRunRuleRow}>
                    <Text style={styles.dryRunRuleMerchant} numberOfLines={1}>{rule.merchantLabel}</Text>
                    <Text style={[styles.dryRunRuleStatus, { color: rule.willApply ? colors.accent.success : colors.text.muted }]}>
                      {rule.willApply ? 'Ready' : rule.reason}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}

        {isLoading ? (
          <View style={styles.centerWrap}>
            <ActivityIndicator color={colors.accent.primary} />
            <Text style={styles.centerText}>Loading inbox…</Text>
          </View>
        ) : error ? (
          <View style={styles.centerWrap}>
            <Text style={styles.errorTitle}>Could not load events</Text>
            <Text style={styles.emptySubTitle}>Check your connection and try again.</Text>
            <ScalePressable onPress={() => refetch()} style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Retry</Text>
            </ScalePressable>
          </View>
        ) : events.length === 0 ? (
          <View style={styles.centerWrap}>
            <Text style={styles.emptyTitle}>Inbox is empty</Text>
            <Text style={styles.emptySubTitle}>
              {filter === 'all'
                ? 'No ingestion events yet. Enable Gmail sync or SMS parsing in Settings to start.'
                : filter === 'ambiguous'
                  ? 'No pending events to review. All events have been verified or rejected.'
                  : filter === 'parsed'
                    ? 'No verified events yet. Accept events from the inbox to build scoring data.'
                    : 'No rejected events. Failed parses appear here for triage.'}
            </Text>
            {filter === 'all' ? (
              <ScalePressable
                onPress={() =>
                  router.push('/(tabs)/settings?section=data_access&source=parser_review_empty_state')
                }
                style={styles.primaryButton}
              >
                <Text style={styles.primaryButtonText}>Open Settings</Text>
              </ScalePressable>
            ) : (
              <ScalePressable
                onPress={() => setFilter('all')}
                style={styles.primaryButton}
              >
                <Text style={styles.primaryButtonText}>Show all events</Text>
              </ScalePressable>
            )}
          </View>
        ) : (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: tabBarHeight + 24 }}
          >
            {events.map((event) => {
              const eventMeta = parseEventMeta(event);
              const statusColor =
                event.parseStatus === 'parsed'
                  ? colors.accent.success
                  : event.parseStatus === 'ambiguous'
                    ? colors.accent.warning
                    : colors.accent.danger;

              return (
                <View key={event.id} style={styles.eventCard}>
                  <View style={styles.cardTopRow}>
                    <Text style={styles.eventMerchant} numberOfLines={1}>
                      {event.merchantLabel || event.merchantKey || 'Unknown merchant'}
                    </Text>
                    <View style={[styles.statusBadge, { borderColor: statusColor + '60', backgroundColor: statusColor + '20' }]}>
                      <Text style={[styles.statusText, { color: statusColor }]}>
                        {event.parseStatus === 'parsed' ? 'Verified' : event.parseStatus === 'ambiguous' ? 'Pending' : 'Rejected'}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.eventMeta}>
                    {event.source.toUpperCase()} · {event.channel.toUpperCase()} · ₹{Math.round(event.amount ?? 0)}
                  </Text>
                  <Text style={styles.eventMeta}>
                    Kind: {eventMeta.eventKind.toUpperCase()}
                    {eventMeta.confidence !== null ? ` · Confidence ${(eventMeta.confidence * 100).toFixed(0)}%` : ''}
                  </Text>
                  {eventMeta.merchantCategory ? (
                    <Text style={styles.eventMeta}>
                      Category: {eventMeta.merchantCategory}
                      {eventMeta.merchantCategoryMethod ? ` · ${eventMeta.merchantCategoryMethod}` : ''}
                      {eventMeta.merchantCategoryConfidence !== null
                        ? ` · ${(eventMeta.merchantCategoryConfidence * 100).toFixed(0)}%`
                        : ''}
                    </Text>
                  ) : null}
                  <Text style={styles.eventMeta}>
                    {event.eventTimestamp ? new Date(event.eventTimestamp).toLocaleString() : 'No event time'}
                  </Text>
                  {eventMeta.reasons.length > 0 ? (
                    <Text style={styles.eventMeta}>Signals: {eventMeta.reasons.join(', ')}</Text>
                  ) : null}

                  <View style={styles.actionsRow}>
                    <ScalePressable
                      style={styles.actionButton}
                      onPress={() => handleAccept(event, event.amount)}
                      hapticStyle="light"
                    >
                      <CheckCircle size={14} color={colors.accent.success} />
                      <Text style={styles.actionText}>Accept</Text>
                    </ScalePressable>
                    <ScalePressable
                      style={styles.actionButton}
                      onPress={() =>
                        openEdit(event.id, event.merchantLabel, event.amount, event.channel, eventMeta.eventKind)
                      }
                      hapticStyle="light"
                    >
                      <PencilSimple size={14} color={colors.accent.warning} />
                      <Text style={styles.actionText}>Edit</Text>
                    </ScalePressable>
                    <ScalePressable
                      style={styles.actionButton}
                      onPress={() => handleReject(event)}
                      hapticStyle="light"
                    >
                      <XCircle size={14} color={colors.accent.danger} />
                      <Text style={styles.actionText}>Reject</Text>
                    </ScalePressable>
                  </View>

                  {event.parseError ? (
                    <View style={styles.errorBadge}>
                      <Warning size={13} color={colors.accent.danger} />
                      <Text style={styles.errorBadgeText}>{event.parseError}</Text>
                    </View>
                  ) : null}
                  {lastActionFeedback?.eventId === event.id ? (
                    <View style={styles.feedbackBanner}>
                      <CheckCircle size={13} color={colors.accent.success} />
                      <Text style={styles.feedbackBannerText}>{lastActionFeedback.message}</Text>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </ScrollView>
        )}
      </View>

      <Modal visible={editingEventId !== null} transparent animationType="fade" onRequestClose={() => setEditingEventId(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Edit parser result</Text>
            <TextInput
              value={editingMerchantLabel}
              onChangeText={setEditingMerchantLabel}
              placeholder="Merchant label"
              placeholderTextColor={colors.text.muted}
              style={styles.input}
            />
            <TextInput
              value={editingAmount}
              onChangeText={(value) => setEditingAmount(value.replace(/[^\d]/g, ''))}
              keyboardType="number-pad"
              placeholder="Amount (INR)"
              placeholderTextColor={colors.text.muted}
              style={styles.input}
            />
            <TextInput
              value={editingChannel}
              onChangeText={setEditingChannel}
              placeholder="Channel (online/pos/upi)"
              placeholderTextColor={colors.text.muted}
              style={styles.input}
            />
            <View style={{ marginTop: 8 }}>
              <SegmentedControl
                options={[
                  { key: 'transaction', label: 'Txn' },
                  { key: 'statement', label: 'Stmt' },
                  { key: 'promo', label: 'Promo' },
                  { key: 'unknown', label: 'Unknown' },
                ]}
                value={
                  editingEventKind === 'transaction'
                    ? 0
                    : editingEventKind === 'statement'
                      ? 1
                      : editingEventKind === 'promo'
                        ? 2
                        : 3
                }
                onChange={(index) => {
                  const next: EditableEventKind =
                    index === 0 ? 'transaction' : index === 1 ? 'statement' : index === 2 ? 'promo' : 'unknown';
                  setEditingEventKind(next);
                }}
              />
            </View>
            <View style={styles.modalActions}>
              <ScalePressable onPress={() => setEditingEventId(null)} style={styles.modalButtonMuted}>
                <Text style={styles.modalButtonMutedText}>Cancel</Text>
              </ScalePressable>
              <ScalePressable onPress={saveEdit} style={styles.modalButton}>
                <Text style={styles.modalButtonText}>Save</Text>
              </ScalePressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.bg.primary },
    header: { paddingHorizontal: 20, paddingVertical: 16 },
    title: { color: c.text.primary, fontSize: 26, fontWeight: '800' },
    subtitle: { color: c.text.secondary, fontSize: 13, marginTop: 6 },
    content: { flex: 1, padding: 16, gap: 10 },
    summaryText: { color: c.text.muted, fontSize: 12, marginBottom: 2 },
    metricsRow: { flexDirection: 'row', gap: 8, marginBottom: 4, flexWrap: 'wrap' },
    metricPill: {
      color: c.text.secondary,
      fontSize: 11,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.border.subtle,
    },
    adaptationCard: {
      borderWidth: 1,
      borderColor: c.border.subtle,
      backgroundColor: c.surface.card,
      borderRadius: 14,
      padding: 12,
      marginBottom: 2,
      gap: 6,
    },
    adaptationTitle: { color: c.text.primary, fontSize: 14, fontWeight: '700' },
    adaptationSubtitle: { color: c.text.secondary, fontSize: 12, lineHeight: 17 },
    adaptationLoading: { color: c.text.secondary, fontSize: 12, marginTop: 2 },
    adaptationEmpty: { color: c.text.muted, fontSize: 12, marginTop: 2 },
    adaptationList: { gap: 8, marginTop: 2 },
    adaptationRow: {
      borderWidth: 1,
      borderColor: c.border.default,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 8,
      backgroundColor: c.border.subtle,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    adaptationRowMain: { flex: 1, gap: 2 },
    adaptationMerchant: { color: c.text.primary, fontSize: 13, fontWeight: '700' },
    adaptationMeta: { color: c.text.secondary, fontSize: 11 },
    priorityBadge: {
      fontSize: 10,
      textTransform: 'uppercase',
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderWidth: 1,
      overflow: 'hidden',
      fontWeight: '700',
    },
    priorityHigh: { color: c.accent.danger, borderColor: c.accent.danger + '66', backgroundColor: c.accent.danger + '18' },
    priorityMedium: { color: c.accent.warning, borderColor: c.accent.warning + '66', backgroundColor: c.accent.warning + '18' },
    priorityLow: { color: c.text.secondary, borderColor: c.border.default, backgroundColor: c.surface.card },
    centerWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
    centerText: { marginTop: 10, color: c.text.secondary, fontSize: 13 },
    errorTitle: { color: c.text.primary, fontWeight: '700', marginBottom: 10, fontSize: 16 },
    emptyTitle: { color: c.text.primary, fontWeight: '700', marginBottom: 6, fontSize: 17 },
    emptySubTitle: { color: c.text.secondary, textAlign: 'center', fontSize: 13, marginBottom: 12, lineHeight: 19 },
    primaryButton: {
      backgroundColor: c.accent.primary,
      borderRadius: 10,
      paddingVertical: 10,
      paddingHorizontal: 14,
    },
    primaryButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
    eventCard: {
      backgroundColor: c.surface.card,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border.subtle,
      padding: 12,
      marginTop: 10,
      gap: 6,
    },
    cardTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    eventMerchant: { color: c.text.primary, fontSize: 15, fontWeight: '700', flex: 1 },
    statusBadge: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 4 },
    statusText: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
    eventMeta: { color: c.text.secondary, fontSize: 12 },
    actionsRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
    actionButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: c.border.subtle,
      borderWidth: 1,
      borderColor: c.border.default,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: 10,
    },
    actionText: { color: c.text.primary, fontSize: 12, fontWeight: '600' },
    errorBadge: {
      marginTop: 4,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: c.accent.danger + '40',
      backgroundColor: c.accent.danger + '18',
      padding: 8,
      flexDirection: 'row',
      gap: 6,
      alignItems: 'center',
    },
    errorBadgeText: { color: c.accent.danger, fontSize: 12, flex: 1 },
    feedbackBanner: {
      marginTop: 4,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: c.accent.success + '40',
      backgroundColor: c.accent.success + '12',
      padding: 8,
      flexDirection: 'row',
      gap: 6,
      alignItems: 'center',
    },
    feedbackBannerText: { color: c.accent.success, fontSize: 12, flex: 1 },
    modalBackdrop: {
      flex: 1,
      backgroundColor: c.surface.overlay,
      justifyContent: 'center',
      padding: 20,
    },
    modalCard: {
      backgroundColor: c.surface.card,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border.subtle,
      padding: 14,
      gap: 10,
    },
    modalTitle: { color: c.text.primary, fontSize: 16, fontWeight: '700' },
    input: {
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.border.subtle,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: c.text.primary,
      fontSize: 14,
    },
    modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
    modalButtonMuted: {
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    modalButtonMutedText: { color: c.text.secondary, fontSize: 13, fontWeight: '600' },
    modalButton: {
      backgroundColor: c.accent.primary,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    modalButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
    queueSummaryCard: {
      borderWidth: 1,
      borderColor: c.border.subtle,
      backgroundColor: c.surface.card,
      borderRadius: 14,
      padding: 12,
      marginBottom: 2,
    },
    queueTitle: { color: c.text.primary, fontSize: 14, fontWeight: '700', marginBottom: 8 },
    queueCountsRow: { flexDirection: 'row', justifyContent: 'space-around' },
    queueCountItem: { alignItems: 'center', gap: 2 },
    queueCountValue: { fontSize: 22, fontWeight: '800' },
    queueCountLabel: { color: c.text.secondary, fontSize: 11 },
    applyCard: {
      borderWidth: 1,
      borderColor: c.border.subtle,
      backgroundColor: c.surface.card,
      borderRadius: 14,
      padding: 12,
      marginBottom: 2,
      gap: 6,
    },
    applyCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    applyTitle: { color: c.text.primary, fontSize: 14, fontWeight: '700' },
    applyGateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    applyGateDot: { width: 8, height: 8, borderRadius: 4 },
    applyHeadline: { color: c.text.primary, fontSize: 13, fontWeight: '600', flex: 1 },
    applyDetail: { color: c.text.secondary, fontSize: 12, lineHeight: 17 },
    applyNextAction: { color: c.text.muted, fontSize: 11, fontStyle: 'italic' },
    applyButtonRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
    dryRunButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: c.border.subtle,
      borderWidth: 1,
      borderColor: c.border.default,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10,
    },
    dryRunButtonText: { color: c.text.primary, fontSize: 12, fontWeight: '600' },
    applyActionButton: {
      backgroundColor: c.accent.primary,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 8,
      flex: 1,
      alignItems: 'center',
    },
    applyActionButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
    applyButtonDisabled: { backgroundColor: c.border.subtle, borderWidth: 1, borderColor: c.border.default },
    applyButtonDisabledText: { color: c.text.muted },
    applyResultPanel: {
      flexDirection: 'row',
      gap: 6,
      alignItems: 'center',
      borderRadius: 8,
      borderWidth: 1,
      borderColor: c.accent.success + '40',
      backgroundColor: c.accent.success + '12',
      padding: 8,
    },
    applyResultText: { color: c.accent.success, fontSize: 12, flex: 1 },
    dryRunResultPanel: {
      borderRadius: 8,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.border.subtle,
      padding: 8,
      gap: 6,
    },
    dryRunResultTitle: { color: c.text.primary, fontSize: 12, fontWeight: '700' },
    dryRunRuleRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 8,
    },
    dryRunRuleMerchant: { color: c.text.primary, fontSize: 12, flex: 1 },
    dryRunRuleStatus: { fontSize: 11 },
  });
}
