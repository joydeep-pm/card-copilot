import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { EasingFunction, withTiming } from 'react-native-reanimated';
import { MOTION_LANGUAGE } from './language';
type MotionEasing = EasingFunction;

export function useReducedMotion(): boolean {
  const [reducedMotionEnabled, setReducedMotionEnabled] = useState(false);

  useEffect(() => {
    let mounted = true;

    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) {
        setReducedMotionEnabled(enabled);
      }
    });

    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      (enabled) => setReducedMotionEnabled(enabled)
    );

    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  return reducedMotionEnabled;
}

export function withMotionTiming<T extends number | string>(
  toValue: T,
  options?: {
    duration?: number;
    easing?: MotionEasing;
    reducedMotion?: boolean;
  }
) {
  const reducedMotion = options?.reducedMotion ?? false;

  if (reducedMotion) {
    return withTiming(toValue, {
      duration: 0,
      easing: MOTION_LANGUAGE.easings.standard,
    });
  }

  return withTiming(toValue, {
    duration: options?.duration ?? MOTION_LANGUAGE.durations.state,
    easing: options?.easing ?? MOTION_LANGUAGE.easings.standard,
  });
}

export function withMotionStagger(index: number, delayMs = 50, reducedMotion = false): number {
  if (reducedMotion) {
    return 0;
  }

  return index * delayMs;
}

export function disableLargeMotion(reducedMotion: boolean): boolean {
  return reducedMotion;
}
