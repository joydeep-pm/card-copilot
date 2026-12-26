import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import * as Progress from 'react-native-progress';
import { getDaysRemaining } from '@/milestone/periods';
import { useReducedMotion, disableLargeMotion } from '@/ui/motion/reducedMotion';
import { useColors } from '@/ui/design-system/ThemeProvider';

interface MilestoneProgressBarProps {
  current: number;
  threshold: number;
  label: string;
  bonusDescription?: string;
  periodEnd?: Date;
}

/**
 * Reusable progress bar component for milestone tracking.
 * Strict reduce-motion mode disables large transition animations.
 */
export const MilestoneProgressBar = React.memo(function MilestoneProgressBar({
  current,
  threshold,
  label,
  bonusDescription,
  periodEnd,
}: MilestoneProgressBarProps) {
  const reducedMotion = useReducedMotion();
  const colors = useColors();
  const s = useMemo(() => createStyles(colors), [colors]);
  const safeCurrent = Number.isFinite(current) && current >= 0 ? current : 0;
  const safeThreshold = Number.isFinite(threshold) && threshold > 0 ? threshold : 0;
  const rawProgress = safeThreshold > 0 ? safeCurrent / safeThreshold : 0;
  const progress = Number.isFinite(rawProgress) ? Math.max(0, Math.min(rawProgress, 1)) : 0;
  const [animatedProgress, setAnimatedProgress] = useState(disableLargeMotion(reducedMotion) ? progress : 0);

  useEffect(() => {
    if (disableLargeMotion(reducedMotion)) {
      setAnimatedProgress(progress);
      return;
    }

    const timer = setTimeout(() => {
      setAnimatedProgress(progress);
    }, 40);

    return () => clearTimeout(timer);
  }, [progress, reducedMotion]);

  const percentage = Math.round(progress * 100);
  const remaining = Math.max(safeThreshold - safeCurrent, 0);

  let progressColor = colors.text.secondary;
  if (percentage >= 80) {
    progressColor = colors.status.success;
  } else if (percentage >= 50) {
    progressColor = colors.status.warning;
  }

  const formatCurrency = (value: number) => `₹${Math.max(0, value).toLocaleString('en-IN')}`;

  const daysLeft = periodEnd ? getDaysRemaining(periodEnd) : null;
  let periodLabel = '';
  if (daysLeft !== null) {
    if (daysLeft < 0) {
      periodLabel = 'Expired';
      progressColor = colors.status.danger;
    } else if (daysLeft === 0) {
      periodLabel = 'Last day';
      progressColor = colors.status.warning;
    } else if (daysLeft === 1) {
      periodLabel = '1d left';
    } else {
      periodLabel = `${daysLeft}d left`;
    }
  }

  const remainingLabel = safeThreshold === 0
    ? 'Set goal'
    : remaining > 0
      ? `${formatCurrency(remaining)} left`
      : 'Achieved';
  const progressTone = useMemo(
    () => ({
      ring: progressColor,
      ringBg: colors.border.subtle,
      // The neutral colour is rgba, which cannot take a hex opacity suffix.
      badgeBg: percentage >= 50 ? `${progressColor}12` : colors.bg.secondary,
      badgeBorder: percentage >= 50 ? `${progressColor}30` : colors.border.default,
      badgeText: progressColor,
    }),
    [colors.bg.secondary, colors.border.default, colors.border.subtle, percentage, progressColor]
  );

  return (
    <View style={s.container}>
      <Text style={s.label} numberOfLines={2}>{label}</Text>

      <View style={s.mainRow}>
        <View style={s.ringWrap}>
          <Progress.Circle
            progress={animatedProgress}
            size={72}
            thickness={7}
            color={progressTone.ring}
            unfilledColor={progressTone.ringBg}
            borderWidth={0}
            animated={!disableLargeMotion(reducedMotion)}
          />
          <View style={s.ringCenter}>
            <Text style={[s.ringPercent, { color: progressTone.ring }]}>{percentage}%</Text>
          </View>
        </View>

        <View style={s.metricsCol}>
          <View style={s.metricRow}>
            <Text style={s.metricLabel}>Done</Text>
            <Text style={s.metricValue}>{formatCurrency(safeCurrent)}</Text>
          </View>
          <View style={s.metricRow}>
            <Text style={s.metricLabel}>Goal</Text>
            <Text style={s.metricValue}>{safeThreshold > 0 ? formatCurrency(safeThreshold) : '—'}</Text>
          </View>
          <View style={s.badgesRow}>
            <View style={[s.badge, { backgroundColor: progressTone.badgeBg, borderColor: progressTone.badgeBorder }]}>
              <Text style={[s.badgeText, { color: progressTone.badgeText }]}>{remainingLabel}</Text>
            </View>
            {periodLabel ? (
              <View style={[s.badge, s.badgeNeutral]}>
                <Text style={s.badgeNeutralText}>{periodLabel}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </View>

      {bonusDescription ? (
        <Text style={s.secondaryText} numberOfLines={2}>{bonusDescription}</Text>
      ) : null}
    </View>
  );
});

function createStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    container: {
      gap: 10,
    },
    label: {
      fontSize: 14,
      fontFamily: 'Satoshi-Bold',
      color: colors.text.primary,
      lineHeight: 18,
      letterSpacing: -0.1,
    },
    mainRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
    },
    ringWrap: {
      width: 72,
      height: 72,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ringCenter: {
      position: 'absolute',
      alignItems: 'center',
      justifyContent: 'center',
    },
    ringPercent: {
      fontSize: 14,
      fontFamily: 'Satoshi-Black',
      color: colors.text.primary,
      letterSpacing: -0.2,
    },
    metricsCol: {
      flex: 1,
      gap: 6,
    },
    metricRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    metricLabel: {
      fontSize: 12,
      color: colors.text.muted,
      fontFamily: 'Satoshi-Regular',
    },
    metricValue: {
      fontSize: 12,
      color: colors.text.primary,
      fontFamily: 'Satoshi-Bold',
    },
    badgesRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      marginTop: 2,
    },
    badge: {
      borderRadius: 999,
      borderWidth: 1,
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    badgeText: {
      fontSize: 11,
      fontFamily: 'Satoshi-Bold',
    },
    badgeNeutral: {
      backgroundColor: colors.bg.secondary,
      borderColor: colors.border.default,
    },
    badgeNeutralText: {
      fontSize: 11,
      color: colors.text.secondary,
      fontFamily: 'Satoshi-Bold',
    },
    secondaryText: {
      fontSize: 12,
      color: colors.text.secondary,
      fontFamily: 'Satoshi-Regular',
      lineHeight: 17,
    },
  });
}
