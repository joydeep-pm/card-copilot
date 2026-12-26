/**
 * Design System Animations
 * Centralized to one motion language for consistency across the app.
 */

import { FadeInDown, FadeOutUp, FadeIn } from 'react-native-reanimated';
import { MOTION_LANGUAGE } from '@/ui/motion/language';

/**
 * Card entrance: product-standard enter timing/easing.
 */
export const CARD_ENTER = FadeInDown
  .duration(MOTION_LANGUAGE.durations.enter)
  .easing(MOTION_LANGUAGE.easings.standard);

/**
 * Card removal: short state transition.
 */
export const CARD_EXIT = FadeOutUp
  .duration(MOTION_LANGUAGE.durations.state)
  .easing(MOTION_LANGUAGE.easings.standard);

/**
 * List item entrance.
 */
export const LIST_ITEM_ENTER = FadeInDown
  .duration(MOTION_LANGUAGE.durations.enter)
  .easing(MOTION_LANGUAGE.easings.standard);

/**
 * List item exit.
 */
export const LIST_ITEM_EXIT = FadeOutUp
  .duration(MOTION_LANGUAGE.durations.state)
  .easing(MOTION_LANGUAGE.easings.standard);

/**
 * Generic fade in.
 */
export const FADE_IN = FadeIn
  .duration(MOTION_LANGUAGE.durations.enter)
  .easing(MOTION_LANGUAGE.easings.standard);

/**
 * Shared spring config used only for selection moments.
 */
export const SPRING_CONFIG = MOTION_LANGUAGE.springs.selectionSpring;
