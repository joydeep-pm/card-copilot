import { Easing } from 'react-native-reanimated';

export type MotionDurationKey = 'tap' | 'state' | 'enter' | 'sheet';
export type MotionEasingKey = 'standard' | 'emphasis';
type MotionEasing = ReturnType<typeof Easing.bezier>;

export type MotionLanguageTokens = {
  durations: Record<MotionDurationKey, number>;
  easings: Record<MotionEasingKey, MotionEasing>;
  springs: {
    selectionSpring: {
      damping: number;
      stiffness: number;
      mass: number;
      overshootClamping: boolean;
      restDisplacementThreshold: number;
      restSpeedThreshold: number;
    };
  };
};

export const MOTION_LANGUAGE: MotionLanguageTokens = {
  durations: {
    tap: 80,
    state: 140,
    enter: 220,
    sheet: 300,
  },
  easings: {
    standard: Easing.bezier(0.2, 0.0, 0.0, 1.0),
    emphasis: Easing.bezier(0.2, 0.0, 0.2, 1.0),
  },
  springs: {
    selectionSpring: {
      damping: 18,
      stiffness: 280,
      mass: 0.9,
      overshootClamping: false,
      restDisplacementThreshold: 0.001,
      restSpeedThreshold: 0.001,
    },
  },
};
