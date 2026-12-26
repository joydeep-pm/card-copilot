/**
 * Design System Pressables
 * Motion-aware pressable primitive with optional haptics.
 */

import { Pressable, PressableProps, StyleProp, ViewStyle } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
} from 'react-native-reanimated';
import { useReducedMotion } from '@/ui/motion/reducedMotion';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { MotionHapticEvent, triggerMotionHaptic } from '@/ui/motion/haptics';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type HapticStyle = 'light' | 'medium' | 'heavy' | 'none';

const hapticEventMap: Record<Exclude<HapticStyle, 'none'>, MotionHapticEvent> = {
  light: 'selection',
  medium: 'selection',
  heavy: 'selection',
};

export interface MotionPressableProps extends PressableProps {
  hapticStyle?: HapticStyle;
  hapticEvent?: MotionHapticEvent;
  scaleValue?: number;
  pressedOpacity?: number;
  reduceMotion?: boolean;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function MotionPressable({
  hapticStyle = 'light',
  hapticEvent,
  scaleValue = 0.96,
  pressedOpacity = 0.9,
  onPressIn,
  onPressOut,
  children,
  reduceMotion,
  style,
  ...pressableProps
}: MotionPressableProps) {
  const systemReducedMotion = useReducedMotion();
  const shouldReduceMotion = reduceMotion ?? systemReducedMotion;

  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  const handlePressIn = (event: any) => {
    if (shouldReduceMotion) {
      scale.value = 1;
      opacity.value = 1;
    } else {
      scale.value = withTiming(scaleValue, {
        duration: MOTION_LANGUAGE.durations.tap,
        easing: MOTION_LANGUAGE.easings.standard,
      });
      opacity.value = withTiming(pressedOpacity, {
        duration: MOTION_LANGUAGE.durations.tap,
        easing: MOTION_LANGUAGE.easings.standard,
      });
    }

    if (hapticStyle !== 'none') {
      triggerMotionHaptic(hapticEvent ?? hapticEventMap[hapticStyle]);
    }

    onPressIn?.(event);
  };

  const handlePressOut = (event: any) => {
    if (shouldReduceMotion) {
      scale.value = 1;
      opacity.value = 1;
    } else {
      scale.value = withTiming(1, {
        duration: MOTION_LANGUAGE.durations.tap,
        easing: MOTION_LANGUAGE.easings.standard,
      });
      opacity.value = withTiming(1, {
        duration: MOTION_LANGUAGE.durations.tap,
        easing: MOTION_LANGUAGE.easings.standard,
      });
    }

    onPressOut?.(event);
  };

  return (
    <AnimatedPressable
      {...pressableProps}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[style, animatedStyle]}
    >
      {children}
    </AnimatedPressable>
  );
}

// Backward-compatible alias used throughout the app.
export const ScalePressable = MotionPressable;

export type ScalePressableProps = MotionPressableProps;
