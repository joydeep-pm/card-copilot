import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  FadeInDown,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { ArrowRight, Clock, Scales, Star } from 'phosphor-react-native';
import RecommendationCard from './RecommendationCard';
import { ScalePressable } from '@/ui/design-system/pressables';
import { LIST_ITEM_ENTER, FADE_IN } from '@/ui/design-system/animations';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion, withMotionStagger } from '@/ui/motion/reducedMotion';
import { triggerMotionHaptic } from '@/ui/motion/haptics';
import { useToggleFavorite } from '@/hooks/useFavorites';
import { useDeleteCustomRewardRules, useUpsertCustomRewardRule } from '@/hooks/useCustomRewardRules';
import { isFavorite } from '@/db/operations/favorites';
import { useLogTransaction } from '@/hooks/useTransactions';
import { useUserCards } from '@/hooks/useUserCards';
import { useUserPreference } from '@/hooks/useUserPreference';
import { useColors, useTheme } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';
import { PRIMARY_ACTION_GRADIENT } from '@/ui/design-system/gradients';
import { SkeletonBlock } from '@/ui/components/SkeletonBlock';
import type { CardRecommendation, MissingRuleCard } from '@/recommendation/types';
import { MerchantAvatar } from './MerchantAvatar';
import { getRecentAnalyticsEvents, trackAnalyticsEvent } from '@/analytics/events';
import { buildRecommendationConfidenceFeedbackLoopReportFromAnalytics } from '@/recommendation/confidenceOutcomeFeedback';
import type { RuleVersionRegistryReport } from '@/recommendation/ruleVersionRegistry';
import {
  trackExperimentPrimarySuccess,
  trackExperimentSecondarySuccess,
} from '@/experiments/telemetryTracking';

interface DeadlineNudge {
  cardName: string;
  milestoneDescription: string;
  daysRemaining: number;
}

interface ExperimentAssignment {
  variant: string;
  source: string;
}

interface RecommendationExperimentAssignments {
  recommendation_rank_tie_break_v1?: ExperimentAssignment | null;
  milestone_nudge_order_v1?: ExperimentAssignment | null;
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

const EXPLAINABILITY_SOURCE_LABELS: Record<CardRecommendation['explainability']['ruleSource'], string> = {
  merchant_matrix: 'Merchant-specific rule',
  db_category_channel: 'Category + channel rule',
  db_category: 'Category rule',
  db_base: 'Base fallback rule',
  custom_fallback: 'Rate you saved',
  issuer_terms: 'Published bank terms',
};

const MILESTONE_LOG_NOTES = {
  counts: 'Any milestone you track on it is updated.',
  excluded: 'The bank does not count this kind of spend towards its milestone, so that was not updated.',
  unclear: 'It is unclear if the bank counts this towards its milestone, so that was not updated. You can edit progress in Milestones.',
};

const CONFIDENCE_REASON_LABELS: Record<string, string> = {
  has_merchant_specific_mapping: 'Matched with merchant-specific mapping',
  has_category_rule: 'Matched category reward mapping',
  has_category_channel_rule: 'Matched category + channel reward mapping',
  has_base_rule_only: 'Using base fallback reward rule',
  using_manual_rule_fallback: 'Using your manual fallback rule',
  promo_detected: 'Promo boost applied',
  near_cap: 'Card appears close to cap usage',
  at_cap: 'Card appears at cap usage',
  limited_data: 'Limited data available for this merchant',
  parsed_from_share_intake: 'Derived from shared text intake',
};

function humanizeReason(value: string): string {
  if (CONFIDENCE_REASON_LABELS[value]) return CONFIDENCE_REASON_LABELS[value];
  if (value.startsWith('rule:')) return `Rule: ${value.replace('rule:', '')}`;
  if (value.startsWith('merchant:')) return `Merchant key: ${value.replace('merchant:', '')}`;
  if (value.startsWith('category:')) return `Category: ${value.replace('category:', '').replace(/_/g, ' ')}`;
  return value.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

function buildConfidenceActionGuidance(
  band: CardRecommendation['confidence']['band'],
  reasons: string[]
): string {
  const hasCapSignal = reasons.some((reason) => reason === 'near_cap' || reason === 'at_cap');
  const hasLimitedData = reasons.includes('limited_data');
  if (band === 'high') {
    return hasCapSignal
      ? 'Recommendation is strong, but quickly confirm cap usage before finalizing.'
      : 'Recommendation confidence is strong; safe to log directly in most cases.';
  }
  if (band === 'medium') {
    if (hasLimitedData) return 'Confidence is moderate due to sparse data; compare with one alternate card.';
    return 'Confidence is moderate; compare the top two cards before logging.';
  }
  return 'Confidence is low; review parser inbox or add a custom rule before logging.';
}

function buildRuleVersionDriftSummary(
  report: RuleVersionRegistryReport | null | undefined,
  topCardId: number | null
): { driftLabel: string; driftWindow: string | null } {
  if (!report || report.snapshots === 0) {
    return {
      driftLabel: 'No persisted rule snapshots yet.',
      driftWindow: null,
    };
  }

  if (report.snapshots < 2) {
    return {
      driftLabel: `Baseline captured across ${report.totals.cardsTracked} tracked cards.`,
      driftWindow: null,
    };
  }

  const changedCount = report.changedCards.length;
  const trackedCount = report.totals.cardsTracked;
  const topCardChanged =
    topCardId != null && report.changedCards.some((entry) => entry.cardId === topCardId);

  const driftLabel =
    changedCount === 0
      ? `No rule drift across ${trackedCount} tracked cards.`
      : `${changedCount} of ${trackedCount} tracked cards changed${topCardChanged ? '; top card rule changed.' : '.'}`;

  const windowLabel =
    report.baselineTimestamp && report.latestTimestamp
      ? `${new Date(report.baselineTimestamp).toLocaleDateString('en-IN')} -> ${new Date(report.latestTimestamp).toLocaleDateString('en-IN')}`
      : null;

  return {
    driftLabel,
    driftWindow: windowLabel,
  };
}

interface RecommendationResultsProps {
  recommendations: CardRecommendation[];
  missingRuleCards?: MissingRuleCard[];
  isLoading: boolean;
  hasNoCards: boolean;
  error: Error | null;
  merchantName?: string;
  merchantCategory?: string;
  merchantId?: number;
  userId?: number;
  amount?: number | null;
  channel?: string | null;
  deadlineNudges?: DeadlineNudge[];
  /** Called once the card list has a layout, so the screen can scroll it clear of the tab bar. */
  onPanelOpened?: (panel: View | null) => void;
  ruleVersionRegistry?: RuleVersionRegistryReport | null;
  experimentAssignments?: RecommendationExperimentAssignments | null;
}

export default function RecommendationResults({
  recommendations,
  missingRuleCards = [],
  isLoading,
  hasNoCards,
  error,
  merchantName,
  merchantCategory,
  merchantId,
  userId,
  amount,
  channel,
  deadlineNudges = [],
  onPanelOpened,
  ruleVersionRegistry = null,
  experimentAssignments = null,
}: RecommendationResultsProps) {
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const colors = useColors();
  const { mode } = useTheme();
  const s = useMemo(() => createStyles(colors, mode === 'light'), [colors, mode]);
  const [isFavorited, setIsFavorited] = useState(false);
  const [showComparison, setShowComparison] = useState(false);
  const [showExplainabilitySnapshot, setShowExplainabilitySnapshot] = useState(false);
  const [editingMissingCard, setEditingMissingCard] = useState<Pick<MissingRuleCard, 'userCardId' | 'cardName'> | null>(null);
  const [customRatePct, setCustomRatePct] = useState('');
  const [customPointValue, setCustomPointValue] = useState('1');
  const toggleFavoriteMutation = useToggleFavorite(userId || 0);
  const upsertCustomRewardRule = useUpsertCustomRewardRule(userId || 0);
  const deleteCustomRewardRules = useDeleteCustomRewardRules(userId || 0);
  const logTransactionMutation = useLogTransaction(userId || 0);
  const { data: walletCards = [] } = useUserCards(userId || 0);
  // Set while asking which card was used. Reused on retry so one purchase is logged once.
  const [logEventId, setLogEventId] = useState<string | null>(null);
  const cardUsedPanelRef = useRef<View>(null);
  const { value: rewardDisplayMode } = useUserPreference(userId || 0, 'reward_display_mode', 'cash');
  const starScale = useSharedValue(1);
  const safeRecommendations = useMemo(
    () =>
      recommendations
        .filter((rec) => Boolean(rec && rec.reward))
        .map((rec) => ({
          ...rec,
          reward: {
            ...rec.reward,
            effectiveRate: toFiniteNumber(rec.reward?.effectiveRate, 0),
            cashValue: toFiniteNumber(rec.reward?.cashValue, 0),
            nativeReward: toFiniteNumber(rec.reward?.nativeReward, 0),
            pointValue: Math.max(toFiniteNumber(rec.reward?.pointValue, 1), 0.0001),
            milestoneProximity: toFiniteNumber(rec.reward?.milestoneProximity, 0),
            milestoneProgressPct: toFiniteNumber(rec.reward?.milestoneProgressPct, 0),
            milestoneRemaining: toFiniteNumber(rec.reward?.milestoneRemaining, 0),
            milestoneBonusValue: toFiniteNumber(rec.reward?.milestoneBonusValue, 0),
          },
        })),
    [recommendations]
  );

  const starAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: starScale.value }],
  }));
  const stateLayoutTransition = LinearTransition
    .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.state)
    .easing(MOTION_LANGUAGE.easings.standard);
  const lastFunnelVisibilityKey = useRef<string>('');

  useEffect(() => {
    if (userId && merchantId) {
      isFavorite(userId, merchantId).then(setIsFavorited);
    }
  }, [userId, merchantId]);

  const heroCard = safeRecommendations[0] ?? null;
  const recommendationVisibilityKey = heroCard
    ? [
        userId || 0,
        merchantId || 0,
        merchantName || 'unknown_merchant',
        channel || 'unknown_channel',
        amount ? Math.round(amount) : 0,
        heroCard.cardDbId || 0,
        safeRecommendations.length,
        missingRuleCards.length,
        heroCard.confidence.band,
      ].join(':')
    : null;
  const rankExperimentAssignment =
    experimentAssignments?.recommendation_rank_tie_break_v1 ?? null;
  const nudgeExperimentAssignment =
    experimentAssignments?.milestone_nudge_order_v1 ?? null;
  const mostUrgentNudge = deadlineNudges.length > 0 ? deadlineNudges[0] : null;
  const lastNudgeExperimentKey = useRef<string>('');

  useEffect(() => {
    if (!recommendationVisibilityKey || !heroCard) return;
    if (lastFunnelVisibilityKey.current === recommendationVisibilityKey) return;
    lastFunnelVisibilityKey.current = recommendationVisibilityKey;

    trackAnalyticsEvent('recommendation_funnel_viewed', {
      userId,
      stage: 'results_visible',
      merchantId: merchantId ?? null,
      merchantName: merchantName ?? null,
      channel: channel ?? null,
      amount: amount ?? null,
      recommendationCount: safeRecommendations.length,
      missingRuleCount: missingRuleCards.length,
      topCardId: heroCard.cardDbId,
      topCardName: heroCard.cardName,
      topConfidenceBand: heroCard.confidence.band,
      topConfidenceScore: heroCard.confidence.score,
    });
  }, [
    amount,
    channel,
    heroCard,
    merchantId,
    merchantName,
    missingRuleCards.length,
    recommendationVisibilityKey,
    safeRecommendations.length,
    userId,
  ]);

  useEffect(() => {
    if (!mostUrgentNudge || !nudgeExperimentAssignment?.variant) return;
    const key = [
      userId ?? 0,
      merchantId ?? 0,
      merchantName ?? 'unknown_merchant',
      mostUrgentNudge.cardName,
      mostUrgentNudge.daysRemaining,
      nudgeExperimentAssignment.variant,
      nudgeExperimentAssignment.source,
    ].join(':');
    if (lastNudgeExperimentKey.current === key) return;
    lastNudgeExperimentKey.current = key;

    trackExperimentSecondarySuccess({
      experimentKey: 'milestone_nudge_order_v1',
      variant: nudgeExperimentAssignment.variant,
      source: nudgeExperimentAssignment.source,
      payload: {
        stage: 'deadline_banner_visible',
        daysRemaining: mostUrgentNudge.daysRemaining,
        cardName: mostUrgentNudge.cardName,
      },
      dedupeMs: 1500,
    });
  }, [
    merchantId,
    merchantName,
    mostUrgentNudge,
    nudgeExperimentAssignment?.source,
    nudgeExperimentAssignment?.variant,
    userId,
  ]);

  const handleToggleFavorite = async () => {
    if (!userId || !merchantId) return;

    try {
      await toggleFavoriteMutation.mutateAsync(merchantId);
      setIsFavorited((prev) => !prev);
      triggerMotionHaptic('favoriteToggled');
      if (reducedMotion) {
        starScale.value = 1;
      } else {
        starScale.value = withSpring(1.16, MOTION_LANGUAGE.springs.selectionSpring, () => {
          starScale.value = withSpring(1, MOTION_LANGUAGE.springs.selectionSpring);
        });
      }
    } catch (toggleError) {
      triggerMotionHaptic('error');
      console.error('Failed to toggle favorite:', toggleError);
    }
  };

  if (hasNoCards) {
    return (
      <View style={s.centeredWrap}>
        <Text style={s.emptyTitle}>Add payment methods first</Text>
        <Text style={s.emptySubTitle}>
          You need at least one card in wallet to get recommendations.
        </Text>
        <ScalePressable
          onPress={() => router.push('/(tabs)/cards')}
          style={s.primaryButton}
          hapticStyle="medium"
          accessibilityRole="button"
          accessibilityLabel="Go to card wallet"
        >
          <LinearGradient
            colors={PRIMARY_ACTION_GRADIENT.colors}
            locations={PRIMARY_ACTION_GRADIENT.locations}
            start={PRIMARY_ACTION_GRADIENT.start}
            end={PRIMARY_ACTION_GRADIENT.end}
            style={s.primaryButtonGradient}
          >
            <Text style={s.primaryButtonText}>Go to Card Wallet</Text>
          </LinearGradient>
        </ScalePressable>
      </View>
    );
  }

  if (isLoading) {
    return (
      <View style={s.loadingWrap}>
        <ActivityIndicator size="large" color={colors.accent.primary} />
        <Text style={s.loadingText}>Finding your best card...</Text>
        <View style={s.skeletonStack}>
          <SkeletonBlock style={s.heroSkeleton} />
          <SkeletonBlock style={s.compactSkeleton} />
          <SkeletonBlock style={s.compactSkeleton} />
        </View>
      </View>
    );
  }

  if (error) {
    return (
      <View style={s.centeredWrap}>
        <Text style={s.errorTitle}>Error loading recommendations</Text>
        <Text style={s.emptySubTitle}>{error.message || 'Please try again.'}</Text>
      </View>
    );
  }

  if (safeRecommendations.length === 0 && missingRuleCards.length === 0) {
    return (
      <View style={s.centeredWrap}>
        <Text style={s.emptyTitle}>No recommendations available</Text>
      </View>
    );
  }

  const alternativeCards = safeRecommendations.slice(1);
  const usesSavedRate = heroCard?.explainability.ruleSource === 'custom_fallback';
  const confidenceNotice = heroCard
    ? usesSavedRate
      ? {
          tone: colors.status.info,
          title: 'Using the rate you saved',
          body: 'This pick uses your own rate for this merchant instead of the app\'s.',
          showCompareAction: false,
        }
      : heroCard.explainability.assumptions.includes('cap_usage_unknown')
      ? {
          tone: colors.status.warning,
          title: 'Spending cap not tracked yet',
          body: `This card has a spending cap and your usage is not fully known, so this pick is an estimate.${
            heroCard.explainability.assumptions.includes('point_value_assumed')
              ? ' It also assumes ₹1 per point, because the bank does not publish a value.'
              : ''
          } Compare alternatives before logging.`,
          showCompareAction: true,
        }
      : heroCard.explainability.assumptions.includes('issuer_excludes_spend')
      ? {
          tone: colors.status.warning,
          title: 'No reward on this spend',
          body: 'The bank\'s published terms exclude this kind of spend.',
          showCompareAction: false,
        }
      : heroCard.explainability.ruleSource === 'issuer_terms'
      ? {
          tone: colors.status.info,
          title: 'Based on the bank\'s published terms',
          body: heroCard.explainability.assumptions.includes('point_value_assumed')
            ? 'Assumes ₹1 per point, because the bank does not publish a value, and that the bank classifies this merchant the usual way.'
            : 'Assumes the bank classifies this merchant the usual way.',
          showCompareAction: false,
        }
      : heroCard.confidence.band === 'low'
      ? {
          tone: colors.status.warning,
          title: 'Lower-confidence recommendation',
          body: 'Reward data for this merchant is less certain. Compare alternatives before logging.',
          showCompareAction: true,
        }
      : heroCard.confidence.band === 'medium'
        ? heroCard.explainability.assumptions.includes('issuer_terms_unverified')
          ? {
              tone: colors.status.info,
              title: 'Estimate, not confirmed by the bank',
              body: 'This reward rate has not been checked against the issuer\'s current terms. Confirm it before a large purchase.',
              showCompareAction: false,
            }
          : {
            tone: colors.status.info,
            title: 'Moderate confidence',
            body: 'Based on category-level signals. Tap the card for full reasoning.',
            showCompareAction: false,
          }
        : null
    : null;

  const recommendedOrder = safeRecommendations.map((rec) => rec.userCardId);
  const orderOf = (id: number) => (recommendedOrder.includes(id) ? recommendedOrder.indexOf(id) : recommendedOrder.length);
  const cardsUsedOptions: { card: { id: number; name: string } | null; label: string }[] = [
    ...walletCards
      .slice()
      .sort((a, b) => orderOf(a.id) - orderOf(b.id))
      .map((card) => {
        const name = card.displayName || card.cardName || 'Card';
        return { card: { id: card.id, name }, label: card.last4Digits ? `${name} (${card.last4Digits})` : name };
      }),
    { card: null, label: 'Another card or method' },
  ];
  const comparisonRows = safeRecommendations.map((rec) => ({
    key: rec.userCardId.toString(),
    card: rec.cardName,
    rate: `${(toFiniteNumber(rec.reward?.effectiveRate, 0) * 100).toFixed(1)}%`,
    rewards: `\u20B9${toFiniteNumber(rec.reward?.cashValue, 0).toFixed(0)}`,
    type: rec.reward.rewardType,
    confidence: `${rec.confidence.band.toUpperCase()} ${(rec.confidence.score * 100).toFixed(0)}%`,
  }));

  const confidenceFeedbackLoop = buildRecommendationConfidenceFeedbackLoopReportFromAnalytics({
    events: getRecentAnalyticsEvents(300),
    userId,
    resolutionWindowMs: 2 * 60 * 60 * 1000,
  });

  const explainabilitySnapshot = heroCard
    ? {
        ruleSourceLabel: EXPLAINABILITY_SOURCE_LABELS[heroCard.explainability.ruleSource],
        confidenceReasons: heroCard.confidence.reasons.slice(0, 3).map(humanizeReason),
        assumptions: heroCard.explainability.assumptions.slice(0, 3).map(humanizeReason),
        policyVersion:
          heroCard.explainability.ruleProvenance?.sourceVersion
          || heroCard.explainability.ruleFingerprint
          || 'Unavailable',
        confidenceBand: heroCard.confidence.band,
        confidenceScore: Number((heroCard.confidence.score * 100).toFixed(0)),
        recommendedAction: buildConfidenceActionGuidance(
          heroCard.confidence.band,
          heroCard.confidence.reasons
        ),
        matchedCategory: heroCard.explainability.matchedCategory,
        matchedChannel: heroCard.explainability.matchedChannel,
        feedbackResolvedSamples: confidenceFeedbackLoop.resolvedSamples,
        feedbackSuccessRatePct:
          confidenceFeedbackLoop.calibration.overallSuccessRate == null
            ? null
            : Number((confidenceFeedbackLoop.calibration.overallSuccessRate * 100).toFixed(0)),
        ...buildRuleVersionDriftSummary(ruleVersionRegistry, heroCard.cardDbId),
      }
    : null;

  const handleLogTransaction = () => {
    if (!userId || !merchantName || !merchantCategory || !channel || !amount || amount <= 0) {
      Alert.alert('Missing data', 'Enter amount and select channel before logging.');
      return;
    }

    setLogEventId((current) => (current ? null : `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`));
  };

  const handleCardUsed = async (usedCard: { id: number; name: string } | null) => {
    if (!logEventId || logTransactionMutation.isPending) return;
    if (!merchantName || !merchantCategory || !channel || !amount || amount <= 0) return;
    trackAnalyticsEvent('recommendation_funnel_viewed', {
      userId,
      stage: 'log_transaction_attempted',
      merchantId: merchantId ?? null,
      merchantName: merchantName ?? null,
      channel: channel ?? null,
      amount: amount ?? null,
      recommendationCount: safeRecommendations.length,
    });
    const usedReward = safeRecommendations.find((rec) => rec.userCardId === usedCard?.id)?.reward;

    try {
      const logged = await logTransactionMutation.mutateAsync({
        eventId: logEventId,
        merchantId: merchantId ?? null,
        merchantName,
        merchantCategory,
        channel,
        amount,
        recommendedUserCardId: heroCard?.userCardId ?? null,
        recommendedCardName: heroCard?.cardName ?? '',
        usedUserCardId: usedCard?.id ?? null,
        usedCardName: usedCard?.name ?? null,
        expectedRewardValue: usedReward?.cashValue ?? 0,
        expectedRewardRate: usedReward?.effectiveRate ?? 0,
      });
      setLogEventId(null);
      if (heroCard && logged.usedUserCardId === heroCard.userCardId && rankExperimentAssignment?.variant) {
        trackExperimentPrimarySuccess({
          experimentKey: 'recommendation_rank_tie_break_v1',
          variant: rankExperimentAssignment.variant,
          source: rankExperimentAssignment.source,
          payload: {
            stage: 'transaction_logged',
            topCardId: heroCard.cardDbId,
            topCardName: heroCard.cardName,
            recommendationCount: safeRecommendations.length,
          },
          dedupeMs: 1500,
        });
      }
      triggerMotionHaptic('selection');
      Alert.alert(
        'Saved',
        logged.usedCardName
          ? `Logged on ${logged.usedCardName}. ${MILESTONE_LOG_NOTES[logged.milestoneSkipped ?? 'counts']}`
          : 'Logged. No wallet card or milestone was updated.'
      );
    } catch (logError) {
      triggerMotionHaptic('error');
      Alert.alert('Error', 'Failed to log transaction.');
      console.error('Log transaction error:', logError);
    }
  };

  const handleRecommendationCardOpen = (input: {
    variant: 'hero' | 'compact';
    cardDbId: number;
    cardName: string;
    confidenceBand: CardRecommendation['confidence']['band'];
    confidenceScore: number;
    ruleSource: CardRecommendation['explainability']['ruleSource'];
  }) => {
    trackAnalyticsEvent('recommendation_funnel_viewed', {
      userId,
      stage: 'card_details_opened',
      merchantId: merchantId ?? null,
      merchantName: merchantName ?? null,
      channel: channel ?? null,
      amount: amount ?? null,
      variant: input.variant,
      cardDbId: input.cardDbId,
      cardName: input.cardName,
      confidenceBand: input.confidenceBand,
      confidenceScore: input.confidenceScore,
      ruleSource: input.ruleSource,
    });
    if (rankExperimentAssignment?.variant) {
      trackExperimentPrimarySuccess({
        experimentKey: 'recommendation_rank_tie_break_v1',
        variant: rankExperimentAssignment.variant,
        source: rankExperimentAssignment.source,
        payload: {
          stage: input.variant === 'hero' ? 'top_card_details_opened' : 'alternate_card_details_opened',
          cardDbId: input.cardDbId,
          cardName: input.cardName,
          confidenceBand: input.confidenceBand,
        },
        dedupeMs: 1200,
      });
    }
  };

  const handleRecommendationSectionToggle = (input: {
    variant: 'hero' | 'compact';
    cardDbId: number;
    cardName: string;
    section: 'breakdown' | 'details';
    expanded: boolean;
  }) => {
    trackAnalyticsEvent('recommendation_funnel_viewed', {
      userId,
      stage: input.expanded ? 'card_reasoning_section_opened' : 'card_reasoning_section_closed',
      merchantId: merchantId ?? null,
      merchantName: merchantName ?? null,
      variant: input.variant,
      section: input.section,
      cardDbId: input.cardDbId,
      cardName: input.cardName,
    });
  };

  const openParserReview = (source: 'confidence_notice' | 'missing_rules') => {
    trackAnalyticsEvent('recommendation_funnel_viewed', {
      userId,
      stage: source === 'confidence_notice'
        ? 'parser_review_opened_from_confidence_notice'
        : 'parser_review_opened_from_missing_rules',
      merchantId: merchantId ?? null,
      merchantName: merchantName ?? null,
      recommendationCount: safeRecommendations.length,
      missingRuleCount: missingRuleCards.length,
    });
    triggerMotionHaptic('selection');
    router.push('/(tabs)/parser-review' as never);
  };

  const openCustomRuleModal = (card: Pick<MissingRuleCard, 'userCardId' | 'cardName'>) => {
    setEditingMissingCard(card);
    setCustomRatePct('');
    setCustomPointValue('1');
  };

  const handleRemoveCustomRule = async () => {
    if (!editingMissingCard || !merchantName) return;
    try {
      await deleteCustomRewardRules.mutateAsync({ userCardId: editingMissingCard.userCardId, merchantName });
      setEditingMissingCard(null);
      Alert.alert('Removed', 'Your saved rate for this card and merchant is gone.');
    } catch {
      triggerMotionHaptic('error');
      Alert.alert('Error', 'Failed to remove your rate.');
    }
  };

  const handleSaveCustomRule = async () => {
    if (!editingMissingCard || !merchantName) return;

    const ratePercent = Number(customRatePct);
    const pointValue = Number(customPointValue);

    if (!customRatePct.trim() || !Number.isFinite(ratePercent) || ratePercent < 0 || ratePercent > 100) {
      Alert.alert('Invalid rate', 'Enter a reward rate between 0 and 100.');
      return;
    }

    if (!Number.isFinite(pointValue) || pointValue <= 0) {
      Alert.alert('Invalid point value', 'Point value must be greater than 0.');
      return;
    }

    try {
      await upsertCustomRewardRule.mutateAsync({
        userCardId: editingMissingCard.userCardId,
        merchantName,
        channel: channel || 'any',
        rate: ratePercent / 100,
        pointValue,
      });
      triggerMotionHaptic('selection');
      setEditingMissingCard(null);
      Alert.alert('Saved', 'Your rate is now used for this card at this merchant.');
    } catch {
      triggerMotionHaptic('error');
      Alert.alert('Error', 'Failed to save your rate.');
    }
  };

  return (
    <View style={s.container}>
      {merchantName && merchantCategory && (
        <View style={s.contextCard}>
          <View style={s.contextLeft}>
            <MerchantAvatar merchantName={merchantName} size={40} borderRadius={12} accentColor={colors.accent.primary} />
            <View style={s.contextCopy}>
              <Text style={s.contextTitle} numberOfLines={1}>{merchantName}</Text>
              <View style={s.contextMetaRow}>
                <View style={s.categoryBadge}>
                  <Text style={s.categoryBadgeText}>{merchantCategory}</Text>
                </View>
                {channel ? <Text style={s.contextMetaText}>{String(channel).toUpperCase()}</Text> : null}
              </View>
            </View>
          </View>
          {userId && merchantId && (
            <ScalePressable
              onPress={handleToggleFavorite}
              style={s.favoriteButton}
              hapticStyle="light"
              accessibilityRole="button"
              accessibilityLabel={isFavorited ? 'Remove favorite merchant' : 'Add favorite merchant'}
            >
              <Animated.View style={starAnimatedStyle}>
                <Star
                  size={15}
                  color={isFavorited ? colors.accent.primary : colors.text.muted}
                  weight={isFavorited ? 'fill' : 'regular'}
                />
              </Animated.View>
            </ScalePressable>
          )}
        </View>
      )}
      {(heroCard || missingRuleCards.length > 0) && (
        <Animated.View
          entering={FadeInDown
            .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
            .delay(withMotionStagger(1, 45, reducedMotion))
            .easing(MOTION_LANGUAGE.easings.standard)}
          layout={stateLayoutTransition}
          style={s.actionsRow}
        >
          <ScalePressable
            onPress={handleLogTransaction}
            style={s.secondaryButton}
            hapticStyle="medium"
            accessibilityRole="button"
            accessibilityLabel="Log transaction"
          >
            <Text style={s.secondaryButtonText}>
              {logTransactionMutation.isPending ? 'Logging...' : 'Log Transaction'}
            </Text>
          </ScalePressable>
          {heroCard ? (
          <ScalePressable
            onPress={() => {
              setShowComparison((prev) => {
                const next = !prev;
                trackAnalyticsEvent('recommendation_funnel_viewed', {
                  userId,
                  stage: next ? 'compare_opened' : 'compare_closed',
                  merchantId: merchantId ?? null,
                  merchantName: merchantName ?? null,
                  recommendationCount: safeRecommendations.length,
                });
                if (next && rankExperimentAssignment?.variant) {
                  trackExperimentSecondarySuccess({
                    experimentKey: 'recommendation_rank_tie_break_v1',
                    variant: rankExperimentAssignment.variant,
                    source: rankExperimentAssignment.source,
                    payload: {
                      stage: 'compare_opened',
                      recommendationCount: safeRecommendations.length,
                    },
                    dedupeMs: 1200,
                  });
                }
                return next;
              });
            }}
            style={s.compareButton}
            hapticStyle="light"
            accessibilityRole="button"
            accessibilityLabel={showComparison ? 'Hide card comparison' : 'Show card comparison'}
          >
            <LinearGradient
              colors={PRIMARY_ACTION_GRADIENT.colors}
              locations={PRIMARY_ACTION_GRADIENT.locations}
              start={PRIMARY_ACTION_GRADIENT.start}
              end={PRIMARY_ACTION_GRADIENT.end}
              style={s.compareButtonGradient}
            >
                  <Scales size={14} color={colors.text.inverse} />
                  <Text style={s.compareButtonText}>{showComparison ? 'Hide Compare' : 'Compare'}</Text>
                </LinearGradient>
              </ScalePressable>
          ) : null}
        </Animated.View>
      )}
      {heroCard && merchantName ? (
        <ScalePressable
          onPress={() => openCustomRuleModal(heroCard)}
          style={s.savedRateLink}
          hapticStyle="light"
          accessibilityRole="button"
          accessibilityLabel={usesSavedRate ? 'Change your saved rate' : 'Set your own rate'}
        >
          <Text style={s.savedRateLinkText}>{usesSavedRate ? 'Change your saved rate' : 'Rate wrong? Set your own'}</Text>
        </ScalePressable>
      ) : null}
      {logEventId ? (
        <View ref={cardUsedPanelRef} onLayout={() => onPanelOpened?.(cardUsedPanelRef.current)} style={s.cardUsedPanel}>
          <Text style={s.cardUsedTitle}>Which card did you use?</Text>
          {cardsUsedOptions.map((option) => (
            <ScalePressable
              key={option.card?.id ?? 'other'}
              onPress={() => handleCardUsed(option.card)}
              disabled={logTransactionMutation.isPending}
              style={s.cardUsedOption}
              hapticStyle="light"
              accessibilityRole="button"
              accessibilityLabel={`Used ${option.label}`}
            >
              <Text style={s.secondaryButtonText}>{option.label}</Text>
              {heroCard && option.card?.id === heroCard.userCardId ? <Text style={s.cardUsedHint}>Recommended</Text> : null}
            </ScalePressable>
          ))}
        </View>
      ) : null}

      <Animated.View
        entering={FadeInDown
          .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
          .delay(withMotionStagger(2, 45, reducedMotion))
          .easing(MOTION_LANGUAGE.easings.standard)}
        layout={stateLayoutTransition}
        style={s.advisoryNotice}
      >
        <Text style={s.advisoryText}>
          Rewards shown are estimated. Final values may vary based on issuer caps, exclusions, and statement timing.
        </Text>
      </Animated.View>

      {confidenceNotice ? (
        <Animated.View
          entering={FadeInDown
            .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
            .delay(withMotionStagger(3, 45, reducedMotion))
            .easing(MOTION_LANGUAGE.easings.standard)}
          layout={stateLayoutTransition}
          style={[s.confidenceNotice, { borderColor: confidenceNotice.tone + '33', backgroundColor: confidenceNotice.tone + '10' }]}
        >
          <Text style={[s.confidenceNoticeTitle, { color: confidenceNotice.tone }]}>{confidenceNotice.title}</Text>
          <Text style={s.confidenceNoticeBody}>{confidenceNotice.body}</Text>
          {confidenceNotice.showCompareAction && !showComparison ? (
            <ScalePressable
              onPress={() => {
                setShowComparison(true);
                triggerMotionHaptic('selection');
                trackAnalyticsEvent('recommendation_funnel_viewed', {
                  userId,
                  stage: 'compare_opened_from_confidence_notice',
                  merchantId: merchantId ?? null,
                  merchantName: merchantName ?? null,
                  confidenceBand: heroCard?.confidence.band ?? 'unknown',
                });
                if (rankExperimentAssignment?.variant) {
                  trackExperimentSecondarySuccess({
                    experimentKey: 'recommendation_rank_tie_break_v1',
                    variant: rankExperimentAssignment.variant,
                    source: rankExperimentAssignment.source,
                    payload: {
                      stage: 'compare_opened_from_confidence_notice',
                      confidenceBand: heroCard?.confidence.band ?? 'unknown',
                    },
                    dedupeMs: 1200,
                  });
                }
              }}
              style={[s.confidenceCompareLink, { borderColor: confidenceNotice.tone + '33' }]}
              hapticStyle="light"
              accessibilityRole="button"
              accessibilityLabel="Compare all cards"
            >
              <Scales size={12} color={confidenceNotice.tone} />
              <Text style={[s.confidenceCompareLinkText, { color: confidenceNotice.tone }]}>Compare cards</Text>
            </ScalePressable>
          ) : null}
          {heroCard?.confidence.band === 'low' ? (
            <ScalePressable
              onPress={() => openParserReview('confidence_notice')}
              style={s.confidenceParserLink}
              hapticStyle="light"
              accessibilityRole="button"
              accessibilityLabel="Open parser review inbox"
            >
              <Text style={s.confidenceParserLinkText}>Review parser inbox</Text>
              <ArrowRight size={12} color={colors.text.primary} />
            </ScalePressable>
          ) : null}
        </Animated.View>
      ) : null}

      {heroCard && explainabilitySnapshot ? (
        <Animated.View
          entering={FadeInDown
            .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
            .delay(withMotionStagger(3, 45, reducedMotion))
            .easing(MOTION_LANGUAGE.easings.standard)}
          layout={stateLayoutTransition}
          style={s.explainabilityWrap}
        >
          <ScalePressable
            onPress={() => {
              setShowExplainabilitySnapshot((prev) => {
                const next = !prev;
                trackAnalyticsEvent('recommendation_funnel_viewed', {
                  userId,
                  stage: next ? 'explainability_snapshot_opened' : 'explainability_snapshot_closed',
                  merchantId: merchantId ?? null,
                  merchantName: merchantName ?? null,
                  confidenceBand: explainabilitySnapshot.confidenceBand,
                  confidenceScore: explainabilitySnapshot.confidenceScore,
                  ruleSource: heroCard.explainability.ruleSource,
                  recommendedAction: explainabilitySnapshot.recommendedAction,
                  confidenceSignalCount: explainabilitySnapshot.confidenceReasons.length,
                  ruleVersionSnapshots: ruleVersionRegistry?.snapshots ?? 0,
                  ruleVersionChangedCards: ruleVersionRegistry?.changedCards.length ?? 0,
                });
                return next;
              });
              triggerMotionHaptic('selection');
            }}
            style={s.explainabilityToggle}
            hapticStyle="light"
            accessibilityRole="button"
            accessibilityLabel={showExplainabilitySnapshot ? 'Hide confidence reasoning' : 'Show confidence reasoning'}
          >
            <Text style={s.explainabilityToggleText}>
              {showExplainabilitySnapshot ? 'Hide confidence reasoning' : 'Show confidence reasoning'}
            </Text>
            <ArrowRight size={12} color={colors.text.primary} />
          </ScalePressable>

          {showExplainabilitySnapshot ? (
            <View style={s.explainabilityCard}>
              <View style={s.labelValueRow}>
                <Text style={s.explainabilityLabel}>Rule source</Text>
                <Text style={s.explainabilityValue}>{explainabilitySnapshot.ruleSourceLabel}</Text>
              </View>
              <View style={s.labelValueRow}>
                <Text style={s.explainabilityLabel}>Matched context</Text>
                <Text style={s.explainabilityValue}>
                  {explainabilitySnapshot.matchedCategory} · {explainabilitySnapshot.matchedChannel}
                </Text>
              </View>
              <View style={s.labelValueRow}>
                <Text style={s.explainabilityLabel}>Confidence policy</Text>
                <Text style={s.explainabilityValue} numberOfLines={1}>
                  {explainabilitySnapshot.policyVersion}
                </Text>
              </View>
              <View style={s.labelValueRow}>
                <Text style={s.explainabilityLabel}>Recent outcomes</Text>
                <Text style={s.explainabilityValue}>
                  {explainabilitySnapshot.feedbackResolvedSamples > 0 && explainabilitySnapshot.feedbackSuccessRatePct != null
                    ? `${explainabilitySnapshot.feedbackSuccessRatePct}% success (${explainabilitySnapshot.feedbackResolvedSamples} resolved)`
                    : 'Not enough resolved interactions yet'}
                </Text>
              </View>
              <View style={s.labelValueRow}>
                <Text style={s.explainabilityLabel}>Rule drift</Text>
                <Text style={s.explainabilityValue}>{explainabilitySnapshot.driftLabel}</Text>
              </View>
              {explainabilitySnapshot.driftWindow ? (
                <View style={s.labelValueRow}>
                  <Text style={s.explainabilityLabel}>Drift window</Text>
                  <Text style={s.explainabilityValue}>{explainabilitySnapshot.driftWindow}</Text>
                </View>
              ) : null}
              <View style={s.explainabilitySection}>
                <Text style={s.explainabilitySectionTitle}>Suggested action</Text>
                <Text style={s.explainabilityBullet}>• {explainabilitySnapshot.recommendedAction}</Text>
              </View>
              {explainabilitySnapshot.confidenceReasons.length > 0 ? (
                <View style={s.explainabilitySection}>
                  <Text style={s.explainabilitySectionTitle}>Confidence signals</Text>
                  {explainabilitySnapshot.confidenceReasons.map((reason, index) => (
                    <Text key={`${reason}-${index}`} style={s.explainabilityBullet}>• {reason}</Text>
                  ))}
                </View>
              ) : null}
              {explainabilitySnapshot.assumptions.length > 0 ? (
                <View style={s.explainabilitySection}>
                  <Text style={s.explainabilitySectionTitle}>Assumptions</Text>
                  {explainabilitySnapshot.assumptions.map((assumption, index) => (
                    <Text key={`${assumption}-${index}`} style={s.explainabilityBullet}>• {assumption}</Text>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}
        </Animated.View>
      ) : null}

      {showComparison && (
        <Animated.View
          entering={FadeInDown.duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)}
          layout={stateLayoutTransition}
          style={s.compareCard}
        >
          <Text style={s.compareTitle}>Card comparison</Text>
          <View style={s.compareHeaderRow}>
            <Text style={[s.compareHeaderCell, s.cardCell]}>Card</Text>
            <Text style={s.compareHeaderCell}>Rate</Text>
            <Text style={s.compareHeaderCell}>Value</Text>
          </View>
          {comparisonRows.map((row, index) => (
            <View key={row.key} style={[s.compareDataRow, index === 0 && s.compareTopRow]}>
              <View style={s.cardCell}>
                <Text style={s.compareCell} numberOfLines={1}>{row.card}</Text>
                <Text style={s.compareSubCell}>{row.confidence}</Text>
              </View>
              <Text style={s.compareCell}>{row.rate}</Text>
              <Text style={s.compareCell}>{row.rewards}</Text>
            </View>
          ))}
        </Animated.View>
      )}

      {mostUrgentNudge && (
        <Animated.View entering={FADE_IN} style={s.deadlineBannerShell}>
          <LinearGradient
            colors={[colors.accent.primary + '14', colors.accent.coral + '10']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={s.deadlineBanner}
          >
            <View style={s.deadlineRow}>
              <View style={s.deadlineIconWrap}>
                <Clock size={16} color={colors.accent.warning} />
              </View>
              <View style={s.deadlineTextWrap}>
                <Text style={s.deadlineLabel}>Milestone alert</Text>
                <Text style={s.deadlineTitle}>
                  {mostUrgentNudge.cardName}: {mostUrgentNudge.daysRemaining} {mostUrgentNudge.daysRemaining === 1 ? 'day' : 'days'} left
                </Text>
                <Text style={s.deadlineSubtitle}>{mostUrgentNudge.milestoneDescription}</Text>
              </View>
            </View>
          </LinearGradient>
        </Animated.View>
      )}

      {heroCard && (
        <Animated.View
          entering={FadeInDown
            .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
            .delay(withMotionStagger(3, 45, reducedMotion))
            .easing(MOTION_LANGUAGE.easings.emphasis)}
          layout={stateLayoutTransition}
        >
          <RecommendationCard
            recommendation={heroCard}
            variant="hero"
            displayMode={rewardDisplayMode === 'points' ? 'points' : 'cash'}
            onOpenDetails={handleRecommendationCardOpen}
            onSectionToggle={handleRecommendationSectionToggle}
          />
        </Animated.View>
      )}

      {alternativeCards.length > 0 && (
        <View>
          <Animated.View
            entering={FADE_IN.delay(withMotionStagger(4, 45, reducedMotion))}
            layout={stateLayoutTransition}
          >
            <Text style={s.otherOptionsEyebrow}>ALTERNATE OPTIONS</Text>
            <Text style={s.otherOptionsText}>Other cards you can use</Text>
          </Animated.View>
          {alternativeCards.map((card, index) => (
            <Animated.View
              key={card.userCardId}
              entering={LIST_ITEM_ENTER.delay(withMotionStagger(index + 5, 45, reducedMotion))}
              layout={stateLayoutTransition}
            >
              <RecommendationCard
                recommendation={card}
                variant="compact"
                displayMode={rewardDisplayMode === 'points' ? 'points' : 'cash'}
                onOpenDetails={handleRecommendationCardOpen}
                onSectionToggle={handleRecommendationSectionToggle}
              />
            </Animated.View>
          ))}
        </View>
      )}

      {missingRuleCards.length > 0 && (
        <Animated.View
          style={s.missingWrap}
          entering={FadeInDown
            .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
            .delay(withMotionStagger(6, 45, reducedMotion))
            .easing(MOTION_LANGUAGE.easings.standard)}
          layout={stateLayoutTransition}
        >
          <Text style={s.missingTitle}>Missing reward mappings</Text>
          <Text style={s.missingSubtitle}>
            Add reward rates for this merchant where DB mappings are unavailable.
          </Text>
          <ScalePressable
            onPress={() => openParserReview('missing_rules')}
            style={s.missingParserButton}
            hapticStyle="light"
            accessibilityRole="button"
            accessibilityLabel="Open parser review inbox for missing mappings"
          >
            <Text style={s.missingParserButtonText}>Open parser inbox</Text>
            <ArrowRight size={12} color={colors.text.primary} />
          </ScalePressable>
          {missingRuleCards.map((card) => (
            <Animated.View key={card.userCardId} style={s.missingRow} layout={stateLayoutTransition}>
              <View style={{ flex: 1 }}>
                <Text style={s.missingCardName} numberOfLines={1}>{card.cardName}</Text>
                <Text style={s.missingCardMeta}>{card.issuer || 'Unknown issuer'} \u00B7 {card.network}</Text>
              </View>
              <ScalePressable
                onPress={() => openCustomRuleModal(card)}
                style={s.addRewardButton}
                hapticStyle="light"
                accessibilityRole="button"
                accessibilityLabel={`Add reward for ${card.cardName}`}
              >
                <Text style={s.addRewardButtonText}>Add</Text>
              </ScalePressable>
            </Animated.View>
          ))}
        </Animated.View>
      )}

      <Modal
        visible={Boolean(editingMissingCard)}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingMissingCard(null)}
      >
        <View style={s.modalBackdrop}>
          <View style={s.modalCard}>
            <Text style={s.modalTitle}>Your reward rate</Text>
            <Text style={s.modalSubtitle}>
              {editingMissingCard?.cardName} \u00B7 {merchantName || 'Merchant'}
            </Text>

            <Text style={s.fieldLabel}>Reward rate (%)</Text>
            <TextInput
              value={customRatePct}
              onChangeText={setCustomRatePct}
              keyboardType="decimal-pad"
              placeholder="e.g. 5"
              placeholderTextColor={colors.text.muted}
              style={s.fieldInput}
            />

            <Text style={s.fieldLabel}>Point value (INR)</Text>
            <TextInput
              value={customPointValue}
              onChangeText={setCustomPointValue}
              keyboardType="decimal-pad"
              placeholder="1"
              placeholderTextColor={colors.text.muted}
              style={s.fieldInput}
            />

            {usesSavedRate && editingMissingCard?.userCardId === heroCard?.userCardId ? (
              <ScalePressable
                onPress={handleRemoveCustomRule}
                style={s.savedRateLink}
                hapticStyle="light"
                disabled={deleteCustomRewardRules.isPending}
              >
                <Text style={s.savedRateLinkText}>Remove my saved rate</Text>
              </ScalePressable>
            ) : null}

            <View style={s.modalActions}>
              <ScalePressable
                onPress={() => setEditingMissingCard(null)}
                style={s.modalCancel}
                hapticStyle="light"
              >
                <Text style={s.modalCancelText}>Cancel</Text>
              </ScalePressable>
              <ScalePressable
                onPress={handleSaveCustomRule}
                style={s.modalSave}
                hapticStyle="medium"
                disabled={upsertCustomRewardRule.isPending}
              >
                <Text style={s.modalSaveText}>
                  {upsertCustomRewardRule.isPending ? 'Saving...' : 'Save'}
                </Text>
              </ScalePressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function createStyles(c: ThemeColors, isLight: boolean) {
  return StyleSheet.create({
    container: {
      flex: 1,
    },
    centeredWrap: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 24,
      paddingVertical: 32,
    },
    loadingWrap: {
      paddingVertical: 16,
    },
    loadingText: {
      fontSize: 13,
      color: c.text.muted,
      marginTop: 10,
      textAlign: 'center',
    },
    skeletonStack: {
      marginTop: 14,
      gap: 10,
    },
    heroSkeleton: {
      height: 220,
      borderRadius: 14,
    },
    compactSkeleton: {
      height: 120,
      borderRadius: 14,
    },
    emptyTitle: {
      color: c.text.primary,
      fontSize: 18,
      fontWeight: '700',
      textAlign: 'center',
      marginBottom: 8,
    },
    errorTitle: {
      color: c.accent.danger,
      fontSize: 18,
      fontWeight: '700',
      textAlign: 'center',
      marginBottom: 8,
    },
    emptySubTitle: {
      color: c.text.muted,
      fontSize: 13,
      textAlign: 'center',
      marginBottom: 14,
    },
    primaryButton: {
      borderRadius: 10,
      overflow: 'hidden',
    },
    primaryButtonGradient: {
      minHeight: 40,
      paddingHorizontal: 16,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryButtonText: {
      color: c.text.inverse,
      fontWeight: '700',
      fontSize: 14,
    },
    contextRow: {
      display: 'none',
    },
    contextCard: {
      marginBottom: 10,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.surface.card,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    contextLeft: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    merchantAvatar: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: isLight ? c.accent.primary + '14' : c.border.subtle,
      borderWidth: 1,
      borderColor: isLight ? c.accent.primary + '22' : c.border.default,
      alignItems: 'center',
      justifyContent: 'center',
    },
    merchantAvatarText: {
      color: isLight ? c.accent.primary : c.text.primary,
      fontSize: 16,
      fontWeight: '800',
    },
    contextCopy: {
      flex: 1,
      gap: 4,
    },
    contextTitle: {
      color: c.text.primary,
      fontSize: 16,
      fontWeight: '800',
    },
    contextMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexWrap: 'wrap',
    },
    categoryBadge: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: isLight ? c.accent.primary + '2D' : c.border.default,
      backgroundColor: isLight ? c.accent.primary + '10' : c.bg.elevated,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    categoryBadgeText: {
      color: isLight ? c.accent.primary : c.text.secondary,
      fontSize: 11,
      fontWeight: '700',
      textTransform: 'capitalize',
    },
    contextMetaText: {
      color: c.text.muted,
      fontSize: 11,
      fontWeight: '600',
      letterSpacing: 0.4,
    },
    contextText: {
      color: c.text.muted,
      fontSize: 12,
      textAlign: 'center',
    },
    advisoryNotice: {
      marginBottom: 10,
      borderRadius: 12,
      backgroundColor: isLight ? c.bg.secondary : c.bg.elevated,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    advisoryText: {
      color: c.text.muted,
      fontSize: 11,
      lineHeight: 16,
    },
    confidenceNotice: {
      marginBottom: 12,
      borderRadius: 12,
      borderWidth: 1,
      paddingHorizontal: 12,
      paddingVertical: 10,
      gap: 4,
    },
    confidenceNoticeTitle: {
      fontSize: 12,
      fontFamily: 'Satoshi-Bold',
      lineHeight: 18,
    },
    confidenceNoticeBody: {
      color: c.text.secondary,
      fontSize: 12,
      lineHeight: 18,
      fontFamily: 'Satoshi-Regular',
    },
    confidenceCompareLink: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 5,
      marginTop: 6,
      borderRadius: 8,
      borderWidth: 1,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    confidenceCompareLinkText: {
      fontSize: 12,
      fontFamily: 'Satoshi-Bold',
    },
    confidenceParserLink: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 5,
      marginTop: 4,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.bg.elevated,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    confidenceParserLinkText: {
      fontSize: 12,
      fontFamily: 'Satoshi-Bold',
      color: c.text.primary,
    },
    explainabilityWrap: {
      marginBottom: 12,
      gap: 8,
    },
    explainabilityToggle: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.bg.elevated,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    explainabilityToggleText: {
      fontSize: 12,
      color: c.text.primary,
      fontFamily: 'Satoshi-Bold',
    },
    explainabilityCard: {
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.surface.card,
      paddingHorizontal: 12,
      paddingVertical: 10,
      gap: 8,
    },
    labelValueRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    explainabilityLabel: {
      flex: 1,
      color: c.text.muted,
      fontSize: 12,
      fontFamily: 'Satoshi-Regular',
    },
    explainabilityValue: {
      flex: 1,
      color: c.text.primary,
      fontSize: 12,
      textAlign: 'right',
      fontFamily: 'Satoshi-Medium',
    },
    explainabilitySection: {
      borderTopWidth: 1,
      borderTopColor: c.border.subtle,
      paddingTop: 8,
      gap: 5,
    },
    explainabilitySectionTitle: {
      fontSize: 11,
      color: c.text.secondary,
      letterSpacing: 0.35,
      textTransform: 'uppercase',
      fontFamily: 'Satoshi-Bold',
    },
    explainabilityBullet: {
      color: c.text.secondary,
      fontSize: 12,
      lineHeight: 17,
      fontFamily: 'Satoshi-Regular',
    },
    favoriteButton: {
      width: 36,
      height: 36,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.bg.elevated,
      alignItems: 'center',
      justifyContent: 'center',
    },
    actionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 10,
    },
    secondaryButton: {
      flex: 1,
      backgroundColor: c.bg.elevated,
      borderWidth: 1,
      borderColor: c.border.default,
      borderRadius: 12,
      paddingVertical: 10,
      paddingHorizontal: 10,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    savedRateLink: {
      minHeight: 44,
      justifyContent: 'center',
      alignItems: 'center',
    },
    savedRateLinkText: {
      color: c.text.secondary,
      fontSize: 13,
      fontFamily: 'Satoshi-Bold',
    },
    cardUsedPanel: {
      gap: 8,
      marginBottom: 10,
    },
    cardUsedTitle: {
      color: c.text.primary,
      fontSize: 13,
      fontFamily: 'Satoshi-Bold',
    },
    cardUsedOption: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 44,
      paddingHorizontal: 12,
      backgroundColor: c.bg.elevated,
      borderWidth: 1,
      borderColor: c.border.default,
      borderRadius: 12,
    },
    cardUsedHint: {
      color: c.text.secondary,
      fontSize: 12,
      fontFamily: 'Satoshi-Regular',
    },
    secondaryButtonText: {
      color: c.text.primary,
      fontSize: 13,
      fontWeight: '700',
    },
    compareButton: {
      flex: 1,
      borderRadius: 12,
      overflow: 'hidden',
    },
    compareButtonGradient: {
      minHeight: 42,
      paddingHorizontal: 10,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    compareButtonText: {
      color: c.text.inverse,
      fontSize: 13,
      fontWeight: '800',
    },
    compareCard: {
      backgroundColor: c.surface.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.border.default,
      padding: 14,
      marginBottom: 12,
    },
    compareTitle: {
      color: c.text.primary,
      fontSize: 14,
      fontWeight: '700',
      marginBottom: 10,
    },
    compareHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingBottom: 6,
      borderBottomWidth: 1,
      borderBottomColor: c.border.default,
    },
    compareDataRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingTop: 8,
      paddingBottom: 8,
      borderBottomWidth: 1,
      borderBottomColor: c.border.subtle,
    },
    compareTopRow: {
      backgroundColor: c.accent.primary + '1A',
      borderRadius: 8,
    },
    compareHeaderCell: {
      flex: 1,
      color: c.text.muted,
      fontSize: 12,
      fontWeight: '600',
      textAlign: 'right',
    },
    compareCell: {
      flex: 1,
      color: c.text.primary,
      fontSize: 12,
      textAlign: 'right',
    },
    compareSubCell: {
      color: c.text.muted,
      fontSize: 10,
      marginTop: 2,
    },
    cardCell: {
      flex: 2,
      textAlign: 'left',
      paddingRight: 8,
    },
    deadlineBannerShell: {
      marginBottom: 12,
      borderRadius: 16,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: c.border.default,
    },
    deadlineBanner: {
      padding: 12,
    },
    deadlineRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
    },
    deadlineIconWrap: {
      width: 28,
      height: 28,
      borderRadius: 10,
      backgroundColor: c.bg.elevated,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 1,
    },
    deadlineTextWrap: {
      flex: 1,
      marginLeft: 8,
    },
    deadlineLabel: {
      color: c.text.muted,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.6,
      marginBottom: 4,
      textTransform: 'uppercase',
    },
    deadlineTitle: {
      color: c.text.primary,
      fontSize: 13,
      fontWeight: '700',
      marginBottom: 2,
    },
    deadlineSubtitle: {
      color: c.text.secondary,
      fontSize: 12,
      lineHeight: 16,
    },
    otherOptionsEyebrow: {
      color: c.text.muted,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.8,
      marginBottom: 4,
    },
    otherOptionsText: {
      color: c.text.primary,
      fontSize: 16,
      fontWeight: '800',
      marginBottom: 8,
    },
    missingWrap: {
      marginTop: 12,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.surface.card,
      padding: 14,
      gap: 10,
    },
    missingTitle: {
      color: c.text.primary,
      fontSize: 14,
      fontWeight: '700',
    },
    missingSubtitle: {
      color: c.text.muted,
      fontSize: 12,
    },
    missingParserButton: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.bg.elevated,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    missingParserButtonText: {
      color: c.text.primary,
      fontSize: 12,
      fontFamily: 'Satoshi-Bold',
    },
    missingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 8,
      borderTopWidth: 1,
      borderTopColor: c.border.subtle,
    },
    missingCardName: {
      color: c.text.primary,
      fontSize: 13,
      fontWeight: '600',
    },
    missingCardMeta: {
      color: c.text.muted,
      fontSize: 11,
      marginTop: 2,
    },
    addRewardButton: {
      borderRadius: 10,
      borderWidth: 1,
      borderColor: isLight ? c.accent.primary + '30' : c.border.default,
      backgroundColor: isLight ? c.accent.primary + '10' : c.bg.elevated,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    addRewardButtonText: {
      color: isLight ? c.accent.primary : c.text.primary,
      fontSize: 12,
      fontWeight: '700',
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: c.surface.overlay,
      justifyContent: 'center',
      paddingHorizontal: 18,
    },
    modalCard: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.surface.card,
      padding: 16,
    },
    modalTitle: {
      color: c.text.primary,
      fontSize: 18,
      fontWeight: '700',
    },
    modalSubtitle: {
      color: c.text.muted,
      fontSize: 12,
      marginTop: 2,
      marginBottom: 10,
    },
    fieldLabel: {
      color: c.text.secondary,
      fontSize: 12,
      marginBottom: 6,
    },
    fieldInput: {
      borderWidth: 1,
      borderColor: c.border.default,
      borderRadius: 10,
      backgroundColor: c.border.subtle,
      color: c.text.primary,
      paddingHorizontal: 12,
      paddingVertical: 11,
      marginBottom: 10,
      fontSize: 14,
    },
    modalActions: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 4,
    },
    modalCancel: {
      flex: 1,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.border.subtle,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 11,
    },
    modalCancelText: {
      color: c.text.secondary,
      fontSize: 14,
      fontWeight: '600',
    },
    modalSave: {
      flex: 1,
      borderRadius: 10,
      backgroundColor: c.accent.primary,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 11,
    },
    modalSaveText: {
      color: c.text.inverse,
      fontSize: 14,
      fontWeight: '700',
    },
  });
}
