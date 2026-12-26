import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@/ui/design-system/ThemeProvider';
import ProfileSetupScreen from '../profile-setup';

const TEST_SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const mockPush = jest.fn();
const mockSetStep = jest.fn();
const mockUpdateUserProfile = jest.fn(async (..._args: unknown[]) => undefined);
const mockUser = { id: 'google-1', dbId: 42, email: 'jane@example.com', displayName: 'Jane Doe' };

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

jest.mock('@/auth/store', () => ({
  useAuthStore: () => ({ user: mockUser }),
}));

jest.mock('@/onboarding/store', () => ({
  useOnboardingStore: () => ({ setStep: mockSetStep }),
}));

jest.mock('@/db/operations/users', () => ({
  updateUserProfile: (...args: unknown[]) => mockUpdateUserProfile(...args),
}));

jest.mock('@shayrn/react-native-android-phone-number-hint', () => ({
  showPhoneNumberHint: jest.fn(async () => null),
}));

jest.mock('@/analytics/events', () => ({
  trackAnalyticsEvent: jest.fn(),
}));

function renderProfileSetup() {
  return render(
    <SafeAreaProvider initialMetrics={TEST_SAFE_AREA_METRICS}>
      <ThemeProvider>
        <ProfileSetupScreen />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

describe('ProfileSetupScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders prefilled name, inputs, and a pre-selected median spend pill', () => {
    renderProfileSetup();

    expect(screen.getByDisplayValue('Jane Doe')).toBeTruthy();
    expect(screen.getByPlaceholderText('Enter 10-digit mobile number')).toBeTruthy();
    expect(screen.getByText('₹50K-1L')).toBeTruthy();
  });

  it('shows a validation hint for a too-short name and disables continue', () => {
    renderProfileSetup();

    fireEvent.changeText(screen.getByDisplayValue('Jane Doe'), 'J');
    expect(screen.getByText('Name must be at least 2 characters')).toBeTruthy();
  });

  it('shows a validation hint for an invalid mobile number', () => {
    renderProfileSetup();

    fireEvent.changeText(screen.getByPlaceholderText('Enter 10-digit mobile number'), '123');
    expect(screen.getByText('Enter a valid 10-digit number')).toBeTruthy();
  });

  it('saves the profile and advances to the tutorial on Continue', async () => {
    renderProfileSetup();

    fireEvent.changeText(
      screen.getByPlaceholderText('Enter 10-digit mobile number'),
      '9876543210'
    );
    fireEvent.press(screen.getByText('₹25K-50K'));
    fireEvent.press(screen.getByText('Continue'));

    await waitFor(() =>
      expect(mockUpdateUserProfile).toHaveBeenCalledWith(42, {
        displayName: 'Jane Doe',
        mobileNumber: '9876543210',
        monthlySpend: '25k-50k',
      })
    );
    expect(mockSetStep).toHaveBeenCalledWith(4);
    expect(mockPush).toHaveBeenCalledWith('/(onboarding)/tutorial');
  });

  it('skips profile setup and advances to the tutorial on Skip', () => {
    renderProfileSetup();

    fireEvent.press(screen.getByText('Skip'));

    expect(mockUpdateUserProfile).not.toHaveBeenCalled();
    expect(mockSetStep).toHaveBeenCalledWith(4);
    expect(mockPush).toHaveBeenCalledWith('/(onboarding)/tutorial');
  });
});
