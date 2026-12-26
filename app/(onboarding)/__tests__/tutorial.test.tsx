import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@/ui/design-system/ThemeProvider';
import TutorialScreen from '../tutorial';

const TEST_SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const mockReplace = jest.fn();
const mockCompleteOnboarding = jest.fn();
const mockUser = { id: 'google-1', dbId: 42, email: 'jane@example.com', displayName: 'Jane Doe' };

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: mockReplace, back: jest.fn() }),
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

jest.mock('@/auth/store', () => ({
  useAuthStore: (selector?: (state: { user: typeof mockUser }) => unknown) =>
    selector ? selector({ user: mockUser }) : { user: mockUser },
}));

jest.mock('@/onboarding/store', () => ({
  useOnboardingStore: () => ({ completeOnboarding: mockCompleteOnboarding }),
}));

jest.mock('@/analytics/events', () => ({
  trackAnalyticsEvent: jest.fn(),
}));

function renderTutorial() {
  return render(
    <SafeAreaProvider initialMetrics={TEST_SAFE_AREA_METRICS}>
      <ThemeProvider>
        <TutorialScreen />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

describe('TutorialScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the consent header and the three runtime prompt cards', () => {
    renderTutorial();

    expect(screen.getByText('Where prompts appear later')).toBeTruthy();
    expect(screen.getByText('Voice merchant search')).toBeTruthy();
    expect(screen.getByText('Share receipt intake')).toBeTruthy();
    expect(screen.getByText('SMS parser assist')).toBeTruthy();
  });

  it('completes onboarding and routes to Data Access settings on "Try smart tracking"', () => {
    renderTutorial();

    fireEvent.press(screen.getByText('Try smart tracking'));

    expect(mockCompleteOnboarding).toHaveBeenCalledWith('google-1');
    expect(mockReplace).toHaveBeenCalledWith(
      '/(tabs)/settings?section=data_access&source=onboarding_tutorial'
    );
  });

  it('completes onboarding and routes to the tabs root when deferred', () => {
    renderTutorial();

    fireEvent.press(screen.getByText('Not now — enable in Settings'));

    expect(mockCompleteOnboarding).toHaveBeenCalledWith('google-1');
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
  });
});
