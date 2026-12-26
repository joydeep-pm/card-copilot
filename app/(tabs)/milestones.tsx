import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, TextInput, Alert, StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { FadeInDown, FadeOutUp, LinearTransition } from 'react-native-reanimated';
import { CheckCircle, Lightning, PencilSimpleLine, Target, TrendUp } from 'phosphor-react-native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuthStore } from '@/auth/store';
import { useUserCards } from '@/hooks/useUserCards';
import { useRevealAboveTabBar } from '@/hooks/useRevealAboveTabBar';
import { useCardYearSettings } from '@/hooks/useCardYear';
import { CardYearRow } from '@/ui/components/CardYearRow';
import { useRecents } from '@/hooks/useFavorites';
import {
  useMilestones,
  useMilestoneDefinitions,
  useActivateMilestone,
  useUpdateMilestoneProgress,
} from '@/hooks/useMilestones';
import { MilestoneProgressBar } from '@/ui/components/MilestoneProgressBar';
import type { MilestoneWithProgress } from '@/milestone/types';
import { ScalePressable } from '@/ui/design-system/pressables';
import { LIST_ITEM_ENTER } from '@/ui/design-system/animations';
import { useColors, useTheme } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';
import { triggerMotionHaptic } from '@/ui/motion/haptics';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion, withMotionStagger } from '@/ui/motion/reducedMotion';
import { buildMilestoneForecasts } from '@/milestone/forecast';
import { buildMilestoneStrategyActions, buildStrategyMerchantSearchRoute } from '@/milestone/strategyGenerator';
import { trackAnalyticsEvent } from '@/analytics/events';

function strategyRiskLabel(riskLevel: string): string {
  if (riskLevel === 'expired') return 'Expired';
  if (riskLevel === 'at_risk') return 'At risk';
  if (riskLevel === 'watch') return 'Watch';
  return 'On track';
}

export default function MilestonesScreen() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const userId = user?.dbId ?? -1;
  const tabBarHeight = useBottomTabBarHeight();
  const { reveal, revealForTyping, coveredHeight, scrollProps } = useRevealAboveTabBar(tabBarHeight);
  const editorRef = useRef<View>(null);
  const { width } = useWindowDimensions();
  const isCompactWidth = width < 360;
  const reducedMotion = useReducedMotion();
  const colors = useColors();
  const { mode } = useTheme();
  const s = useMemo(() => createStyles(colors, mode === 'light'), [colors, mode]);
  const ACCENT = useMemo(
    () => [colors.accent.primary, colors.status.success, colors.status.info, colors.status.warning],
    [colors],
  );
  const [editingId, setEditingId] = useState<number | null>(null);
  const [progressValue, setProgressValue] = useState('');
  const [activatingMilestoneId, setActivatingMilestoneId] = useState<number | null>(null);
  const [recentlyTrackedMilestoneId, setRecentlyTrackedMilestoneId] = useState<number | null>(null);
  const lastStrategySignature = useRef<string>('');
  const lastNudgeSignature = useRef<string>('');
  const lastRailNudgeSignature = useRef<string>('');
  const { data: userCards = [], isLoading: cardsLoading } = useUserCards(userId);
  const { recents } = useRecents(userId);
  const { milestones, milestonesByCard, isLoading: milestonesLoading } = useMilestones(userId);
  const { data: cardYears } = useCardYearSettings(userCards.map((card) => card.id));
  const activateMutation = useActivateMilestone();
  const updateProgressMutation = useUpdateMilestoneProgress();
  const cardDbIds = userCards.map((c) => c.cardDbId).filter((id): id is number => id !== null);
  const { definitions, isLoading: definitionsLoading } = useMilestoneDefinitions(cardDbIds);

  const activeMilestoneDefIds = new Set(milestones.map((m) => m.milestoneDefId));
  const availableDefinitions = definitions.filter((def) => !activeMilestoneDefIds.has(def.id));
  const layoutTransition = reducedMotion
    ? LinearTransition.duration(1)
    : LinearTransition.springify().damping(20).stiffness(180);

  const availableByCard: Record<number, typeof definitions> = {};
  availableDefinitions.forEach((def) => {
    if (!availableByCard[def.cardId]) availableByCard[def.cardId] = [];
    availableByCard[def.cardId].push(def);
  });
  let firstTrackable:
    | { userCardId: number; milestoneDefId: number; cardName: string }
    | null = null;
  for (const card of userCards) {
    if (!card.cardDbId) continue;
    const defs = availableByCard[card.cardDbId];
    if (defs && defs.length > 0) {
      firstTrackable = {
        userCardId: card.id,
        milestoneDefId: defs[0].id,
        cardName: card.displayName,
      };
      break;
    }
  }

  const cardNameByUserCardId = useMemo(
    () =>
      userCards.reduce<Record<number, string>>((acc, card) => {
        acc[card.id] = card.displayName || card.cardName || 'Card';
        return acc;
      }, {}),
    [userCards]
  );

  const forecasts = useMemo(() => buildMilestoneForecasts(milestones), [milestones]);
  const milestoneStrategies = useMemo(
    () =>
      buildMilestoneStrategyActions({
        forecasts,
        recents,
        cardNameByUserCardId,
        limit: 3,
      }),
    [cardNameByUserCardId, forecasts, recents]
  );
  const onTrackCount = forecasts.filter((item) => item.riskLevel === 'on_track').length;
  const watchCount = forecasts.filter((item) => item.riskLevel === 'watch').length;
  const atRiskCount = forecasts.filter((item) => item.riskLevel === 'at_risk' || item.riskLevel === 'expired').length;
  const focusStrategy = milestoneStrategies[0] ?? null;

  useEffect(() => {
    if (milestoneStrategies.length === 0) return;
    const signature = milestoneStrategies
      .map((item) => `${item.milestoneId}:${item.merchantName}:${item.amountNeededThisWeek}`)
      .join('|');
    if (!signature || signature === lastStrategySignature.current) return;
    lastStrategySignature.current = signature;

    trackAnalyticsEvent('strategy_generated', {
      userId,
      source: 'milestones',
      count: milestoneStrategies.length,
      topRisk: milestoneStrategies[0]?.riskLevel ?? 'none',
    });
  }, [milestoneStrategies, userId]);

  useEffect(() => {
    if (!focusStrategy) return;
    const signature = `${focusStrategy.milestoneId}:${focusStrategy.merchantName}:${focusStrategy.amountNeededThisWeek}:${focusStrategy.riskLevel}`;
    if (signature === lastNudgeSignature.current) return;
    lastNudgeSignature.current = signature;

    trackAnalyticsEvent('milestone_nudge_shown', {
      userId,
      source: 'milestones_weekly_insight',
      milestoneId: focusStrategy.milestoneId,
      merchantName: focusStrategy.merchantName,
      amountNeededThisWeek: focusStrategy.amountNeededThisWeek,
      channel: focusStrategy.channel,
      riskLevel: focusStrategy.riskLevel,
      strategyCount: milestoneStrategies.length,
      atRiskCount,
      watchCount,
    });
  }, [atRiskCount, focusStrategy, milestoneStrategies.length, userId, watchCount]);

  useEffect(() => {
    const railStrategies = milestoneStrategies.slice(focusStrategy ? 1 : 0, 4);
    if (railStrategies.length === 0) return;
    const signature = railStrategies
      .map((item) => `${item.milestoneId}:${item.riskLevel}:${item.amountNeededThisWeek}`)
      .join('|');
    if (signature === lastRailNudgeSignature.current) return;
    lastRailNudgeSignature.current = signature;

    trackAnalyticsEvent('milestone_nudge_shown', {
      userId,
      source: 'milestones_insight_rail',
      strategyCount: railStrategies.length,
      topMilestoneId: railStrategies[0]?.milestoneId ?? null,
      topRisk: railStrategies[0]?.riskLevel ?? 'none',
      atRiskCount,
      watchCount,
    });
  }, [atRiskCount, focusStrategy, milestoneStrategies, userId, watchCount]);

  const handleActivate = (userCardId: number, milestoneDefId: number) => {
    setActivatingMilestoneId(milestoneDefId);
    activateMutation.mutate(
      { userCardId, milestoneDefId },
      {
        onSuccess: () => {
          triggerMotionHaptic('milestoneTracked');
          setActivatingMilestoneId(null);
          setRecentlyTrackedMilestoneId(milestoneDefId);
          setTimeout(() => setRecentlyTrackedMilestoneId(null), 1200);
          Alert.alert('Success', 'Milestone tracking activated!');
        },
        onError: () => {
          triggerMotionHaptic('error');
          setActivatingMilestoneId(null);
          Alert.alert('Error', 'Failed to activate. Please try again.');
        },
      }
    );
  };

  const handleUpdateProgress = (milestoneStateId: number) => {
    const value = parseFloat(progressValue);
    if (isNaN(value) || value < 0) {
      Alert.alert('Invalid Input', 'Please enter a valid positive number.');
      return;
    }
    updateProgressMutation.mutate(
      { milestoneStateId, newValue: value },
      {
        onSuccess: () => {
          triggerMotionHaptic('milestoneTracked');
          setEditingId(null);
          setProgressValue('');
        },
        onError: () => {
          triggerMotionHaptic('error');
          Alert.alert('Error', 'Failed to update. Please try again.');
        },
      }
    );
  };

  const handleStartEdit = (milestone: MilestoneWithProgress) => {
    setEditingId(milestone.id);
    setProgressValue(milestone.currentValue.toString());
  };

  const applyQuickIncrement = (increment: number) => {
    const current = Number.parseFloat(progressValue || '0');
    const base = Number.isNaN(current) ? 0 : current;
    setProgressValue((base + increment).toString());
  };

  const getMilestoneBonusLabel = (bonusType: string, bonusValue: number) => {
    if (bonusValue <= 0 || bonusType === 'tracking_goal' || bonusType === 'none') {
      return '';
    }
    return `Bonus: ${bonusValue} ${bonusType}`;
  };

  const getAvailableMilestoneMeta = (threshold: number, bonusType: string, bonusValue: number) => {
    const thresholdLabel = `₹${threshold.toLocaleString('en-IN')} goal`;
    if (bonusValue <= 0 || bonusType === 'tracking_goal' || bonusType === 'none') {
      return `${thresholdLabel} · Personal tracking goal`;
    }
    return `${thresholdLabel} · Bonus: ${bonusValue} ${bonusType}`;
  };

  const getLastUpdatedLabel = (value: Date) => {
    const diffMs = Date.now() - new Date(value).getTime();
    const diffDays = Math.floor(diffMs / (24 * 60 * 60 * 1000));
    if (diffDays <= 0) return 'today';
    if (diffDays === 1) return '1d ago';
    return `${diffDays}d ago`;
  };

  const forecastInsights = useMemo(() => {
    const summary = [
      { key: 'on_track', kind: 'metric' as const, label: 'On track', value: String(onTrackCount), tone: 'neutral' as const },
      { key: 'watch', kind: 'metric' as const, label: 'Watch', value: String(watchCount), tone: 'watch' as const },
      { key: 'at_risk', kind: 'metric' as const, label: 'At risk', value: String(atRiskCount), tone: atRiskCount > 0 ? ('risk' as const) : ('neutral' as const) },
    ];
    const strategyCards = milestoneStrategies.slice(focusStrategy ? 1 : 0, 4).map((item, index) => ({
      key: `strategy_${item.milestoneId}`,
      kind: 'strategy' as const,
      title: item.cardName,
      subtitle: `${item.merchantName} · ₹${item.amountNeededThisWeek.toLocaleString('en-IN')}`,
      meta: `${item.channel.toUpperCase()} · ${item.amountNeededPerDay > 0 ? `₹${item.amountNeededPerDay.toLocaleString('en-IN')}/day` : 'single spend'}`,
      railRank: index + 1,
      item,
      tone: item.riskLevel === 'at_risk' ? ('risk' as const) : ('watch' as const),
    }));
    return [...summary, ...strategyCards];
  }, [atRiskCount, focusStrategy, milestoneStrategies, onTrackCount, watchCount]);

  const isLoading = cardsLoading || milestonesLoading || definitionsLoading;

  if (!user) {
    return (
      <SafeAreaView style={[s.container, { alignItems: 'center', justifyContent: 'center' }]} edges={['top']}>
        <Text style={{ color: colors.text.muted }}>Please sign in to view milestones</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <View style={s.headerRow}>
          <Text style={s.title}>Milestones</Text>
          <View style={s.iconCircle}>
            <Target size={20} color={colors.accent.warning} />
          </View>
        </View>
      </View>

      <ScrollView
        {...scrollProps}
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 20, paddingBottom: coveredHeight + 22 }}
      >
        {isLoading ? (
          <Text style={{ color: colors.text.muted, textAlign: 'center', marginTop: 40 }}>Loading milestones...</Text>
        ) : (
          <>
            {/* Empty state */}
            {milestones.length === 0 && (
              <View style={s.emptyState}>
                <Target size={56} color={colors.accent.primary} />
                <Text style={s.emptyTitle}>No milestones tracked yet</Text>
                <Text style={s.emptySubtitle}>
                  Start tracking one milestone to get progress nudges and reminders.
                </Text>
                {firstTrackable ? (
                  <ScalePressable
                    onPress={() => handleActivate(firstTrackable.userCardId, firstTrackable!.milestoneDefId)}
                    style={s.emptyCta}
                    hapticStyle="medium"
                    accessibilityRole="button"
                    accessibilityLabel={`Track first milestone on ${firstTrackable.cardName}`}
                  >
                    <Text style={s.emptyCtaText}>
                      {activateMutation.isPending ? 'Starting...' : `Start with ${firstTrackable.cardName}`}
                    </Text>
                  </ScalePressable>
                ) : (
                  <ScalePressable
                    onPress={() => router.push('/(tabs)/cards')}
                    style={s.emptyCtaGhost}
                    hapticStyle="light"
                    accessibilityRole="button"
                    accessibilityLabel="Open cards wallet"
                  >
                    <Text style={s.emptyCtaGhostText}>
                      Add cards to unlock milestone tracking
                    </Text>
                  </ScalePressable>
                )}
              </View>
            )}

            {/* Active Milestones */}
            {milestones.length > 0 && (
              <View style={{ marginBottom: 28 }}>
                <View style={s.forecastCard}>
                  <View style={[s.forecastHeaderRow, isCompactWidth && s.forecastHeaderRowCompact]}>
                    <View style={[s.forecastHeaderCopy, isCompactWidth && s.forecastHeaderCopyCompact]}>
                      <Text style={s.forecastTitle}>Weekly insight</Text>
                      <Text style={s.forecastHint} numberOfLines={2}>
                        {milestoneStrategies.length > 0
                          ? 'Focus on the next best milestone action.'
                          : 'Everything looks healthy right now.'}
                      </Text>
                    </View>
                    <View style={[s.forecastBadge, isCompactWidth && s.forecastBadgeCompact]}>
                      <TrendUp size={14} color={colors.accent.primary} />
                      <Text style={s.forecastBadgeText}>Live</Text>
                    </View>
                  </View>
                  {focusStrategy ? (
                    <ScalePressable
                      onPress={() => {
                        const riskLabel = strategyRiskLabel(focusStrategy.riskLevel);
                        trackAnalyticsEvent('strategy_opened', {
                          userId,
                          source: 'milestones_focus_strategy',
                          placement: 'focus_card',
                          strategyIndex: 0,
                          strategyCount: milestoneStrategies.length,
                          milestoneId: focusStrategy.milestoneId,
                          merchantName: focusStrategy.merchantName,
                          amount: focusStrategy.amountNeededThisWeek,
                          channel: focusStrategy.channel,
                          riskLevel: focusStrategy.riskLevel,
                          riskLabel,
                          atRiskCount,
                          watchCount,
                          onTrackCount,
                        });
                        router.push(buildStrategyMerchantSearchRoute(focusStrategy) as never);
                      }}
                      style={[
                        s.focusStrategyCard,
                        (focusStrategy.riskLevel === 'at_risk' || focusStrategy.riskLevel === 'expired') && s.focusStrategyCardRisk,
                      ]}
                      hapticStyle="medium"
                      accessibilityRole="button"
                      accessibilityLabel={`Open focus strategy for ${focusStrategy.cardName}`}
                    >
                      <View style={s.focusStrategyHeader}>
                        <Text style={s.focusStrategyEyebrow}>This week focus · Priority 1</Text>
                        <View
                          style={[
                            s.focusStrategyRiskPill,
                            (focusStrategy.riskLevel === 'at_risk' || focusStrategy.riskLevel === 'expired')
                              ? { backgroundColor: `${colors.status.danger}14`, borderColor: `${colors.status.danger}32` }
                              : { backgroundColor: `${colors.status.warning}14`, borderColor: `${colors.status.warning}32` },
                          ]}
                        >
                          <Text
                            style={[
                              s.focusStrategyRiskText,
                              {
                                color:
                                  focusStrategy.riskLevel === 'at_risk' || focusStrategy.riskLevel === 'expired'
                                    ? colors.status.danger
                                    : colors.status.warning,
                              },
                            ]}
                          >
                            {strategyRiskLabel(focusStrategy.riskLevel)}
                          </Text>
                        </View>
                      </View>
                      <Text style={s.focusStrategyTitle}>{focusStrategy.cardName}</Text>
                      <Text style={s.focusStrategyBody}>
                        Spend ₹{focusStrategy.amountNeededThisWeek.toLocaleString('en-IN')} at {focusStrategy.merchantName} via {focusStrategy.channel.toUpperCase()}.
                      </Text>
                      <Text style={s.focusStrategyHint}>
                        {focusStrategy.amountNeededPerDay > 0
                          ? `Approx. ₹${focusStrategy.amountNeededPerDay.toLocaleString('en-IN')} per day until period end.`
                          : 'Single targeted spend can close this gap.'}
                      </Text>
                    </ScalePressable>
                  ) : (
                    <View style={s.focusStrategyEmpty}>
                      <Text style={s.focusStrategyEmptyTitle}>No urgent action right now</Text>
                      <Text style={s.focusStrategyEmptyBody}>
                        Keep logging spends and this panel will surface the next best milestone move automatically.
                      </Text>
                    </View>
                  )}
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={s.insightRail}
                  >
                    {forecastInsights.map((insight, insightIndex) =>
                      insight.kind === 'metric' ? (
                        <View
                          key={insight.key}
                          style={[
                            s.insightMetricCard,
                            insight.tone === 'risk' && s.insightMetricCardRisk,
                            insight.tone === 'watch' && s.insightMetricCardWatch,
                          ]}
                        >
                          <Text
                            style={[
                              s.insightMetricValue,
                              insight.tone === 'risk' && s.insightMetricValueRisk,
                              insight.tone === 'watch' && s.insightMetricValueWatch,
                            ]}
                          >
                            {insight.value}
                          </Text>
                          <Text style={s.insightMetricLabel}>{insight.label}</Text>
                        </View>
                      ) : (
                        <ScalePressable
                          key={insight.key}
                          onPress={() => {
                            const riskLabel = strategyRiskLabel(insight.item.riskLevel);
                            trackAnalyticsEvent('strategy_opened', {
                              userId,
                              source: 'milestones_insight_rail',
                              placement: 'insight_rail',
                              strategyIndex: insight.railRank,
                              strategyCount: milestoneStrategies.length,
                              milestoneId: insight.item.milestoneId,
                              merchantName: insight.item.merchantName,
                              amount: insight.item.amountNeededThisWeek,
                              channel: insight.item.channel,
                              riskLevel: insight.item.riskLevel,
                              riskLabel,
                              railSlotIndex: insightIndex,
                            });
                            router.push(buildStrategyMerchantSearchRoute(insight.item) as never);
                          }}
                          style={[
                            s.insightStrategyCard,
                            insight.tone === 'risk' && s.insightStrategyCardRisk,
                            insight.tone === 'watch' && s.insightStrategyCardWatch,
                          ]}
                          hapticStyle="light"
                          accessibilityRole="button"
                          accessibilityLabel={`Open strategy for ${insight.title}`}
                        >
                          <View style={s.insightStrategyHeader}>
                            <Text style={s.insightStrategyTitle} numberOfLines={1}>{insight.title}</Text>
                            <View style={[
                              s.insightRiskLabel,
                              insight.tone === 'risk'
                                ? { backgroundColor: `${colors.status.danger}14`, borderColor: `${colors.status.danger}30` }
                                : { backgroundColor: `${colors.status.warning}14`, borderColor: `${colors.status.warning}30` },
                            ]}>
                              <Text style={[
                                s.insightRiskLabelText,
                                { color: insight.tone === 'risk' ? colors.status.danger : colors.status.warning },
                              ]}>
                                {strategyRiskLabel(insight.item.riskLevel)}
                              </Text>
                            </View>
                          </View>
                          <Text style={s.insightStrategySubtitle} numberOfLines={1}>{insight.subtitle}</Text>
                          <Text style={s.insightStrategyMeta} numberOfLines={1}>
                            {insight.meta} · Priority {insight.railRank + 1}
                          </Text>
                        </ScalePressable>
                      )
                    )}
                  </ScrollView>
                </View>
                <Text style={s.sectionTitle}>ACTIVE</Text>
                {userCards.map((userCard, cardIdx) => {
                  const cardMilestones = milestonesByCard[userCard.id];
                  if (!cardMilestones || cardMilestones.length === 0) return null;
                  const color = ACCENT[cardIdx % ACCENT.length];
                  return (
                    <View key={userCard.id} style={{ marginBottom: 20 }}>
                      <Text style={[s.cardName, { color }]}>{userCard.displayName}</Text>
                      <CardYearRow
                        userCardId={userCard.id}
                        cardName={userCard.displayName}
                        anniversary={cardYears?.get(userCard.id)}
                        onEditing={revealForTyping}
                      />
                      {cardMilestones.map((milestone, index) => (
                        <Animated.View
                          key={milestone.id}
                          style={[
                            s.milestoneCard,
                            { borderLeftColor: color, borderLeftWidth: 3 },
                            milestone.isAchieved && s.milestoneCardAchieved,
                          ]}
                          entering={LIST_ITEM_ENTER.delay(withMotionStagger(index, 50, reducedMotion))}
                          layout={layoutTransition}
                        >
                          <View style={s.milestoneCardHeader}>
                            <View style={s.milestoneHeaderBadges}>
                              {milestone.isAchieved ? (
                                <View style={s.achievedBadge}>
                                  <CheckCircle size={12} color={colors.accent.success} />
                                  <Text style={s.achievedText}>Achieved</Text>
                                </View>
                              ) : null}
                              <View style={s.updatedBadge}>
                                <Text style={s.updatedBadgeText}>{getLastUpdatedLabel(milestone.lastUpdated)}</Text>
                              </View>
                            </View>
                            <ScalePressable
                              onPress={() => (editingId === milestone.id ? (setEditingId(null), setProgressValue('')) : handleStartEdit(milestone))}
                              style={s.editIconBtn}
                              hapticStyle="light"
                              accessibilityRole="button"
                              accessibilityLabel={editingId === milestone.id ? 'Close progress editor' : 'Edit milestone progress'}
                            >
                              <PencilSimpleLine size={16} color={colors.accent.primary} />
                            </ScalePressable>
                          </View>
                          <MilestoneProgressBar
                            current={milestone.currentValue}
                            threshold={milestone.thresholdValue}
                            label={milestone.description}
                            bonusDescription={getMilestoneBonusLabel(milestone.bonusType, milestone.bonusValue)}
                            periodEnd={milestone.periodUnknown ? undefined : milestone.periodEnd}
                          />
                          {editingId === milestone.id ? (
                            <View ref={editorRef} onLayout={() => reveal(editorRef.current)} style={s.editorPanel}>
                              <TextInput
                                value={progressValue}
                                onChangeText={setProgressValue}
                                onFocus={() => revealForTyping(editorRef.current)}
                                keyboardType="numeric"
                                placeholder="Enter current amount"
                                placeholderTextColor={colors.text.muted}
                                style={s.progressInput}
                              />
                              <View style={s.quickIncrementRow}>
                                {[500, 1000, 5000].map((amount) => (
                                  <ScalePressable
                                    key={amount}
                                    onPress={() => applyQuickIncrement(amount)}
                                    style={s.quickIncrementBtn}
                                    hapticStyle="light"
                                  >
                                    <Text style={s.quickIncrementText}>+₹{amount.toLocaleString('en-IN')}</Text>
                                  </ScalePressable>
                                ))}
                              </View>
                              <View style={s.editorActionsRow}>
                                <ScalePressable
                                  onPress={() => handleUpdateProgress(milestone.id)}
                                  style={[s.actionBtn, s.actionBtnPrimary]}
                                  hapticStyle="medium"
                                >
                                  <Text style={s.actionBtnText}>Save</Text>
                                </ScalePressable>
                                <ScalePressable
                                  onPress={() => { setEditingId(null); setProgressValue(''); }}
                                  style={[s.actionBtn, s.actionBtnNeutral]}
                                  hapticStyle="light"
                                >
                                  <Text style={s.actionBtnTextNeutral}>Cancel</Text>
                                </ScalePressable>
                              </View>
                            </View>
                          ) : null}
                        </Animated.View>
                      ))}
                    </View>
                  );
                })}
              </View>
            )}

            {/* Available Milestones */}
            {availableDefinitions.length > 0 && (
              <View>
                <Text style={s.sectionTitle}>AVAILABLE</Text>
                {userCards.map((userCard, cardIdx) => {
                  const cardDefinitions = availableByCard[userCard.cardDbId!];
                  if (!cardDefinitions || cardDefinitions.length === 0) return null;
                  const color = ACCENT[(cardIdx + 2) % ACCENT.length];
                  return (
                    <View key={userCard.id} style={{ marginBottom: 20 }}>
                      <Text style={[s.cardName, { color }]}>{userCard.displayName}</Text>
                      {cardDefinitions.map((def) => (
                        <Animated.View key={def.id} style={s.availableCard} layout={layoutTransition}>
                          <Text style={s.defDesc}>{def.description}</Text>
                          <Text style={s.defMeta}>
                            {getAvailableMilestoneMeta(def.threshold, def.bonusType, def.bonusValue)}
                          </Text>
                          <Animated.View layout={layoutTransition}>
                            {activatingMilestoneId === def.id || recentlyTrackedMilestoneId === def.id ? (
                              <Animated.View
                                entering={FadeInDown
                                  .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.state)
                                  .easing(MOTION_LANGUAGE.easings.standard)}
                                exiting={FadeOutUp
                                  .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.state)
                                  .easing(MOTION_LANGUAGE.easings.standard)}
                                style={s.trackingPill}
                              >
                                <CheckCircle size={14} color={colors.text.inverse} />
                                <Text style={s.trackingPillText}>
                                  {activatingMilestoneId === def.id ? 'Tracking...' : 'Tracking'}
                                </Text>
                              </Animated.View>
                            ) : (
                              <Animated.View
                                entering={FadeInDown
                                  .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.state)
                                  .easing(MOTION_LANGUAGE.easings.standard)}
                                exiting={FadeOutUp
                                  .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.state)
                                  .easing(MOTION_LANGUAGE.easings.standard)}
                              >
                                <ScalePressable
                                  onPress={() => handleActivate(userCard.id, def.id)}
                                  disabled={activateMutation.isPending}
                                  hapticStyle="medium"
                                  style={s.trackBtn}
                                >
                                  <Lightning size={14} color={colors.text.inverse} />
                                  <Text style={s.trackBtnText}>
                                    {activateMutation.isPending ? 'Activating...' : 'Track'}
                                  </Text>
                                </ScalePressable>
                              </Animated.View>
                            )}
                          </Animated.View>
                        </Animated.View>
                      ))}
                    </View>
                  );
                })}
              </View>
            )}

            {milestones.length > 0 && availableDefinitions.length === 0 && (
              <Text style={{ color: colors.text.secondary, textAlign: 'center', marginTop: 16, fontSize: 13 }}>
                All available milestones are already tracked.
              </Text>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(c: ThemeColors, isLight: boolean) {
  const pageBg = isLight ? c.bg.secondary : c.bg.primary;
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: pageBg },
    header: { paddingTop: 16, paddingBottom: 16, paddingHorizontal: 20, backgroundColor: pageBg },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    title: { fontSize: 28, fontFamily: 'Satoshi-Black', color: c.text.primary, letterSpacing: -0.4 },
    iconCircle: {
      width: 44, height: 44, borderRadius: 16,
      backgroundColor: isLight ? `${c.accent.primary}12` : `${c.accent.primary}20`,
      alignItems: 'center', justifyContent: 'center',
      borderWidth: 1,
      borderColor: c.border.subtle,
    },
    sectionTitle: {
      fontSize: 12, fontFamily: 'Satoshi-Bold', color: c.text.secondary,
      letterSpacing: 0.5, marginBottom: 14, textTransform: 'uppercase',
    },
    forecastCard: {
      backgroundColor: c.surface.card,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: c.border.default,
      padding: 16,
      marginBottom: 14,
      shadowColor: c.text.primary,
      shadowOpacity: isLight ? 0.05 : 0,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 10 },
      elevation: isLight ? 1 : 0,
    },
    forecastHeaderRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
    forecastHeaderRowCompact: { flexDirection: 'column', alignItems: 'flex-start', gap: 8 },
    forecastHeaderCopy: {
      flex: 1,
      minWidth: 0,
      paddingRight: 4,
    },
    forecastHeaderCopyCompact: { width: '100%', paddingRight: 0 },
    forecastTitle: { fontSize: 12, fontFamily: 'Satoshi-Bold', color: c.text.secondary, letterSpacing: 0.45, textTransform: 'uppercase' },
    forecastBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexShrink: 0,
      alignSelf: 'flex-start',
      maxWidth: '100%',
      minHeight: 26,
      borderRadius: 999,
      paddingHorizontal: 9,
      paddingVertical: 5,
      backgroundColor: `${c.accent.primary}12`,
      borderWidth: 1,
      borderColor: `${c.accent.primary}26`,
    },
    forecastBadgeCompact: { marginTop: 2 },
    forecastBadgeText: { fontSize: 11, fontFamily: 'Satoshi-Bold', color: c.accent.primary },
    forecastHint: { color: c.text.secondary, fontSize: 13, marginTop: 4, fontFamily: 'Satoshi-Regular', lineHeight: 18 },
    focusStrategyCard: {
      marginTop: 12,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: `${c.status.warning}34`,
      backgroundColor: `${c.status.warning}0C`,
      paddingHorizontal: 12,
      paddingVertical: 11,
    },
    focusStrategyCardRisk: {
      borderColor: `${c.status.danger}34`,
      backgroundColor: `${c.status.danger}0E`,
    },
    focusStrategyHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    focusStrategyEyebrow: {
      color: c.text.secondary,
      fontSize: 10,
      fontFamily: 'Satoshi-Bold',
      textTransform: 'uppercase',
      letterSpacing: 0.35,
    },
    focusStrategyRiskPill: {
      borderRadius: 999,
      borderWidth: 1,
      paddingHorizontal: 7,
      paddingVertical: 2,
    },
    focusStrategyRiskText: {
      fontSize: 10,
      fontFamily: 'Satoshi-Bold',
    },
    focusStrategyTitle: {
      marginTop: 8,
      color: c.text.primary,
      fontSize: 15,
      fontFamily: 'Satoshi-Bold',
    },
    focusStrategyBody: {
      marginTop: 4,
      color: c.text.secondary,
      fontSize: 12,
      fontFamily: 'Satoshi-Medium',
      lineHeight: 18,
    },
    focusStrategyHint: {
      marginTop: 5,
      color: c.text.muted,
      fontSize: 11,
      fontFamily: 'Satoshi-Regular',
    },
    focusStrategyEmpty: {
      marginTop: 12,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.bg.elevated,
      paddingHorizontal: 12,
      paddingVertical: 11,
    },
    focusStrategyEmptyTitle: {
      color: c.text.primary,
      fontSize: 13,
      fontFamily: 'Satoshi-Bold',
    },
    focusStrategyEmptyBody: {
      marginTop: 4,
      color: c.text.secondary,
      fontSize: 12,
      fontFamily: 'Satoshi-Regular',
      lineHeight: 17,
    },
    insightRail: { gap: 10, paddingTop: 12, paddingBottom: 2, paddingRight: 6 },
    insightMetricCard: {
      width: 102,
      borderRadius: 18,
      backgroundColor: c.bg.elevated,
      borderWidth: 1,
      borderColor: c.border.default,
      paddingVertical: 14,
      alignItems: 'center',
    },
    insightMetricCardWatch: {
      backgroundColor: `${c.status.warning}14`,
      borderColor: `${c.status.warning}36`,
    },
    insightMetricCardRisk: {
      backgroundColor: `${c.status.danger}12`,
      borderColor: `${c.status.danger}34`,
    },
    insightMetricValue: { color: c.text.primary, fontSize: 22, fontFamily: 'Satoshi-Black' },
    insightMetricValueWatch: { color: c.status.warning },
    insightMetricValueRisk: { color: c.status.danger },
    insightMetricLabel: { color: c.text.secondary, fontSize: 11, marginTop: 4, fontFamily: 'Satoshi-Medium' },
    insightStrategyCard: {
      width: 210,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.bg.elevated,
      paddingHorizontal: 12,
      paddingVertical: 11,
    },
    insightStrategyCardRisk: {
      borderColor: `${c.status.danger}34`,
      backgroundColor: `${c.status.danger}0E`,
    },
    insightStrategyCardWatch: {
      borderColor: `${c.status.warning}34`,
      backgroundColor: `${c.status.warning}0C`,
    },
    insightStrategyHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    insightStrategyTitle: { color: c.text.primary, fontSize: 13, fontFamily: 'Satoshi-Bold', flex: 1, minWidth: 0 },
    insightRiskLabel: {
      borderRadius: 999,
      borderWidth: 1,
      paddingHorizontal: 7,
      paddingVertical: 2,
    },
    insightRiskLabelText: {
      fontSize: 10,
      fontFamily: 'Satoshi-Bold',
    },
    insightStrategySubtitle: { color: c.text.primary, fontSize: 12, fontFamily: 'Satoshi-Medium', marginTop: 4 },
    insightStrategyMeta: { color: c.text.secondary, fontSize: 11, fontFamily: 'Satoshi-Regular', marginTop: 4 },
    cardName: { fontSize: 16, fontFamily: 'Satoshi-Bold', marginBottom: 10, letterSpacing: -0.15 },
    milestoneCard: {
      backgroundColor: c.surface.card,
      borderRadius: 24,
      padding: 16,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: c.border.subtle,
      shadowColor: c.text.primary,
      shadowOpacity: isLight ? 0.045 : 0,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 8 },
      elevation: isLight ? 1 : 0,
    },
    milestoneCardAchieved: {
      opacity: 0.7,
    },
    milestoneCardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 10,
    },
    milestoneHeaderBadges: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
    },
    achievedBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 4,
      backgroundColor: `${c.status.success}16`,
      borderWidth: 1,
      borderColor: `${c.status.success}36`,
    },
    achievedText: { fontSize: 11, fontFamily: 'Satoshi-Bold', color: c.status.success },
    updatedBadge: {
      borderRadius: 999,
      backgroundColor: c.bg.secondary,
      borderWidth: 1,
      borderColor: c.border.default,
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    updatedBadgeText: { fontSize: 11, fontFamily: 'Satoshi-Bold', color: c.text.secondary },
    editIconBtn: {
      width: 34,
      height: 34,
      borderRadius: 12,
      backgroundColor: `${c.accent.primary}12`,
      borderWidth: 1,
      borderColor: `${c.accent.primary}24`,
      alignItems: 'center',
      justifyContent: 'center',
    },
    editorPanel: { marginTop: 10, gap: 8 },
    progressInput: {
      backgroundColor: c.bg.elevated,
      color: c.text.primary,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border.default,
      fontSize: 15,
      fontFamily: 'Satoshi-Medium',
    },
    actionBtn: { flex: 1, paddingVertical: 10, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    actionBtnPrimary: { backgroundColor: c.accent.primary },
    actionBtnNeutral: { backgroundColor: c.bg.secondary, borderWidth: 1, borderColor: c.border.default },
    actionBtnText: { fontSize: 13, fontFamily: 'Satoshi-Bold', color: c.text.inverse },
    actionBtnTextNeutral: { fontSize: 13, fontFamily: 'Satoshi-Bold', color: c.text.primary },
    editorActionsRow: { flexDirection: 'row', gap: 8 },
    quickIncrementRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    quickIncrementBtn: {
      backgroundColor: c.bg.elevated,
      borderWidth: 1,
      borderColor: c.border.default,
      borderRadius: 999,
      paddingVertical: 7,
      paddingHorizontal: 10,
    },
    quickIncrementText: { fontSize: 12, color: c.text.primary, fontFamily: 'Satoshi-Bold' },
    availableCard: {
      backgroundColor: c.surface.card,
      borderRadius: 24,
      padding: 16,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: c.border.subtle,
    },
    defDesc: { fontSize: 14, fontFamily: 'Satoshi-Bold', color: c.text.primary, marginBottom: 6, lineHeight: 18 },
    defMeta: { fontSize: 12, color: c.text.secondary, marginBottom: 12, fontFamily: 'Satoshi-Regular', lineHeight: 17 },
    trackBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 10,
      borderRadius: 12,
      backgroundColor: c.accent.primary,
      borderWidth: 1,
      borderColor: c.accent.primary,
    },
    trackBtnText: { fontSize: 14, fontFamily: 'Satoshi-Bold', color: c.text.inverse },
    trackingPill: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: c.accent.success,
      borderRadius: 12,
      paddingVertical: 10,
    },
    trackingPillText: { fontSize: 14, fontFamily: 'Satoshi-Bold', color: c.text.inverse },
    emptyState: { alignItems: 'center', paddingVertical: 48 },
    emptyTitle: { fontSize: 20, fontFamily: 'Satoshi-Black', color: c.text.primary, marginTop: 16, letterSpacing: -0.2 },
    emptySubtitle: { fontSize: 14, color: c.text.secondary, marginTop: 6, textAlign: 'center', lineHeight: 20, paddingHorizontal: 8, fontFamily: 'Satoshi-Regular' },
    emptyCta: {
      marginTop: 16,
      backgroundColor: c.accent.primary,
      borderRadius: 14,
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
    emptyCtaText: { color: c.text.inverse, fontSize: 13, fontFamily: 'Satoshi-Bold' },
    emptyCtaGhost: {
      marginTop: 12,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.bg.elevated,
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
    emptyCtaGhostText: { color: c.text.secondary, fontSize: 12, fontFamily: 'Satoshi-Bold' },
  });
}
