/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Setup for the "components" (React Native render) jest project.
 * Mocks native-only modules that have no JS implementation under test.
 */

require('react-native-reanimated').setUpTests?.();

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  selectionAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

jest.mock('expo-blur', () => {
  const { View } = require('react-native');
  return { BlurView: View };
});

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: jest.fn(),
  Link: 'Link',
}));

// Silence the RN animation-frame noise in test output.
global.requestAnimationFrame = (cb) => setTimeout(cb, 0);

// useReducedMotion() resolves AccessibilityInfo.isReduceMotionEnabled()
// asynchronously and calls setState after mount, which fires after a test's
// synchronous render+assert flow and trips React's "not wrapped in act()"
// warning on every screen that imports it (onboarding funnel, MerchantSearch).
// Stub the hook to return false synchronously; keep the pure helper
// functions (withMotionTiming, withMotionStagger, disableLargeMotion) real.
jest.mock('@/ui/motion/reducedMotion', () => {
  const actual = jest.requireActual('@/ui/motion/reducedMotion');
  return {
    ...actual,
    useReducedMotion: () => false,
  };
});

// FlashList's internal useOnLoad hook flips a loaded flag on a native Timeout
// after mount, which fires after a test's synchronous render+assert flow and
// trips the "not wrapped in act()" warning (MerchantSearch's results list).
// Render a synchronous FlatList in tests instead — the component under test
// doesn't depend on FlashList's virtualization/recycling behavior.
jest.mock('@shopify/flash-list', () => {
  const { FlatList } = require('react-native');
  return { FlashList: FlatList };
});
