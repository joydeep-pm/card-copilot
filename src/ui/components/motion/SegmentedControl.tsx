import { useEffect, useMemo, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion } from '@/ui/motion/reducedMotion';
import { triggerMotionHaptic } from '@/ui/motion/haptics';
import { useColors, useTheme } from '@/ui/design-system/ThemeProvider';

export type SegmentedOption = {
  key: string;
  label: string;
  icon?: React.ReactNode;
};

export interface SegmentedControlProps {
  options: SegmentedOption[];
  value: number;
  onChange: (index: number) => void;
}

export function SegmentedControl({ options, value, onChange }: SegmentedControlProps) {
  const [width, setWidth] = useState(0);
  const reducedMotion = useReducedMotion();
  const colors = useColors();
  const { mode } = useTheme();

  const segmentWidth = useMemo(() => {
    if (!width || options.length === 0) return 0;
    return width / options.length;
  }, [width, options.length]);

  const activeIndex = useSharedValue(value);
  useEffect(() => {
    activeIndex.value = value;
  }, [activeIndex, value]);

  const handleLayout = (event: LayoutChangeEvent) => {
    setWidth(event.nativeEvent.layout.width);
  };

  const thumbStyle = useAnimatedStyle(() => ({
    width: segmentWidth,
    transform: [
      {
        translateX: withTiming(activeIndex.value * segmentWidth, {
          duration: reducedMotion ? 0 : MOTION_LANGUAGE.durations.state,
          easing: MOTION_LANGUAGE.easings.standard,
        }),
      },
    ],
  }));

  return (
    <View
      style={[s.wrap, { backgroundColor: colors.border.subtle, borderColor: colors.border.subtle }]}
      onLayout={handleLayout}
    >
      <Animated.View
        style={[
          s.thumb,
          mode === 'light'
            ? { backgroundColor: colors.bg.elevated, borderColor: colors.border.default, borderWidth: 1 }
            : { backgroundColor: colors.accent.primary },
          thumbStyle,
        ]}
      />
      {options.map((option, index) => {
        const isActive = index === value;
        return (
          <Pressable
            key={option.key}
            style={s.button}
            onPress={() => {
              if (index === value) return;
              triggerMotionHaptic('selection');
              onChange(index);
            }}
          >
            <View style={s.buttonInner}>
              {option.icon}
              <Text
                style={[
                  s.label,
                  {
                    color: isActive
                      ? (mode === 'light' ? colors.text.primary : colors.text.inverse)
                      : colors.text.secondary,
                  },
                  isActive && s.labelActive,
                ]}
              >
                {option.label}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    height: 44,
    borderRadius: 12,
    padding: 3,
    flexDirection: 'row',
    position: 'relative',
    overflow: 'hidden',
    borderWidth: 1,
  },
  thumb: {
    position: 'absolute',
    left: 3,
    top: 3,
    bottom: 3,
    borderRadius: 10,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  button: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 38,
  },
  buttonInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
  },
  labelActive: {
    fontWeight: '700',
  },
});
