import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, ScrollView } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { ArrowRight, CreditCard, MagnifyingGlass, Trophy, Wallet } from 'phosphor-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuthStore } from '@/auth/store';
import { useUserCards } from '@/hooks/useUserCards';
import { useRecents } from '@/hooks/useFavorites';
import { useMilestones } from '@/hooks/useMilestones';
import { useTransactionHistory, useTransactionSummary } from '@/hooks/useTransactions';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useSetUserPreference, useUserPreference } from '@/hooks/useUserPreference';
import { usePostTransactionFeedback } from '@/hooks/usePostTransactionFeedback';
import { buildOnboardingCardArsenalPreview } from '@/onboarding/cardArsenalPreview';
import { buildPostTransactionFeedbackSubtitle } from '@/experiments/postTransactionFeedbackCopy';
import {
  trackExperimentPrimarySuccess,
  trackExperimentSecondarySuccess,
} from '@/experiments/telemetryTracking';
import { ScalePressable } from '@/ui/design-system/pressables';
import { PRIMARY_ACTION_GRADIENT } from '@/ui/design-system/gradients';
import { buildMilestoneNudges } from '@/milestone/nudges';
import { scheduleMilestoneNudges } from '@/milestone/nudgeScheduler';
import { buildMilestoneForecasts } from '@/milestone/forecast';
import { buildMilestoneStrategyActions, buildStrategyMerchantSearchRoute } from '@/milestone/strategyGenerator';
import {
  dispatchScheduledMilestoneNudges,
  mergeMilestoneNudgeDispatchHistory,
  parseMilestoneNudgeDispatchHistory,
} from '@/milestone/nudgeRuntimeDispatch';
import { SkeletonBlock } from '@/ui/components/SkeletonBlock';
import { MotionStage, ScreenFocusMotion } from '@/ui/components/motion';
import { trackAnalyticsEvent } from '@/analytics/events';
import { useColors, useTheme } from '@/ui/design-system/ThemeProvider';
import { ICON_BG_PALETTE } from '@/ui/design-system/theme';
import type { ThemeColors } from '@/ui/design-system/theme';

const QUICK_ACTIONS = [
  { icon: MagnifyingGlass, label: 'Search', desc: 'Find best card', palette: 'burnt' as const, route: '/(tabs)/merchant-search' as const },
  { icon: CreditCard, label: 'Cards', desc: 'Manage wallet', palette: 'grey' as const, route: '/(tabs)/cards' as const },
  { icon: Trophy, label: 'Milestones', desc: 'Track progress', palette: 'orange' as const, route: '/(tabs)/milestones' as const },
];

const MILESTONE_NUDGE_DISPATCH_HISTORY_KEY = 'milestone_nudge_dispatch_history_v1';

function createStyles(c: ThemeColors, isLight: boolean) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.bg.primary },
    scrollContent: { paddingBottom: 28 },
    contentCanvas: {
      position: 'relative',
      overflow: 'hidden',
      backgroundColor: c.bg.secondary,
      borderTopWidth: 1,
      borderTopColor: c.border.subtle,
    },
    heroSurface: {
      paddingTop: 26,
      paddingBottom: 30,
      paddingHorizontal: 20,
      backgroundColor: c.surface.card,
      borderBottomWidth: 1,
      borderBottomColor: c.text.primary + '20',
      overflow: 'hidden',
    },
    heroBottomRule: {
      position: 'absolute',
      left: 20,
      right: 20,
      bottom: 0,
      height: 2,
      borderRadius: 999,
      opacity: isLight ? 0.55 : 0.35,
    },
    greeting: { fontSize: 15, color: c.text.secondary, marginBottom: 6, fontFamily: 'Satoshi-Medium' },
    heroTitle: { fontSize: 31, fontFamily: 'Satoshi-Black', color: c.text.primary, letterSpacing: -0.7, lineHeight: 36, marginBottom: 10 },
    heroTitleAccentPrimary: { color: c.accent.primary },
    heroTitleAccentCoral: { color: c.accent.coral },
    heroSubtitle: { fontSize: 15, color: c.text.secondary, lineHeight: 21, marginBottom: 20, maxWidth: 320, fontFamily: 'Satoshi-Regular' },
    profilePill: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderWidth: 1,
      borderColor: c.border.default,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 7,
      marginBottom: 20,
      backgroundColor: c.bg.elevated,
      shadowColor: '#0B1220',
      shadowOpacity: isLight ? 0.03 : 0,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 4 },
      elevation: isLight ? 1 : 0,
    },
    profilePillText: { fontSize: 11, color: c.text.secondary, fontFamily: 'Satoshi-Bold' },
    ctaGradient: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      paddingVertical: 17,
      borderRadius: 16,
      shadowColor: '#0B1220',
      shadowOpacity: 0,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
      elevation: 0,
    },
    ctaText: { fontSize: 15, fontFamily: 'Satoshi-Bold', color: c.text.inverse },
    section: { paddingHorizontal: 20, paddingTop: 22 },
    sectionPanel: {
      backgroundColor: 'transparent',
      borderRadius: 22,
      borderWidth: 0,
      borderColor: 'transparent',
      padding: 0,
      shadowOpacity: 0,
      elevation: 0,
    },
    sectionTitle: { fontSize: 11, fontFamily: 'Satoshi-Bold', color: c.text.secondary, letterSpacing: 0.55, marginBottom: 12, textTransform: 'uppercase' },
    statsRow: { flexDirection: 'row', gap: 10 },
    statCard: {
      flex: 1,
      backgroundColor: c.surface.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: c.text.primary + '15',
      paddingVertical: 18,
      paddingHorizontal: 14,
      alignItems: 'center',
      minHeight: 82,
      justifyContent: 'center',
      shadowColor: '#0B1220',
      shadowOpacity: isLight ? 0.04 : 0,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 6 },
      elevation: isLight ? 2 : 0,
    },
    statValue: { color: c.text.primary, fontSize: 21, fontFamily: 'Satoshi-Black' },
    statLabel: { color: c.accent.danger, fontSize: 11, marginTop: 6, fontFamily: 'Satoshi-Bold' },
    resumeCard: {
      backgroundColor: c.surface.card,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: c.surface.cardBorder,
      padding: 16,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      minHeight: 84,
      shadowColor: '#0B1220',
      shadowOpacity: isLight ? 0.04 : 0,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
      elevation: isLight ? 2 : 0,
      overflow: 'hidden',
    },
    resumeCardCompact: {
      minHeight: 78,
      paddingVertical: 13,
    },
    cardAccentRail: {
      position: 'absolute',
      top: 0,
      left: 14,
      right: 14,
      height: 3,
      borderBottomLeftRadius: 999,
      borderBottomRightRadius: 999,
      opacity: 0.85,
    },
    highlightedActionCard: {
      borderColor: c.accent.primary + '33',
      backgroundColor: c.surface.card,
      shadowOpacity: 0,
    },
    featuredCardHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      borderRadius: 999,
      backgroundColor: c.accent.danger + '16', // Dusty Rose Badge
      borderWidth: 1,
      borderColor: c.accent.danger + '24',
      paddingHorizontal: 10,
      paddingVertical: 5,
      marginBottom: 10,
      gap: 6,
    },
    featuredCardDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: c.accent.danger,
    },
    featuredCardLabel: {
      color: c.accent.danger, // Dusty Rose
      fontSize: 11,
      fontFamily: 'Satoshi-Bold',
      letterSpacing: 0.15,
    },
    resumeTitle: { color: c.text.primary, fontSize: 15, fontFamily: 'Satoshi-Bold' },
    resumeSubtitle: { color: c.text.secondary, fontSize: 12, marginTop: 4, lineHeight: 17, fontFamily: 'Satoshi-Regular' },
    arsenalNudgeWrap: {
      marginTop: 10,
      height: 98,
      justifyContent: 'flex-start',
    },
    arsenalNudgeCard: {
      position: 'absolute',
      left: 0,
      right: 0,
      borderRadius: 12,
      borderWidth: 1,
      paddingHorizontal: 10,
      paddingVertical: 9,
      minHeight: 58,
    },
    arsenalNudgeCardPrimary: {
      backgroundColor: c.accent.primary + '12',
      borderColor: c.accent.primary + '28',
    },
    arsenalNudgeCardCoral: {
      backgroundColor: c.accent.coral + '12',
      borderColor: c.accent.coral + '28',
    },
    arsenalNudgeCardNeutral: {
      backgroundColor: c.surface.card,
      borderColor: c.border.subtle,
    },
    arsenalNudgeTitle: {
      fontSize: 12,
      fontFamily: 'Satoshi-Bold',
      color: c.text.primary,
    },
    arsenalNudgeSubtitle: {
      marginTop: 3,
      fontSize: 11,
      fontFamily: 'Satoshi-Medium',
      color: c.text.secondary,
    },
    inlineActionWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      marginLeft: 12,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.accent.danger + '40',
      backgroundColor: c.accent.danger + '10',
      paddingHorizontal: 10,
      paddingVertical: 7,
      shadowColor: '#0B1220',
      shadowOpacity: 0,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 3 },
      elevation: 0,
    },
    inlineActionText: { color: c.accent.danger, fontSize: 12, fontFamily: 'Satoshi-Bold' },
    alertCard: {
      backgroundColor: c.surface.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: c.surface.cardBorder,
      padding: 16,
      shadowColor: '#0B1220',
      shadowOpacity: isLight ? 0.04 : 0,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 6 },
      elevation: isLight ? 1 : 0,
    },
    alertTitle: { color: c.text.primary, fontSize: 14, fontFamily: 'Satoshi-Medium', lineHeight: 19 },
    alertSubtitle: { color: c.text.secondary, fontSize: 12, marginTop: 6, lineHeight: 17, fontFamily: 'Satoshi-Regular' },
    actionsGrid: { gap: 10 },
    actionCard: {
      backgroundColor: c.surface.card,
      borderRadius: 20,
      paddingHorizontal: 18,
      paddingVertical: 16,
      borderWidth: 1,
      borderColor: c.text.primary + '15',
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 62,
      shadowColor: '#0B1220',
      shadowOpacity: isLight ? 0.04 : 0,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 6 },
      elevation: isLight ? 1 : 0,
    },
    actionIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
    actionLabel: { fontSize: 14, fontFamily: 'Satoshi-Black', color: c.text.primary, marginBottom: 2 },
    actionDesc: { fontSize: 12, color: c.text.secondary, fontFamily: 'Satoshi-Regular' },
    showMoreCard: {
      backgroundColor: c.surface.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: c.surface.cardBorder,
      padding: 18,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      shadowColor: '#0B1220',
      shadowOpacity: isLight ? 0.04 : 0,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
      elevation: isLight ? 1 : 0,
    },
    showMoreTitle: { color: c.text.primary, fontSize: 14, fontFamily: 'Satoshi-Bold' },
    showMoreSubtitle: { color: c.text.secondary, fontSize: 12, marginTop: 3, lineHeight: 17, fontFamily: 'Satoshi-Regular' },
    showMoreAction: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.bg.elevated,
      paddingHorizontal: 10,
      paddingVertical: 7,
      marginLeft: 12,
    },
    showMoreActionText: { color: c.text.secondary, fontSize: 12, fontFamily: 'Satoshi-Bold' },
  });
}

export default function HomeScreen() {
  const user = useAuthStore((state) => state.user);
  const userId = user?.dbId ?? -1;
  const router = useRouter();
  const tabBarHeight = useBottomTabBarHeight();
  const colors = useColors();
  const { mode } = useTheme();
  const s = useMemo(() => createStyles(colors, mode === 'light'), [colors, mode]);

  const { data: userCards = [], isLoading: cardsLoading } = useUserCards(userId);
  const { recents } = useRecents(userId);
  const { milestones = [], isLoading: milestonesLoading } = useMilestones(userId);
  const { summary, isLoading: summaryLoading } = useTransactionSummary(userId);
  const { history: recentTransactions, isLoading: historyLoading } = useTransactionHistory(userId, 3);
  const { profile } = useUserProfile(userId);
  const { value: milestoneReminderEnabled } = useUserPreference(userId, 'milestone_reminder_enabled', 'true');
  const { value: milestoneNudgeWindowRaw } = useUserPreference(userId, 'milestone_nudge_window_days', '7');
  const { value: milestoneNudgeCooldownRaw } = useUserPreference(userId, 'milestone_nudge_cooldown_hours', '12');
  const { value: milestoneNudgeDispatchHistoryRaw } = useUserPreference(
    userId,
    MILESTONE_NUDGE_DISPATCH_HISTORY_KEY,
    '[]'
  );
  const setMilestoneNudgeDispatchHistory = useSetUserPreference(
    userId,
    MILESTONE_NUDGE_DISPATCH_HISTORY_KEY
  );
  const postTransactionFeedback = usePostTransactionFeedback(userId);
  const [showMoreInsights, setShowMoreInsights] = useState(false);
  const lastTrackedFeedbackEventId = useRef<number | null>(null);
  const lastTrackedStrategySignature = useRef<string>('');
  const lastNudgeDispatchSignature = useRef<string>('');

  const firstName = user?.displayName?.split(' ')[0] || 'there';
  const resumeMerchant = recents[0];
  const hasCards = userCards.length > 0;
  const hasTransactions = (summary?.thisMonthTransactions ?? 0) > 0;

  const milestoneNudgeWindowDays = useMemo(() => {
    const parsed = Number.parseInt(milestoneNudgeWindowRaw, 10);
    if (!Number.isFinite(parsed)) return 7;
    return Math.max(1, Math.min(parsed, 30));
  }, [milestoneNudgeWindowRaw]);

  const milestoneNudgeCooldownHours = useMemo(() => {
    const parsed = Number.parseInt(milestoneNudgeCooldownRaw, 10);
    if (!Number.isFinite(parsed)) return 12;
    return Math.max(1, Math.min(parsed, 48));
  }, [milestoneNudgeCooldownRaw]);

  const cardNameByUserCardId = useMemo(
    () =>
      userCards.reduce<Record<number, string>>((acc, card) => {
        acc[card.id] = card.displayName || card.cardName || 'Card';
        return acc;
      }, {}),
    [userCards]
  );

  const rawMilestoneNudges = useMemo(
    () =>
      buildMilestoneNudges(milestones, {
        windowDays: milestoneNudgeWindowDays,
        limit: 8,
        includeWatch: true,
        dedupeByCard: true,
        cardNameByUserCardId,
      }),
    [milestones, milestoneNudgeWindowDays, cardNameByUserCardId]
  );

  const nudgeHistory = useMemo(
    () => parseMilestoneNudgeDispatchHistory(milestoneNudgeDispatchHistoryRaw),
    [milestoneNudgeDispatchHistoryRaw]
  );

  const scheduledMilestoneNudges = useMemo(
    () =>
      scheduleMilestoneNudges(rawMilestoneNudges, {
        cooldownHours: milestoneNudgeCooldownHours,
        allowEscalationByRisk: true,
        allowEscalationByProjectedGapDelta: 2000,
        limit: 2,
        history: nudgeHistory,
      }),
    [rawMilestoneNudges, milestoneNudgeCooldownHours, nudgeHistory]
  );

  const urgentMilestones = scheduledMilestoneNudges.deliver;

  const weeklyStrategies = useMemo(() => {
    const forecasts = buildMilestoneForecasts(milestones);
    return buildMilestoneStrategyActions({
      forecasts,
      recents,
      cardNameByUserCardId,
      limit: 2,
    });
  }, [cardNameByUserCardId, milestones, recents]);

  const nextAction = useMemo(() => {
    if (!hasCards || !hasTransactions) {
      // Hide the redundant "Next Best Action" completely if the user is a beginner. 
      // The massive Champagne CTA in the Hero is all they need.
      return null;
    }
    if (resumeMerchant) {
      return { title: `Resume ${resumeMerchant.name}`, subtitle: `Continue from your last search in ${resumeMerchant.primaryCategory}.`, cta: 'Continue Search', route: `/(tabs)/merchant-search?q=${encodeURIComponent(resumeMerchant.name)}` };
    }
    return { title: 'Review your cards', subtitle: 'Keep names and card details organized for faster picks.', cta: 'Open Cards Wallet', route: '/(tabs)/cards' as const };
  }, [hasCards, hasTransactions, resumeMerchant]);

  const postTransactionCopyAssignment = postTransactionFeedback.postTransactionCopyExperiment;
  const postTransactionSubtitle = useMemo(() => {
    if (!postTransactionFeedback.context) return null;
    return buildPostTransactionFeedbackSubtitle({
      variant: postTransactionCopyAssignment?.variant,
      cardName: postTransactionFeedback.topRecommendation?.cardName,
      estimatedCashValue: postTransactionFeedback.topRecommendation?.reward.cashValue,
      hasNoCards: postTransactionFeedback.hasNoCards,
    });
  }, [
    postTransactionCopyAssignment?.variant,
    postTransactionFeedback.context,
    postTransactionFeedback.hasNoCards,
    postTransactionFeedback.topRecommendation?.cardName,
    postTransactionFeedback.topRecommendation?.reward.cashValue,
  ]);

  const homeCardArsenalPreview = useMemo(
    () => buildOnboardingCardArsenalPreview(userCards, 3),
    [userCards]
  );

  const handleNextActionPress = () => {
    if (!nextAction) return;
    router.push(nextAction.route as never);
  };

  useEffect(() => {
    if (!postTransactionFeedback.context) return;
    const { eventId, merchantName, amount, channel, source } = postTransactionFeedback.context;
    if (lastTrackedFeedbackEventId.current === eventId) return;
    lastTrackedFeedbackEventId.current = eventId;
    trackAnalyticsEvent('post_transaction_feedback_shown', { userId, eventId, merchantName, amount, channel, source, hasRecommendation: Boolean(postTransactionFeedback.topRecommendation) });
    if (postTransactionCopyAssignment?.variant) {
      trackExperimentSecondarySuccess({
        experimentKey: 'post_tx_feedback_copy_v1',
        variant: postTransactionCopyAssignment.variant,
        source: postTransactionCopyAssignment.source,
        payload: {
          stage: 'shown',
          hasRecommendation: Boolean(postTransactionFeedback.topRecommendation),
        },
        dedupeMs: 1200,
      });
    }
  }, [
    postTransactionCopyAssignment?.source,
    postTransactionCopyAssignment?.variant,
    postTransactionFeedback.context,
    postTransactionFeedback.topRecommendation,
    userId,
  ]);

  useEffect(() => {
    if (scheduledMilestoneNudges.deliver.length === 0) return;

    const signature = [
      milestoneReminderEnabled,
      scheduledMilestoneNudges.deliver
        .map((item) => `${item.milestoneId}:${item.riskLevel}:${item.projectedGap}`)
        .join('|'),
      scheduledMilestoneNudges.suppressed
        .map((item) => `${item.nudge.milestoneId}:${item.reason}`)
        .join('|'),
      milestoneNudgeWindowDays,
      milestoneNudgeCooldownHours,
    ].join('::');
    if (signature === lastNudgeDispatchSignature.current) return;
    lastNudgeDispatchSignature.current = signature;

    let cancelled = false;
    (async () => {
      const dispatchReport = await dispatchScheduledMilestoneNudges({
        scheduled: scheduledMilestoneNudges,
        remindersEnabled: milestoneReminderEnabled === 'true',
      });
      if (cancelled) return;

      dispatchReport.records.forEach((record) => {
        if (record.status === 'delivered') {
          trackAnalyticsEvent(
            'milestone_nudge_shown',
            {
              userId,
              milestoneId: record.milestoneId,
              riskLevel: record.riskLevel,
              projectedGap: record.projectedGap,
              windowDays: milestoneNudgeWindowDays,
              channel: record.channel,
            },
            { dedupeMs: milestoneNudgeCooldownHours * 60 * 60 * 1000 }
          );
          trackAnalyticsEvent(
            'milestone_nudge_dispatched',
            {
              userId,
              milestoneId: record.milestoneId,
              riskLevel: record.riskLevel,
              projectedGap: record.projectedGap,
              channel: record.channel,
            },
            { dedupeMs: milestoneNudgeCooldownHours * 60 * 60 * 1000 }
          );
          return;
        }

        if (record.status === 'suppressed') {
          trackAnalyticsEvent(
            'milestone_nudge_suppressed',
            {
              userId,
              milestoneId: record.milestoneId,
              riskLevel: record.riskLevel,
              projectedGap: record.projectedGap,
              reason: record.reason,
              channel: record.channel,
            },
            { dedupeMs: 60_000 }
          );
          return;
        }

        trackAnalyticsEvent('milestone_nudge_dispatch_failed', {
          userId,
          milestoneId: record.milestoneId,
          riskLevel: record.riskLevel,
          projectedGap: record.projectedGap,
          reason: record.reason,
          channel: record.channel,
        });
      });

      const nextHistory = mergeMilestoneNudgeDispatchHistory({
        existingHistory: nudgeHistory,
        dispatchReport,
      });
      setMilestoneNudgeDispatchHistory.mutate(JSON.stringify(nextHistory));
    })();

    return () => {
      cancelled = true;
    };
  }, [
    milestoneReminderEnabled,
    milestoneNudgeCooldownHours,
    milestoneNudgeWindowDays,
    nudgeHistory,
    scheduledMilestoneNudges,
    setMilestoneNudgeDispatchHistory,
    userId,
  ]);

  useEffect(() => {
    if (weeklyStrategies.length === 0) return;
    const signature = weeklyStrategies.map((item) => `${item.milestoneId}:${item.merchantName}:${item.amountNeededThisWeek}:${item.channel}`).join('|');
    if (!signature || signature === lastTrackedStrategySignature.current) return;
    lastTrackedStrategySignature.current = signature;
    trackAnalyticsEvent('strategy_generated', { userId, source: 'home', count: weeklyStrategies.length, topRisk: weeklyStrategies[0]?.riskLevel ?? 'none' });
  }, [userId, weeklyStrategies]);

  const feedbackQueryTarget = useMemo(() => {
    const context = postTransactionFeedback.context;
    if (!context) return null;
    const intent = `${context.merchantName} ${context.amount} ${context.channel}`;
    const encodedQuery = encodeURIComponent(intent);
    const merchantParam = context.merchantId ? `&merchantId=${context.merchantId}` : '';
    return `/(tabs)/merchant-search?q=${encodedQuery}${merchantParam}`;
  }, [postTransactionFeedback.context]);

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenFocusMotion>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={[s.scrollContent, { paddingBottom: tabBarHeight + 24 }]} showsVerticalScrollIndicator={false}>
          <View style={s.heroSurface}>
            <LinearGradient
              colors={PRIMARY_ACTION_GRADIENT.colors}
              locations={PRIMARY_ACTION_GRADIENT.locations}
              start={PRIMARY_ACTION_GRADIENT.start}
              end={PRIMARY_ACTION_GRADIENT.end}
              style={s.heroBottomRule}
            />
            <MotionStage index={0} staggerMs={60}>
              <Text style={s.greeting}>Hello, {firstName}</Text>
              <Text style={s.heroTitle}>
                Maximize your{'\n'}payment{' '}
                <Text style={s.heroTitleAccentPrimary}>re</Text>
                <Text style={s.heroTitleAccentCoral}>wards</Text>
              </Text>
              <Text style={s.heroSubtitle}>Search merchants and pick the best card in seconds.</Text>
              {profile?.monthlySpend ? (
                <View style={s.profilePill}>
                  <Wallet size={12} color={colors.accent.primary} />
                  <Text style={s.profilePillText}>Spend profile: {profile.monthlySpend}</Text>
                </View>
              ) : null}
            </MotionStage>

            <MotionStage index={1} staggerMs={60}>
              <ScalePressable onPress={() => router.push('/(tabs)/merchant-search')} hapticStyle="medium" scaleValue={0.95} accessibilityRole="button" accessibilityLabel="Search merchants">
                <LinearGradient colors={PRIMARY_ACTION_GRADIENT.colors} locations={PRIMARY_ACTION_GRADIENT.locations} start={PRIMARY_ACTION_GRADIENT.start} end={PRIMARY_ACTION_GRADIENT.end} style={s.ctaGradient}>
                  <MagnifyingGlass size={20} color={colors.text.inverse} />
                  <Text style={s.ctaText}>Search Merchants</Text>
                  <ArrowRight size={18} color={colors.text.inverse} />
                </LinearGradient>
              </ScalePressable>
            </MotionStage>
          </View>

          <View style={s.contentCanvas}>
            <MotionStage index={2}>
              <View style={s.section}>
                <Text style={s.sectionTitle}>Quick Stats</Text>
                {cardsLoading || summaryLoading ? (
                  <View style={s.sectionPanel}>
                    <View style={s.statsRow}>
                      <SkeletonBlock style={s.statCard} />
                      <SkeletonBlock style={s.statCard} />
                      <SkeletonBlock style={s.statCard} />
                    </View>
                  </View>
                ) : (
                  <View style={s.sectionPanel}>
                    <View style={s.statsRow}>
                      <View style={s.statCard}><Text style={s.statValue}>{userCards.length}</Text><Text style={s.statLabel}>Cards</Text></View>
                      <View style={s.statCard}><Text style={s.statValue}>{summary?.thisMonthTransactions ?? 0}</Text><Text style={s.statLabel}>Logged</Text></View>
                      <View style={s.statCard}><Text style={s.statValue}>₹{Math.round(summary?.thisMonthExpectedRewards ?? 0)}</Text><Text style={s.statLabel}>Optimized</Text></View>
                    </View>
                  </View>
                )}
              </View>
            </MotionStage>

            {postTransactionFeedback.context && postTransactionFeedback.eligibilityDecision.shouldShow ? (
              <MotionStage index={3}>
                <View style={s.section}>
                  <Text style={s.sectionTitle}>Recent Spend</Text>
                  {postTransactionFeedback.isLoading ? (
                    <SkeletonBlock style={s.resumeCard} />
                  ) : (
                    <ScalePressable onPress={() => { if (!feedbackQueryTarget) return; trackAnalyticsEvent('post_transaction_feedback_opened', { userId, eventId: postTransactionFeedback.context?.eventId, merchantName: postTransactionFeedback.context?.merchantName, amount: postTransactionFeedback.context?.amount }); if (postTransactionCopyAssignment?.variant) { trackExperimentPrimarySuccess({ experimentKey: 'post_tx_feedback_copy_v1', variant: postTransactionCopyAssignment.variant, source: postTransactionCopyAssignment.source, payload: { stage: 'opened', hasRecommendation: Boolean(postTransactionFeedback.topRecommendation) }, dedupeMs: 1200 }); } router.push(feedbackQueryTarget as never); }} style={[s.resumeCard, s.resumeCardCompact]} hapticStyle="light" accessibilityRole="button" accessibilityLabel="Compare cards for recent spend">
                      <View style={{ flex: 1 }}>
                        <Text style={s.resumeTitle}>₹{postTransactionFeedback.context.amount.toLocaleString('en-IN')} at {postTransactionFeedback.context.merchantName}</Text>
                        <Text style={s.resumeSubtitle}>
                          {postTransactionSubtitle ?? 'See which card earns more for this merchant.'}
                        </Text>
                      </View>
                      <View style={s.inlineActionWrap}>
                        <Text style={s.inlineActionText}>Compare</Text>
                        <ArrowRight size={14} color={colors.text.muted} />
                      </View>
                    </ScalePressable>
                  )}
                </View>
              </MotionStage>
            ) : null}

            {nextAction ? (
              <MotionStage index={4}>
                <View style={s.section}>
                  <Text style={s.sectionTitle}>Next Best Action</Text>
                  <ScalePressable onPress={handleNextActionPress} style={[s.resumeCard, s.highlightedActionCard]} hapticStyle="light" accessibilityRole="button" accessibilityLabel={nextAction.title}>
                    <LinearGradient
                      colors={PRIMARY_ACTION_GRADIENT.colors}
                      locations={PRIMARY_ACTION_GRADIENT.locations}
                      start={PRIMARY_ACTION_GRADIENT.start}
                      end={PRIMARY_ACTION_GRADIENT.end}
                      style={s.cardAccentRail}
                    />
                    <View style={{ flex: 1 }}>
                      <View style={s.featuredCardHeader}>
                        <View style={s.featuredCardDot} />
                        <Text style={s.featuredCardLabel}>Suggested</Text>
                      </View>
                      <Text style={s.resumeTitle}>{nextAction.title}</Text>
                      <Text style={s.resumeSubtitle}>{nextAction.subtitle}</Text>
                      {!hasCards ? (
                        <View style={s.arsenalNudgeWrap}>
                          {homeCardArsenalPreview.map((card, index) => {
                            const tintStyle =
                              card.tint === 'primary'
                                ? s.arsenalNudgeCardPrimary
                                : card.tint === 'coral'
                                  ? s.arsenalNudgeCardCoral
                                  : s.arsenalNudgeCardNeutral;
                            return (
                              <View
                                key={`${card.id}-${index}`}
                                style={[
                                  s.arsenalNudgeCard,
                                  tintStyle,
                                  {
                                    zIndex: homeCardArsenalPreview.length - index,
                                    transform: [
                                      { translateY: index * 14 },
                                      { scale: 1 - index * 0.04 },
                                    ],
                                    opacity: 1 - index * 0.1,
                                  },
                                ]}
                              >
                                <Text numberOfLines={1} style={s.arsenalNudgeTitle}>{card.title}</Text>
                                <Text numberOfLines={1} style={s.arsenalNudgeSubtitle}>{card.subtitle}</Text>
                              </View>
                            );
                          })}
                        </View>
                      ) : null}
                    </View>
                    <View style={s.inlineActionWrap}>
                      <Text style={s.inlineActionText}>{nextAction.cta}</Text>
                      <ArrowRight size={14} color={colors.accent.danger} />
                    </View>
                  </ScalePressable>
                </View>
              </MotionStage>
            ) : null}

            {weeklyStrategies.length > 0 ? (
              <MotionStage index={5}>
                <View style={s.section}>
                  <Text style={s.sectionTitle}>This Week Plan</Text>
                  <View style={{ gap: 10 }}>
                    {weeklyStrategies.map((item) => (
                      <ScalePressable key={item.milestoneId} onPress={() => { trackAnalyticsEvent('strategy_opened', { userId, source: 'home', milestoneId: item.milestoneId, merchantName: item.merchantName, amount: item.amountNeededThisWeek, channel: item.channel }); router.push(buildStrategyMerchantSearchRoute(item) as never); }} style={s.alertCard} hapticStyle="light">
                        <Text style={s.alertTitle} numberOfLines={2}>{item.cardName}: Spend ₹{item.amountNeededThisWeek.toLocaleString('en-IN')} at {item.merchantName}</Text>
                        <Text style={s.alertSubtitle}>{item.rationale} · {item.channel.toUpperCase()} · ~₹{item.amountNeededPerDay.toLocaleString('en-IN')}/day</Text>
                      </ScalePressable>
                    ))}
                  </View>
                </View>
              </MotionStage>
            ) : null}

            <MotionStage index={6}>
              <View style={s.section}>
                <Text style={s.sectionTitle}>Milestone Alerts</Text>
                <View style={s.sectionPanel}>
                  {milestoneReminderEnabled !== 'true' ? (
                    <View style={s.alertCard}><Text style={s.alertSubtitle}>Reminders are off. Enable them in Settings to get deadline nudges.</Text></View>
                  ) : milestonesLoading ? (
                    <View style={{ gap: 10 }}><SkeletonBlock style={s.alertCard} /><SkeletonBlock style={s.alertCard} /></View>
                  ) : urgentMilestones.length > 0 ? (
                    <View style={{ gap: 10 }}>
                      {urgentMilestones.map((item) => (
                        <ScalePressable key={item.milestoneId} onPress={() => router.push('/(tabs)/milestones')} style={s.alertCard} hapticStyle="light">
                          <Text style={s.alertTitle} numberOfLines={2}>{item.cardName}: {item.description}</Text>
                          <Text style={s.alertSubtitle}>{item.progressPct}% complete · {item.daysRemaining < 0 ? 'Expired' : `${item.daysRemaining} days left`}</Text>
                        </ScalePressable>
                      ))}
                    </View>
                  ) : (
                    <View style={s.alertCard}><Text style={s.alertSubtitle}>No urgent deadlines now. Keep tracking to avoid last-week rush.</Text></View>
                  )}
                </View>
              </View>
            </MotionStage>

            {!showMoreInsights ? (
              <MotionStage index={7} withLayout>
                <View style={s.section}>
                  <ScalePressable
                    onPress={() => {
                      setShowMoreInsights(true);
                    }}
                    style={s.showMoreCard}
                    hapticStyle="light"
                    accessibilityRole="button"
                    accessibilityLabel="Show more insights"
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={s.showMoreTitle}>More insights</Text>
                      <Text style={s.showMoreSubtitle}>Show shortcuts and your recently logged transactions.</Text>
                    </View>
                    <View style={s.showMoreAction}>
                      <Text style={s.showMoreActionText}>Show</Text>
                      <ArrowRight size={14} color={colors.text.muted} />
                    </View>
                  </ScalePressable>
                </View>
              </MotionStage>
            ) : (
              <>
                <MotionStage index={7} withLayout>
                  <View style={s.section}>
                    <Text style={s.sectionTitle}>Shortcuts</Text>
                    <View style={s.actionsGrid}>
                      {QUICK_ACTIONS.map((action, idx) => {
                        const Icon = action.icon;
                        const pal = ICON_BG_PALETTE[action.palette];
                        return (
                          <MotionStage key={action.label} index={idx} staggerMs={40}>
                            <ScalePressable onPress={() => router.push(action.route)} style={s.actionCard} hapticStyle="light" scaleValue={0.96} accessibilityRole="button" accessibilityLabel={action.label}>
                              <View style={[s.actionIcon, { backgroundColor: pal.bg }]}>
                                <Icon size={18} color={pal.icon} />
                              </View>
                              <View style={{ flex: 1 }}>
                                <Text style={s.actionLabel}>{action.label}</Text>
                                <Text style={s.actionDesc}>{action.desc}</Text>
                              </View>
                              <ArrowRight size={14} color={colors.text.muted} />
                            </ScalePressable>
                          </MotionStage>
                        );
                      })}
                    </View>
                  </View>
                </MotionStage>

                <MotionStage index={8} withLayout>
                  <View style={s.section}>
                    <Text style={s.sectionTitle}>Recently Logged</Text>
                    {historyLoading ? (
                      <SkeletonBlock style={s.alertCard} />
                    ) : recentTransactions.length > 0 ? (
                      <View style={s.alertCard}>
                        <Text style={s.alertTitle}>{recentTransactions[0].merchantName} · ₹{recentTransactions[0].amount.toLocaleString('en-IN')}</Text>
                        <Text style={s.alertSubtitle}>{recentTransactions[0].usedUserCardId === null ? 'Another card or method' : recentTransactions[0].usedCardName ?? recentTransactions[0].recommendedCardName}{recentTransactions[0].expectedRewardValue > 0 ? ` · Est. reward ₹${recentTransactions[0].expectedRewardValue.toFixed(0)}` : ''}</Text>
                      </View>
                    ) : (
                      <View style={s.alertCard}><Text style={s.alertSubtitle}>No transactions yet. Use Search and log your first one.</Text></View>
                    )}
                  </View>
                </MotionStage>

                <MotionStage index={9} withLayout>
                  <View style={s.section}>
                    <ScalePressable
                      onPress={() => {
                        setShowMoreInsights(false);
                      }}
                      style={s.showMoreCard}
                      hapticStyle="light"
                      accessibilityRole="button"
                      accessibilityLabel="Hide extra insights"
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={s.showMoreTitle}>Less clutter</Text>
                        <Text style={s.showMoreSubtitle}>Hide shortcuts and recent activity for a cleaner dashboard.</Text>
                      </View>
                      <View style={s.showMoreAction}>
                        <Text style={s.showMoreActionText}>Hide</Text>
                        <ArrowRight size={14} color={colors.text.muted} />
                      </View>
                    </ScalePressable>
                  </View>
                </MotionStage>
              </>
            )}
          </View>
        </ScrollView>
      </ScreenFocusMotion>
    </SafeAreaView>
  );
}
