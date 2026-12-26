import { useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeInDown,
  FadeOutUp,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { ArrowRight, CaretDown, CaretUp, Sparkle } from 'phosphor-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MilestoneProgressBar } from './MilestoneProgressBar';
import { BottomSheet, CountUpMetric } from '@/ui/components/motion';
import type { CardRecommendation } from '@/recommendation/types';
import { METALLIC_PLATINUM, PRIMARY_ACTION_GRADIENT, SURFACE_SHEEN } from '@/ui/design-system/gradients';
import { useColors } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion } from '@/ui/motion/reducedMotion';
import { triggerMotionHaptic } from '@/ui/motion/haptics';

interface RecommendationCardProps {
  recommendation: CardRecommendation;
  variant: 'hero' | 'compact';
  displayMode?: 'cash' | 'points';
  onOpenDetails?: (input: {
    variant: 'hero' | 'compact';
    cardDbId: number;
    cardName: string;
    confidenceBand: CardRecommendation['confidence']['band'];
    confidenceScore: number;
    ruleSource: CardRecommendation['explainability']['ruleSource'];
  }) => void;
  onSectionToggle?: (input: {
    variant: 'hero' | 'compact';
    cardDbId: number;
    cardName: string;
    section: 'breakdown' | 'details';
    expanded: boolean;
  }) => void;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const networkStyles: Record<string, { bg: string; tint: string }> = {
  visa: { bg: '#EAF1FF', tint: '#366FEA' },
  mastercard: { bg: '#FFF0E7', tint: '#E86821' },
  rupay: { bg: '#EAFBF2', tint: '#1F9C60' },
  amex: { bg: '#F0EDFF', tint: '#6E54E8' },
};

const ruleSourceLabels: Record<CardRecommendation['explainability']['ruleSource'], string> = {
  merchant_matrix: 'Merchant-specific rule',
  db_category_channel: 'Category + channel rule',
  db_category: 'Category rule',
  db_base: 'Base rule fallback',
  custom_fallback: 'Rate you saved',
  issuer_terms: 'Published bank terms',
};

const assumptionLabels: Record<string, string> = {
  matrix_rule_match: 'Exact merchant matrix rule matched',
  category_channel_match: 'Category and payment channel matched',
  category_match_without_channel_constraint: 'Category matched (channel-agnostic)',
  mcc_accelerator_match: 'MCC-specific accelerator rule matched',
  base_rule_fallback: 'Used base rule because no category rule matched',
  user_custom_fallback: 'Used the rate you saved',
  issuer_terms_match: 'Rate comes from the bank\'s published terms',
  merchant_type_inferred: 'Assumes how the bank classifies this merchant',
  point_value_assumed: 'Assumes ₹1 per point; the bank does not publish a value',
  issuer_excludes_spend: 'The bank gives no reward on this kind of spend',
  remainder_carries_forward: 'Counts the leftover the bank adds to your next purchase',
  issuer_cap_reached: 'Part of this spend is over a reward cap',
  calendar_period_assumed: 'Cap tracked by calendar month, not your statement date',
  cap_usage_unknown: 'Cap usage is not known yet',
  issuer_terms_unverified: 'Rate not confirmed with the bank',
};

const confidenceReasonLabels: Record<string, string> = {
  merchant_matrix_rule: 'Merchant-specific reward mapping matched',
  category_channel_rule: 'Category + channel rule matched',
  category_rule: 'Category reward rule matched',
  base_rule_fallback: 'Base fallback rule used',
  custom_rule_fallback: 'Manual reward fallback used',
  low_data_volume: 'Limited data available for this merchant',
  cap_uncertainty: 'Cap usage uncertainty affects confidence',
  promo_detected: 'Limited-time promo boost detected',
  promo_overlap: 'Promo overlap increases confidence variance',
};

function toFiniteNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function formatPromoExpiryLabel(expiresAt: string | null | undefined): string | null {
  if (!expiresAt) return null;
  const parsed = new Date(expiresAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function readableAssumption(value: string): string {
  if (assumptionLabels[value]) return assumptionLabels[value];
  if (value.startsWith('card:')) return `Card reference: ${value.replace('card:', '')}`;
  if (value.startsWith('merchant:')) return `Merchant key: ${value.replace('merchant:', '')}`;
  if (value.startsWith('ruleId:')) return `Rule id: ${value.replace('ruleId:', '')}`;
  return value.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

function readableConfidenceReason(value: string): string {
  if (confidenceReasonLabels[value]) return confidenceReasonLabels[value];
  if (value.startsWith('rule:')) return `Rule signal: ${value.replace('rule:', '')}`;
  if (value.startsWith('category:')) return `Category signal: ${value.replace('category:', '').replace(/_/g, ' ')}`;
  return value.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

function confidenceActionGuidance(
  band: CardRecommendation['confidence']['band']
): string {
  if (band === 'high') {
    return 'Safe to log this card directly unless your issuer statement shows unusual exclusions.';
  }
  if (band === 'medium') {
    return 'Compare with one alternate card before logging the transaction.';
  }
  return 'Review parser inbox or compare alternatives before committing this recommendation.';
}

export default function RecommendationCard({
  recommendation,
  variant,
  displayMode = 'cash',
  onOpenDetails,
  onSectionToggle,
}: RecommendationCardProps) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [expandedSection, setExpandedSection] = useState<'breakdown' | 'details' | null>('breakdown');
  const reducedMotion = useReducedMotion();
  const elevateProgress = useSharedValue(0);
  const stateLayoutTransition = LinearTransition
    .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.state)
    .easing(MOTION_LANGUAGE.easings.standard);

  const { cardName, issuer, network, reward, explanation, expandedDetail, confidence, explainability } = recommendation;

  const safeEffectiveRate = toFiniteNumber(reward?.effectiveRate, 0);
  const safeBaseRate = toFiniteNumber(reward?.baseRate, 0);
  const safeCategoryRate = reward?.categoryRate === null ? null : toFiniteNumber(reward?.categoryRate, 0);
  const safeCashValue = toFiniteNumber(reward?.cashValue, 0);
  const safeNativeReward = toFiniteNumber(reward?.nativeReward, 0);
  const safeMilestoneProximity = toFiniteNumber(reward?.milestoneProximity, 0);
  const safeMilestoneProgressPct = toFiniteNumber(reward?.milestoneProgressPct, 0);
  const safeMilestoneRemaining = toFiniteNumber(reward?.milestoneRemaining, 0);
  const safeMilestoneBonusValue = toFiniteNumber(reward?.milestoneBonusValue, 0);
  const safeRewardType = reward?.rewardType || 'cashback';
  const safeNetwork = network || 'Visa';
  const safeCardName = cardName || 'Card';
  const safeIssuer = issuer || 'Unknown issuer';

  const ratePercentText = `${(safeEffectiveRate * 100).toFixed(1)}% Value Back`;
  const boostRate = Math.max(
    0,
    safeEffectiveRate - (safeCategoryRate && safeCategoryRate > 0 ? safeBaseRate : safeBaseRate)
  );

  const rewardDisplay = useMemo(() => {
    if (safeRewardType === 'cashback') {
      return {
        rate: `${pct(safeEffectiveRate)} cashback`,
        value: `₹${Math.round(safeCashValue).toFixed(0)}`,
      };
    }
    return {
      rate: `${safeNativeReward.toFixed(0)} ${safeRewardType}`,
      value: `₹${Math.round(safeCashValue).toFixed(0)} value`,
    };
  }, [safeCashValue, safeEffectiveRate, safeNativeReward, safeRewardType]);

  const compactMetricText = useMemo(() => {
    if (displayMode === 'points' && safeRewardType !== 'cashback') {
      return `${safeNativeReward.toFixed(0)} ${safeRewardType}`;
    }
    return pct(safeEffectiveRate);
  }, [displayMode, safeEffectiveRate, safeNativeReward, safeRewardType]);

  const capStatus = useMemo(() => {
    const isAtCap = Boolean(reward?.isAtCap);
    const isNearCap = Boolean(reward?.isNearCap);
    const currentCapUsage = reward?.currentCapUsage === null ? null : toFiniteNumber(reward?.currentCapUsage, 0);
    const capAmount = reward?.capAmount === null ? null : toFiniteNumber(reward?.capAmount, 0);
    const capType = reward?.capType || null;
    if (isAtCap) return { text: `At ${capType || 'cap'}`, color: colors.status.danger };
    if (isNearCap && currentCapUsage !== null && capAmount !== null) {
      return {
        text: `₹${currentCapUsage.toFixed(0)}/₹${capAmount.toFixed(0)} ${capType || 'cap'}`,
        color: colors.status.warning,
      };
    }
    return null;
  }, [colors.status.danger, colors.status.warning, reward]);

  const promoStatus = useMemo(() => {
    const promoBoostRate = reward?.promoBoostRate === null ? null : toFiniteNumber(reward?.promoBoostRate, 0);
    if (promoBoostRate === null || promoBoostRate <= 0) return null;
    const expiry = formatPromoExpiryLabel(reward?.promoExpiresAt);
    return {
      text: expiry ? `Promo +${pct(promoBoostRate)} until ${expiry}` : `Promo +${pct(promoBoostRate)} active`,
      color: colors.accent.selection,
    };
  }, [colors.accent.selection, reward]);

  const animatedCardStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + elevateProgress.value * (variant === 'hero' ? 0.018 : 0.012) }],
    opacity: 1 - elevateProgress.value * 0.03,
  }));

  const openDetails = () => {
    triggerMotionHaptic('selection');
    elevateProgress.value = withTiming(1, {
      duration: reducedMotion ? 0 : MOTION_LANGUAGE.durations.enter,
      easing: MOTION_LANGUAGE.easings.emphasis,
    });
    onOpenDetails?.({
      variant,
      cardDbId: recommendation.cardDbId,
      cardName: safeCardName,
      confidenceBand: confidence.band,
      confidenceScore: confidence.score,
      ruleSource: explainability.ruleSource,
    });
    setIsSheetOpen(true);
  };

  const closeDetails = () => {
    setIsSheetOpen(false);
    elevateProgress.value = withTiming(0, {
      duration: reducedMotion ? 0 : MOTION_LANGUAGE.durations.state,
      easing: MOTION_LANGUAGE.easings.standard,
    });
  };

  const isHero = variant === 'hero';
  const networkStyle = networkStyles[safeNetwork.toLowerCase()] || { bg: '#F2F4F8', tint: '#667085' };
  const confidenceLabel = `${confidence.band.charAt(0).toUpperCase() + confidence.band.slice(1)} confidence \u00B7 ${(confidence.score * 100).toFixed(0)}%`;
  const confidenceTone =
    confidence.band === 'high'
      ? colors.status.success
      : confidence.band === 'medium'
        ? colors.status.warning
        : colors.status.danger;
  const explainabilitySource = ruleSourceLabels[explainability.ruleSource];
  const assumptions = explainability.assumptions.map(readableAssumption);
  const sourceVersion = explainability.ruleProvenance?.sourceVersion || explainability.ruleFingerprint || null;
  const sourceId = explainability.ruleProvenance?.sourceId || null;
  const confidenceAction = confidenceActionGuidance(confidence.band);

  const whyRows = [
    { label: 'Base reward', value: pct(safeBaseRate) },
    boostRate > 0
      ? { label: 'Category / channel boost', value: `+${pct(boostRate)}` }
      : null,
    (reward?.promoBoostRate ?? 0) > 0
      ? { label: 'Promo boost', value: `+${pct(toFiniteNumber(reward?.promoBoostRate, 0))}` }
      : null,
    safeMilestoneBonusValue > 0
      ? { label: 'Milestone bonus value', value: `₹${Math.round(safeMilestoneBonusValue)}` }
      : null,
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <>
      <AnimatedPressable
        onPress={openDetails}
        style={[
          styles.cardBase,
          isHero ? styles.heroCard : styles.compactCard,
          isHero ? styles.heroShadow : styles.compactShadow,
          animatedCardStyle,
        ]}
        accessibilityRole="button"
        accessibilityLabel={`Open details for ${safeCardName}`}
      >
        {isHero ? (
          <>
            <View style={styles.heroTopRow}>
              <Text style={styles.heroEyebrow}>
                {explainability.assumptions.includes('issuer_excludes_spend') ? 'No reward here' : 'Optimal choice'}
              </Text>
              <View style={styles.heroBadgeWrap}>
                <Text style={styles.heroBadgeText}>{ratePercentText}</Text>
              </View>
            </View>

            <Text style={styles.heroTitle}>{safeCardName}</Text>
            <Text style={styles.heroIssuer}>{safeIssuer}</Text>
            <View style={styles.signalRow}>
              <View style={[styles.signalPill, { borderColor: confidenceTone + '3D', backgroundColor: confidenceTone + '12' }]}>
                <Text style={[styles.signalPillText, { color: confidenceTone }]}>{confidenceLabel}</Text>
              </View>
              <View style={styles.signalPill}>
                <Text style={styles.signalPillText}>{explainabilitySource}</Text>
              </View>
            </View>

            <View style={styles.whyCard}>
              <View style={styles.whyCardHeader}>
                <Sparkle size={14} color={colors.accent.warning} />
                <Text style={styles.whyCardHeaderText}>Why this card?</Text>
              </View>
              {whyRows.map((row, idx) => (
                <View
                  key={`${row.label}-${idx}`}
                  style={[styles.whyRowData, idx > 0 && styles.whyRowDivider]}
                >
                  <Text style={styles.whyRowLabel}>{row.label}</Text>
                  <Text style={[styles.whyRowValue, idx > 0 && row.value.startsWith('+') ? { color: colors.accent.selection } : null]}>
                    {row.value}
                  </Text>
                </View>
              ))}
              {capStatus ? (
                <View style={[styles.capInlinePill, { backgroundColor: capStatus.color + '12', borderColor: capStatus.color + '33' }]}>
                  <Text style={[styles.capInlinePillText, { color: capStatus.color }]}>{capStatus.text}</Text>
                </View>
              ) : null}
              {promoStatus ? (
                <View style={[styles.capInlinePill, { backgroundColor: promoStatus.color + '12', borderColor: promoStatus.color + '33' }]}>
                  <Text style={[styles.capInlinePillText, { color: promoStatus.color }]}>{promoStatus.text}</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.heroFooterRow}>
              <View>
                <Text style={styles.heroFooterLabel}>Est. Savings</Text>
                {displayMode === 'points' && safeRewardType !== 'cashback' ? (
                  <Text style={styles.heroFooterValue}>
                    {safeNativeReward.toFixed(0)} {safeRewardType}
                  </Text>
                ) : (
                  <CountUpMetric
                    toValue={safeCashValue}
                    durationMs={280}
                    enabled
                    style={styles.heroFooterValue}
                    formatter={(value) => `₹${Math.round(value).toFixed(0)}`}
                  />
                )}
              </View>
              <LinearGradient
                colors={PRIMARY_ACTION_GRADIENT.colors}
                locations={PRIMARY_ACTION_GRADIENT.locations}
                start={PRIMARY_ACTION_GRADIENT.start}
                end={PRIMARY_ACTION_GRADIENT.end}
                style={styles.useCardCta}
              >
                <Text style={styles.useCardText}>Use Card</Text>
                <ArrowRight size={16} color={colors.text.inverse} />
              </LinearGradient>
            </View>

            <View style={styles.heroTapHint}>
              <Text style={styles.heroTapHintText}>Tap to open details</Text>
              <CaretDown size={14} color={colors.text.muted} />
            </View>

            {safeMilestoneProximity > 0 && reward.milestoneDescription ? (
              <View style={styles.milestonePanel}>
                <MilestoneProgressBar
                  current={
                    safeMilestoneProgressPct > 0 && safeMilestoneProgressPct < 100
                      ? (safeMilestoneProgressPct / (100 - safeMilestoneProgressPct)) * safeMilestoneRemaining
                      : 0
                  }
                  threshold={
                    safeMilestoneProgressPct > 0 && safeMilestoneProgressPct < 100
                      ? safeMilestoneRemaining +
                        (safeMilestoneProgressPct / (100 - safeMilestoneProgressPct)) * safeMilestoneRemaining
                      : safeMilestoneRemaining
                  }
                  label={reward.milestoneDescription}
                  bonusDescription={`₹${safeMilestoneBonusValue.toFixed(0)} bonus at completion`}
                />
              </View>
            ) : null}
          </>
        ) : (
          <View style={styles.compactRow}>
            <View style={[styles.compactIcon, { backgroundColor: networkStyle.bg }]}>
              <Text style={[styles.compactIconText, { color: networkStyle.tint }]}>
                {safeCardName.slice(0, 1).toUpperCase()}
              </Text>
            </View>

            <View style={styles.compactMain}>
              <Text style={styles.compactTitle} numberOfLines={1}>{safeCardName}</Text>
              <View style={styles.compactIssuerRow}>
                <Text style={styles.compactIssuer}>{safeIssuer}</Text>
                <View style={[styles.confidenceDot, { backgroundColor: confidenceTone }]} />
                <Text style={[styles.compactConfidenceLabel, { color: confidenceTone }]}>
                  {confidence.band.charAt(0).toUpperCase() + confidence.band.slice(1)}
                </Text>
              </View>
              <Text style={styles.compactExplainer} numberOfLines={1}>{explanation}</Text>
              <Text style={styles.compactRuleSource} numberOfLines={1}>{explainabilitySource}</Text>
            </View>

            <View style={styles.compactMetrics}>
              <Text style={styles.compactMetricValue}>{compactMetricText}</Text>
              <Text style={styles.compactMetricLabel}>
                {displayMode === 'points' && safeRewardType !== 'cashback' ? 'points' : 'Value back'}
              </Text>
              <CaretDown size={14} color={colors.text.muted} style={{ marginTop: 4 }} />
            </View>
          </View>
        )}

        <LinearGradient
          colors={isHero ? METALLIC_PLATINUM.colors : SURFACE_SHEEN.colors}
          locations={isHero ? METALLIC_PLATINUM.locations : SURFACE_SHEEN.locations}
          start={isHero ? METALLIC_PLATINUM.start : SURFACE_SHEEN.start}
          end={isHero ? METALLIC_PLATINUM.end : SURFACE_SHEEN.end}
          style={styles.overlayGradient}
          pointerEvents="none"
        />
      </AnimatedPressable>

      <BottomSheet open={isSheetOpen} onClose={closeDetails} title={safeCardName}>
        <Text style={styles.sheetSubtitle}>{safeIssuer} · {safeNetwork.toUpperCase()}</Text>

        <Pressable
          onPress={() =>
            setExpandedSection((prev) => {
              const next = prev === 'breakdown' ? null : 'breakdown';
              onSectionToggle?.({
                variant,
                cardDbId: recommendation.cardDbId,
                cardName: safeCardName,
                section: 'breakdown',
                expanded: next === 'breakdown',
              });
              return next;
            })
          }
          style={styles.sheetSectionHeader}
          accessibilityRole="button"
          accessibilityLabel="Toggle reward breakdown"
        >
          <Text style={styles.sheetSectionTitle}>Reward breakdown</Text>
          {expandedSection === 'breakdown'
            ? <CaretUp size={16} color={colors.text.secondary} />
            : <CaretDown size={16} color={colors.text.muted} />}
        </Pressable>
        {expandedSection === 'breakdown' && (
          <Animated.View
            style={styles.sheetSectionBody}
            entering={FadeInDown.duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter).easing(MOTION_LANGUAGE.easings.standard)}
            exiting={FadeOutUp.duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.state).easing(MOTION_LANGUAGE.easings.standard)}
            layout={stateLayoutTransition}
          >
            <Text style={styles.sheetBodyText}>Effective: {rewardDisplay.rate}</Text>
            <Text style={styles.sheetBodyText}>Estimated value: {rewardDisplay.value}</Text>
            <Text style={styles.sheetBodyText}>Base reward: {pct(safeBaseRate)}</Text>
            {safeCategoryRate !== null && safeCategoryRate > 0 ? (
              <Text style={styles.sheetBodyText}>Category rate: {pct(safeCategoryRate)}</Text>
            ) : null}
            {capStatus && <Text style={styles.sheetBodyText}>{capStatus.text}</Text>}
            {promoStatus && <Text style={styles.sheetBodyText}>{promoStatus.text}</Text>}
          </Animated.View>
        )}

        <Pressable
          onPress={() =>
            setExpandedSection((prev) => {
              const next = prev === 'details' ? null : 'details';
              onSectionToggle?.({
                variant,
                cardDbId: recommendation.cardDbId,
                cardName: safeCardName,
                section: 'details',
                expanded: next === 'details',
              });
              return next;
            })
          }
          style={styles.sheetSectionHeader}
          accessibilityRole="button"
          accessibilityLabel="Toggle recommendation reasoning"
        >
          <Text style={styles.sheetSectionTitle}>Reasoning</Text>
          {expandedSection === 'details'
            ? <CaretUp size={16} color={colors.text.secondary} />
            : <CaretDown size={16} color={colors.text.muted} />}
        </Pressable>
        {expandedSection === 'details' && (
          <Animated.View
            style={styles.sheetSectionBody}
            entering={FadeInDown.duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter).easing(MOTION_LANGUAGE.easings.standard)}
            exiting={FadeOutUp.duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.state).easing(MOTION_LANGUAGE.easings.standard)}
            layout={stateLayoutTransition}
          >
            <Text style={styles.sheetBodyText}>{expandedDetail}</Text>
            <Text style={styles.sheetBodyText}>Rule source: {explainabilitySource}</Text>
            <Text style={styles.sheetBodyText}>
              Matched: {explainability.matchedCategory} · {explainability.matchedChannel}
            </Text>
            <Text style={styles.sheetBodyText}>Confidence: {confidenceLabel}</Text>
            <Text style={styles.sheetBodyText}>Suggested action: {confidenceAction}</Text>
            {confidence.reasons.map((reason, index) => (
              <Text key={`${reason}-${index}`} style={styles.sheetBodyText}>- {readableConfidenceReason(reason)}</Text>
            ))}
            {assumptions.length > 0 ? (
              <>
                <Text style={styles.sheetSubLabel}>Assumptions</Text>
                <View style={styles.sheetAssumptionWrap}>
                  {assumptions.map((assumption, index) => (
                    <View key={`${assumption}-${index}`} style={styles.sheetAssumptionPill}>
                      <Text style={styles.sheetAssumptionText}>{assumption}</Text>
                    </View>
                  ))}
                </View>
              </>
            ) : null}
            {sourceId ? <Text style={styles.sheetBodyText}>Source id: {sourceId}</Text> : null}
            {sourceVersion ? <Text style={styles.sheetBodyCode}>Fingerprint: {sourceVersion}</Text> : null}
          </Animated.View>
        )}
      </BottomSheet>
    </>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    cardBase: {
      backgroundColor: c.surface.card,
      borderRadius: 20,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: c.border.default,
    },
    heroCard: {
      padding: 16,
      marginBottom: 14,
    },
    heroShadow: {
      ...Platform.select({
        android: { elevation: 4 },
        ios: {
          shadowColor: '#0A1020',
          shadowOpacity: 0.10,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 8 },
        },
      }),
    },
    compactCard: {
      paddingHorizontal: 14,
      paddingVertical: 12,
      marginBottom: 10,
      borderRadius: 18,
    },
    compactShadow: {
      ...Platform.select({
        android: { elevation: 1 },
        ios: {
          shadowColor: '#0A1020',
          shadowOpacity: 0.06,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
        },
      }),
    },
    heroTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 10,
      gap: 10,
    },
    heroEyebrow: {
      color: c.accent.primary,
      fontSize: 12,
      fontWeight: '700',
      letterSpacing: 0.2,
    },
    heroBadgeWrap: {
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.accent.success + '2B',
      backgroundColor: c.accent.success + '12',
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    heroBadgeText: {
      color: c.accent.success,
      fontSize: 11,
      fontWeight: '700',
    },
    heroTitle: {
      color: c.text.primary,
      fontWeight: '800',
      fontSize: 18,
      lineHeight: 24,
      marginBottom: 2,
    },
    heroIssuer: {
      color: c.text.secondary,
      fontSize: 13,
      marginBottom: 8,
    },
    signalRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 12,
    },
    signalPill: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.interactive.secondaryBg,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    signalPillText: {
      color: c.text.secondary,
      fontSize: 11,
      fontFamily: 'Satoshi-Bold',
    },
    whyCard: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.interactive.secondaryBg,
      padding: 12,
      marginBottom: 12,
    },
    whyCardHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 8,
    },
    whyCardHeaderText: {
      color: c.text.primary,
      fontSize: 13,
      fontWeight: '700',
    },
    whyRowData: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 6,
      gap: 10,
    },
    whyRowDivider: {
      borderTopWidth: 1,
      borderTopColor: c.border.default,
    },
    whyRowLabel: {
      color: c.text.secondary,
      fontSize: 12,
      flex: 1,
    },
    whyRowValue: {
      color: c.text.primary,
      fontSize: 12,
      fontWeight: '700',
    },
    capInlinePill: {
      marginTop: 8,
      alignSelf: 'flex-start',
      borderRadius: 999,
      borderWidth: 1,
      paddingHorizontal: 9,
      paddingVertical: 4,
    },
    capInlinePillText: {
      fontSize: 11,
      fontWeight: '700',
    },
    heroFooterRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      marginBottom: 10,
    },
    heroFooterLabel: {
      color: c.text.secondary,
      fontSize: 12,
      marginBottom: 2,
    },
    heroFooterValue: {
      color: c.text.primary,
      fontSize: 18,
      fontWeight: '800',
    },
    useCardCta: {
      minHeight: 44,
      borderRadius: 12,
      paddingHorizontal: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minWidth: 122,
    },
    useCardText: {
      color: '#FFFFFF',
      fontSize: 14,
      fontWeight: '700',
    },
    heroTapHint: {
      borderTopWidth: 1,
      borderTopColor: c.border.subtle,
      paddingTop: 10,
      marginTop: 2,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    heroTapHintText: {
      color: c.text.muted,
      fontSize: 12,
      fontWeight: '500',
    },
    milestonePanel: {
      marginTop: 12,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: c.border.subtle,
    },
    compactRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    compactIcon: {
      width: 38,
      height: 38,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: c.border.subtle,
    },
    compactIconText: {
      fontSize: 16,
      fontWeight: '800',
    },
    compactMain: {
      flex: 1,
      minWidth: 0,
    },
    compactTitle: {
      color: c.text.primary,
      fontSize: 14,
      fontWeight: '700',
    },
    compactIssuerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 2,
    },
    compactIssuer: {
      color: c.text.secondary,
      fontSize: 12,
    },
    confidenceDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    compactConfidenceLabel: {
      fontSize: 10,
      fontWeight: '600',
    },
    compactExplainer: {
      color: c.text.muted,
      fontSize: 11,
      marginTop: 4,
    },
    compactRuleSource: {
      color: c.text.secondary,
      fontSize: 10,
      marginTop: 3,
      fontFamily: 'Satoshi-Medium',
    },
    compactMetrics: {
      alignItems: 'flex-end',
      minWidth: 76,
    },
    compactMetricValue: {
      color: c.text.primary,
      fontSize: 14,
      fontWeight: '800',
    },
    compactMetricLabel: {
      color: c.text.secondary,
      fontSize: 11,
      marginTop: 2,
    },
    overlayGradient: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
    },
    sheetSubtitle: {
      color: c.text.muted,
      fontSize: 13,
      marginBottom: 10,
    },
    sheetSectionHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: c.border.subtle,
      minHeight: 48,
    },
    sheetSectionTitle: {
      color: c.text.primary,
      fontSize: 14,
      fontWeight: '700',
    },
    sheetSectionBody: {
      paddingVertical: 12,
      gap: 8,
    },
    sheetBodyText: {
      color: c.text.secondary,
      fontSize: 13,
      lineHeight: 20,
    },
    sheetSubLabel: {
      color: c.text.primary,
      fontSize: 12,
      fontFamily: 'Satoshi-Bold',
      marginTop: 6,
      marginBottom: 4,
    },
    sheetAssumptionWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      marginBottom: 4,
    },
    sheetAssumptionPill: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.interactive.secondaryBg,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    sheetAssumptionText: {
      color: c.text.secondary,
      fontSize: 11,
      fontFamily: 'Satoshi-Medium',
    },
    sheetBodyCode: {
      color: c.text.muted,
      fontSize: 11,
      lineHeight: 18,
      marginTop: 2,
    },
  });
}
