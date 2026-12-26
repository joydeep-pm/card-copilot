import { ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion, withMotionStagger } from '@/ui/motion/reducedMotion';

interface StaggeredRevealListProps<T> {
  data: T[];
  keyExtractor: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  staggerMs?: number;
}

export function StaggeredRevealList<T>({
  data,
  keyExtractor,
  renderItem,
  staggerMs = 50,
}: StaggeredRevealListProps<T>) {
  const reducedMotion = useReducedMotion();

  return (
    <View>
      {data.map((item, index) => (
        <Animated.View
          key={keyExtractor(item, index)}
          entering={FadeInDown
            .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
            .delay(withMotionStagger(index, staggerMs, reducedMotion))
            .easing(MOTION_LANGUAGE.easings.standard)}
          layout={LinearTransition
            .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.state)
            .easing(MOTION_LANGUAGE.easings.standard)}
        >
          {renderItem(item, index)}
        </Animated.View>
      ))}
    </View>
  );
}
