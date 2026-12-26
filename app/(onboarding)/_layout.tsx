import { useEffect, useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { Stack } from 'expo-router';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useOnboardingStore, ONBOARDING_TOTAL_STEPS } from '@/onboarding/store';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion } from '@/ui/motion/reducedMotion';
import { useColors } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';
import { PRIMARY_ACTION_GRADIENT } from '@/ui/design-system/gradients';

export default function OnboardingLayout() {
  const { currentStep } = useOnboardingStore();
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const progress = useSharedValue(currentStep / ONBOARDING_TOTAL_STEPS);
  const colors = useColors();
  const s = useMemo(() => createStyles(colors), [colors]);

  useEffect(() => {
    progress.value = withTiming(currentStep / ONBOARDING_TOTAL_STEPS, {
      duration: reducedMotion ? 0 : MOTION_LANGUAGE.durations.state,
      easing: MOTION_LANGUAGE.easings.standard,
    });
  }, [currentStep, reducedMotion, progress]);

  const progressStyle = useAnimatedStyle(() => ({
    width: `${Math.max(0, Math.min(1, progress.value)) * 100}%`,
  }));

  return (
    <View style={s.container}>
      {/* Progress Bar — persistent at top */}
      <View style={[s.progressTrack, { top: insets.top + 4 }]}>
        <Animated.View style={[s.progressFillWrap, progressStyle]}>
          <LinearGradient
            colors={PRIMARY_ACTION_GRADIENT.colors}
            locations={PRIMARY_ACTION_GRADIENT.locations}
            start={PRIMARY_ACTION_GRADIENT.start}
            end={PRIMARY_ACTION_GRADIENT.end}
            style={s.progressFill}
          />
        </Animated.View>
      </View>

      {/* Content */}
      <Stack
        screenOptions={{
          headerShown: false,
          animation: 'fade',
          contentStyle: { backgroundColor: colors.bg.primary },
        }}
      />
    </View>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.bg.primary,
    },
    progressTrack: {
      position: 'absolute',
      left: 16,
      right: 16,
      height: 6,
      backgroundColor: c.bg.elevated,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border.subtle,
      zIndex: 10,
      overflow: 'hidden',
    },
    progressFillWrap: {
      height: '100%',
      borderRadius: 999,
      overflow: 'hidden',
    },
    progressFill: {
      height: '100%',
      width: '100%',
    },
  });
}
