import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  FadeInDown,
  FadeInUp,
  LinearTransition,
} from 'react-native-reanimated';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion, withMotionStagger } from '@/ui/motion/reducedMotion';

type MotionStageProps = {
  children: ReactNode;
  index?: number;
  style?: StyleProp<ViewStyle>;
  direction?: 'up' | 'down';
  staggerMs?: number;
  withLayout?: boolean;
};

export function MotionStage({
  children,
  index = 0,
  style,
  direction = 'up',
  staggerMs = 50,
  withLayout = false,
}: MotionStageProps) {
  const reducedMotion = useReducedMotion();

  const entering =
    direction === 'down'
      ? FadeInDown
          .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
          .delay(withMotionStagger(index, staggerMs, reducedMotion))
          .easing(MOTION_LANGUAGE.easings.standard)
      : FadeInUp
          .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
          .delay(withMotionStagger(index, staggerMs, reducedMotion))
          .easing(MOTION_LANGUAGE.easings.standard);

  const layout = withLayout
    ? LinearTransition
        .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.state)
        .easing(MOTION_LANGUAGE.easings.standard)
    : undefined;

  return (
    <Animated.View entering={entering} layout={layout} style={style}>
      {children}
    </Animated.View>
  );
}

