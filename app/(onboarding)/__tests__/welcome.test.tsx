import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@/ui/design-system/ThemeProvider';
import WelcomeScreen from '../welcome';

const TEST_SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const mockPush = jest.fn();
const mockSetStep = jest.fn();
let mockIsOnline = true;
let mockHandleGoogleSignIn: jest.Mock;
let mockIsGoogleAuthConfigured = true;

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: jest.fn(),
}));

jest.mock('expo-linear-gradient', () => {
  const { View } = require('react-native');
  return { LinearGradient: View };
});

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useIsFocused: () => true,
}));

jest.mock('@/ui/components/motion/ScreenFocusMotion', () => ({
  ScreenFocusMotion: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('@/onboarding/store', () => ({
  useOnboardingStore: () => ({ setStep: mockSetStep }),
}));

jest.mock('@/hooks/useOnlineStatus', () => ({
  useOnlineStatus: () => ({ isOnline: mockIsOnline, isChecking: false }),
}));

jest.mock('@/auth/google', () => ({
  get isGoogleAuthConfigured() {
    return mockIsGoogleAuthConfigured;
  },
  handleGoogleSignIn: (...args: unknown[]) => mockHandleGoogleSignIn(...args),
}));

jest.mock('@/analytics/events', () => ({
  trackAnalyticsEvent: jest.fn(),
}));

// The reanimated-carousel native module isn't relevant to render behavior under
// test; this mock keeps `next()` and `onSnapToItem` wired so slide-progression
// logic (isLastSlide / CTA text swap) is still exercised.
jest.mock('react-native-reanimated-carousel', () => {
  const ReactActual = require('react');
  const { View } = require('react-native');
  const Carousel = ReactActual.forwardRef((props: any, ref: any) => {
    const { data, renderItem, onSnapToItem } = props;
    const [index, setIndex] = ReactActual.useState(0);
    ReactActual.useImperativeHandle(ref, () => ({
      next: () => {
        setIndex((current: number) => {
          const nextIndex = Math.min(current + 1, data.length - 1);
          onSnapToItem?.(nextIndex);
          return nextIndex;
        });
      },
    }));
    return <View>{renderItem({ item: data[index], index })}</View>;
  });
  return { __esModule: true, default: Carousel };
});

function renderWelcome() {
  return render(
    <SafeAreaProvider initialMetrics={TEST_SAFE_AREA_METRICS}>
      <ThemeProvider>
        <WelcomeScreen />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

describe('WelcomeScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsOnline = true;
    mockIsGoogleAuthConfigured = true;
    mockHandleGoogleSignIn = jest.fn(async () => true);
  });

  it('renders the first slide and a Next CTA', () => {
    renderWelcome();

    expect(screen.getByText('Maximize Every Spend')).toBeTruthy();
    expect(screen.getByText('Next')).toBeTruthy();
  });

  it('advances slides on Next and shows the sign-in CTA on the last slide', () => {
    renderWelcome();

    fireEvent.press(screen.getByText('Next'));
    expect(screen.getByText('Zero Manual Entry')).toBeTruthy();

    fireEvent.press(screen.getByText('Next'));
    expect(screen.getByText('Real-Time Advice')).toBeTruthy();
    expect(screen.getByText('Continue with Google')).toBeTruthy();
  });

  it('signs in and advances onboarding when the final CTA succeeds', async () => {
    renderWelcome();

    fireEvent.press(screen.getByText('Next'));
    fireEvent.press(screen.getByText('Next'));
    fireEvent.press(screen.getByText('Continue with Google'));

    await waitFor(() => expect(mockHandleGoogleSignIn).toHaveBeenCalled());
    expect(mockSetStep).toHaveBeenCalledWith(2);
    expect(mockPush).toHaveBeenCalledWith('/(onboarding)/profile-setup');
  });

  it('shows an error and does not navigate when sign-in is cancelled', async () => {
    mockHandleGoogleSignIn = jest.fn(async () => false);
    renderWelcome();

    fireEvent.press(screen.getByText('Next'));
    fireEvent.press(screen.getByText('Next'));
    fireEvent.press(screen.getByText('Continue with Google'));

    await waitFor(() =>
      expect(screen.getByText('Sign-in was cancelled. Please try again.')).toBeTruthy()
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('disables slide progression while offline', () => {
    // Next/CTA is disabled whenever !isOnline, regardless of which slide is
    // showing — so an offline user cannot advance past slide 1 at all.
    mockIsOnline = false;
    renderWelcome();

    fireEvent.press(screen.getByText('Next'));

    expect(screen.getByText('Maximize Every Spend')).toBeTruthy();
    expect(mockHandleGoogleSignIn).not.toHaveBeenCalled();
  });

  it('shows a disabled CTA with a config hint when Google auth is not configured', () => {
    mockIsGoogleAuthConfigured = false;
    renderWelcome();

    expect(screen.getByText('Google sign-in is not configured.')).toBeTruthy();
  });
});
