import { useEffect, useRef, useState } from 'react';
import { Text, TextStyle, StyleProp } from 'react-native';
import { useReducedMotion, disableLargeMotion } from '@/ui/motion/reducedMotion';

export interface CountUpMetricProps {
  toValue: number;
  durationMs?: number;
  formatter?: (value: number) => string;
  enabled?: boolean;
  style?: StyleProp<TextStyle>;
}

export function CountUpMetric({
  toValue,
  durationMs = 260,
  formatter = (value) => value.toFixed(0),
  enabled = true,
  style,
}: CountUpMetricProps) {
  const reducedMotion = useReducedMotion();
  const [displayValue, setDisplayValue] = useState(toValue);

  const frameRef = useRef<number | null>(null);
  const animatedToRef = useRef<number | null>(null);

  useEffect(() => {
    if (!enabled || disableLargeMotion(reducedMotion)) {
      setDisplayValue(toValue);
      animatedToRef.current = toValue;
      return;
    }

    if (animatedToRef.current === toValue) {
      return;
    }

    const startValue = 0;
    const startTime = Date.now();

    const tick = () => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / durationMs, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const nextValue = startValue + (toValue - startValue) * eased;
      setDisplayValue(nextValue);

      if (progress < 1) {
        frameRef.current = requestAnimationFrame(tick);
      } else {
        animatedToRef.current = toValue;
      }
    };

    frameRef.current = requestAnimationFrame(tick);

    return () => {
      if (frameRef.current) {
        cancelAnimationFrame(frameRef.current);
      }
    };
  }, [toValue, durationMs, enabled, reducedMotion]);

  return <Text style={style}>{formatter(displayValue)}</Text>;
}
