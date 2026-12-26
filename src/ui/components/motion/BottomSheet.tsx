import { ReactNode, useEffect, useMemo, useState } from 'react';
import { Dimensions, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Gesture,
  GestureDetector,
} from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion } from '@/ui/motion/reducedMotion';
import { useColors } from '@/ui/design-system/ThemeProvider';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  snapPoints?: [number, number];
  children: ReactNode;
}

export function BottomSheet({
  open,
  onClose,
  title = 'Why this?',
  snapPoints = [0.18, 0.45],
  children,
}: BottomSheetProps) {
  const reducedMotion = useReducedMotion();
  const colors = useColors();
  const [isMounted, setIsMounted] = useState(open);

  const openY = useMemo(() => Math.round(SCREEN_HEIGHT * snapPoints[0]), [snapPoints]);
  const midY = useMemo(() => Math.round(SCREEN_HEIGHT * snapPoints[1]), [snapPoints]);
  const closedY = SCREEN_HEIGHT;

  const y = useSharedValue(closedY);
  const dragStartY = useSharedValue(openY);
  const overlayOpacity = useSharedValue(0);

  useEffect(() => {
    if (open) {
      setIsMounted(true);
      overlayOpacity.value = withTiming(1, {
        duration: reducedMotion ? 0 : MOTION_LANGUAGE.durations.state,
        easing: MOTION_LANGUAGE.easings.standard,
      });
      y.value = withTiming(openY, {
        duration: reducedMotion ? 0 : MOTION_LANGUAGE.durations.sheet,
        easing: MOTION_LANGUAGE.easings.standard,
      });
      return;
    }

    overlayOpacity.value = withTiming(0, {
      duration: reducedMotion ? 0 : MOTION_LANGUAGE.durations.state,
      easing: MOTION_LANGUAGE.easings.standard,
    });
    y.value = withTiming(closedY, {
      duration: reducedMotion ? 0 : MOTION_LANGUAGE.durations.sheet,
      easing: MOTION_LANGUAGE.easings.standard,
    }, (finished) => {
      if (finished) {
        runOnJS(setIsMounted)(false);
      }
    });
  }, [open, openY, closedY, overlayOpacity, y, reducedMotion]);

  const closeSheet = () => {
    onClose();
  };

  const panGesture = Gesture.Pan()
    .onBegin(() => {
      dragStartY.value = y.value;
    })
    .onUpdate((event) => {
      const next = Math.min(closedY, Math.max(openY, dragStartY.value + event.translationY));
      y.value = next;
      overlayOpacity.value = 1 - (next - openY) / (closedY - openY);
    })
    .onEnd((event) => {
      const projected = y.value + event.velocityY * 0.06;
      const toOpen = Math.abs(projected - openY);
      const toMid = Math.abs(projected - midY);
      const toClosed = Math.abs(projected - closedY);

      const target = toOpen <= toMid && toOpen <= toClosed
        ? openY
        : toMid <= toClosed
          ? midY
          : closedY;

      if (target === closedY) {
        runOnJS(closeSheet)();
        return;
      }

      y.value = withTiming(target, {
        duration: reducedMotion ? 0 : MOTION_LANGUAGE.durations.sheet,
        easing: MOTION_LANGUAGE.easings.standard,
      });
      overlayOpacity.value = withTiming(1, {
        duration: reducedMotion ? 0 : MOTION_LANGUAGE.durations.state,
        easing: MOTION_LANGUAGE.easings.standard,
      });
    });

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: overlayOpacity.value * 0.5,
  }));

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: y.value }],
  }));

  if (!isMounted) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[s.overlay, overlayStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeSheet} />
      </Animated.View>

      <GestureDetector gesture={panGesture}>
        <Animated.View
          style={[
            s.sheet,
            {
              backgroundColor: colors.surface.card,
              borderColor: colors.border.default,
            },
            sheetStyle,
          ]}
        >
          <View style={s.handleWrap}>
            <View style={[s.handle, { backgroundColor: colors.border.default }]} />
          </View>
          <Text style={[s.title, { color: colors.text.primary }]}>{title}</Text>
          <View style={s.content}>{children}</View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const s = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000',
  },
  sheet: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: SCREEN_HEIGHT,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 8,
    borderWidth: 1,
    borderBottomWidth: 0,
  },
  handleWrap: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 999,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 12,
  },
  content: {
    gap: 12,
  },
});
