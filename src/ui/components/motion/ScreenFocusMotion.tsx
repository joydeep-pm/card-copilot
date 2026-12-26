import { useEffect } from 'react';
import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion } from '@/ui/motion/reducedMotion';

type ScreenFocusMotionProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

export function ScreenFocusMotion({ children, style }: ScreenFocusMotionProps) {
  const isFocused = useIsFocused();
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(1);
  const translateY = useSharedValue(0);
  const translateX = useSharedValue(0);
  const scale = useSharedValue(1);

  useEffect(() => {
    const duration = reducedMotion ? 0 : MOTION_LANGUAGE.durations.enter;
    const exitDuration = reducedMotion ? 0 : Math.max(120, MOTION_LANGUAGE.durations.state);

    if (isFocused) {
      if (!reducedMotion) {
        // Re-seed the entry state on focus so every tab switch has a consistent, subtle route cadence.
        opacity.value = 0.985;
        translateY.value = 6;
        translateX.value = 4;
        scale.value = 0.995;
      }
      opacity.value = withTiming(1, {
        duration,
        easing: MOTION_LANGUAGE.easings.standard,
      });
      translateY.value = withTiming(0, {
        duration,
        easing: MOTION_LANGUAGE.easings.standard,
      });
      translateX.value = withTiming(0, {
        duration,
        easing: MOTION_LANGUAGE.easings.standard,
      });
      scale.value = withTiming(1, {
        duration,
        easing: MOTION_LANGUAGE.easings.emphasis,
      });
      return;
    }

    opacity.value = withTiming(reducedMotion ? 1 : 0.982, {
      duration: exitDuration,
      easing: MOTION_LANGUAGE.easings.standard,
    });
    translateY.value = withTiming(reducedMotion ? 0 : 5, {
      duration: exitDuration,
      easing: MOTION_LANGUAGE.easings.standard,
    });
    translateX.value = withTiming(reducedMotion ? 0 : 4, {
      duration: exitDuration,
      easing: MOTION_LANGUAGE.easings.standard,
    });
    scale.value = withTiming(reducedMotion ? 1 : 0.995, {
      duration: exitDuration,
      easing: MOTION_LANGUAGE.easings.standard,
    });
  }, [isFocused, opacity, reducedMotion, scale, translateX, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: translateX.value }, { translateY: translateY.value }, { scale: scale.value }],
  }));

  return (
    <Animated.View style={[{ flex: 1 }, style, animatedStyle]}>
      {children}
    </Animated.View>
  );
}
