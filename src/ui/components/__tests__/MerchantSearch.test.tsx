import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/ui/design-system/ThemeProvider';
import type { Merchant } from '@/db/schema';
import MerchantSearch from '../MerchantSearch';

const mockPush = jest.fn();
const mockAddRecentMutate = jest.fn();
const mockToggleFavoriteMutate = jest.fn();
const mockUseMerchantSearch = jest.fn();
const mockUseFavorites = jest.fn();
const mockUseRecents = jest.fn();
const mockUseLocationSuggestions = jest.fn();
const mockTrackAnalyticsEvent = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: jest.fn(),
}));

jest.mock('@react-navigation/bottom-tabs', () => ({
  useBottomTabBarHeight: () => 0,
}));

jest.mock('@/hooks/useMerchantSearch', () => ({
  useMerchantSearch: (...args: unknown[]) => mockUseMerchantSearch(...args),
}));

jest.mock('@/hooks/useLocationSuggestions', () => ({
  useLocationSuggestions: (...args: unknown[]) => mockUseLocationSuggestions(...args),
}));

jest.mock('@/hooks/useFavorites', () => ({
  useFavorites: (...args: unknown[]) => mockUseFavorites(...args),
  useRecents: (...args: unknown[]) => mockUseRecents(...args),
  useAddRecent: () => ({ mutate: mockAddRecentMutate, mutateAsync: jest.fn(), isPending: false }),
  useToggleFavorite: () => ({ mutate: mockToggleFavoriteMutate, mutateAsync: jest.fn(), isPending: false }),
}));

jest.mock('@/hooks/useUserPreference', () => ({
  useUserPreference: (_userId: number, _key: string, fallback: string) => ({
    value: fallback,
    isLoading: false,
    error: null,
  }),
}));

jest.mock('@/hooks/useRecommendations', () => ({
  useRecommendations: () => ({
    recommendations: [],
    missingRuleCards: [],
    deadlineNudges: [],
    ruleVersionRegistry: null,
    experimentAssignments: null,
    isLoading: false,
    hasNoCards: false,
    error: null,
  }),
}));

jest.mock('@/analytics/events', () => ({
  trackAnalyticsEvent: (...args: unknown[]) => mockTrackAnalyticsEvent(...args),
}));

// Recommendation rendering is covered by RecommendationResults.test.tsx; stub it
// here so selecting a merchant doesn't pull in its full data-hook surface.
jest.mock('../RecommendationResults', () => {
  const { Text } = require('react-native');
  return {
    __esModule: true,
    default: ({ merchantName }: { merchantName: string }) => (
      <Text>{`Recommendations for ${merchantName}`}</Text>
    ),
  };
});

function makeMerchant(overrides: Partial<Merchant> = {}): Merchant {
  return {
    id: 1,
    name: 'Amazon',
    searchAliases: [],
    primaryCategory: 'shopping',
    secondaryCategories: null,
    defaultChannel: 'online',
    channelSupport: '{}',
    metadata: null,
    ...overrides,
  } as Merchant;
}

function renderMerchantSearch(userId = 1) {
  return render(
    <ThemeProvider>
      <MerchantSearch userId={userId} />
    </ThemeProvider>
  );
}

describe('MerchantSearch', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseMerchantSearch.mockReturnValue({ results: [], isSearching: false, allMerchants: [] });
    mockUseFavorites.mockReturnValue({ favorites: [], isLoading: false, error: null });
    mockUseRecents.mockReturnValue({ recents: [], isLoading: false, error: null });
    mockUseLocationSuggestions.mockReturnValue({
      enabled: false,
      permission: 'disabled',
      isLoading: false,
      regionLabel: null,
      suggestions: [],
      locationSource: 'none',
      runtimeBridge: { available: false },
      requestPermission: jest.fn(async () => false),
      refresh: jest.fn(async () => undefined),
    });
  });

  describe('empty landing state', () => {
    it('falls back to the 4 default category chips when there is no favorites/recents/nearby/explore data', () => {
      renderMerchantSearch();

      expect(screen.getByText('Search any merchant')).toBeTruthy();
      expect(screen.getByText('dining')).toBeTruthy();
      expect(screen.getByText('groceries')).toBeTruthy();
      expect(screen.getByText('shopping')).toBeTruthy();
      expect(screen.getByText('travel')).toBeTruthy();
      // maxChips=4 fallback path should not surface a 5th chip.
      expect(screen.queryByText('entertainment')).toBeNull();
    });

    it('tapping a fallback category chip fills the search box with that category', () => {
      renderMerchantSearch();

      fireEvent.press(screen.getByText('dining'));

      expect(screen.getByDisplayValue('dining')).toBeTruthy();
    });
  });

  describe('search results', () => {
    it('renders merchant results returned by the search hook', () => {
      mockUseMerchantSearch.mockReturnValue({
        results: [
          { ...makeMerchant({ id: 1, name: 'Amazon' }), confidence: 95 },
          { ...makeMerchant({ id: 2, name: 'Amazon Pay', primaryCategory: 'wallet' }), confidence: 80 },
        ],
        isSearching: false,
        allMerchants: [],
      });

      renderMerchantSearch();
      fireEvent.changeText(screen.getByPlaceholderText('Search merchants'), 'amazon');

      expect(screen.getByText('Amazon')).toBeTruthy();
      expect(screen.getByText('Amazon Pay')).toBeTruthy();
      expect(screen.getByText('2 matches found')).toBeTruthy();
    });

    it('shows a no-results state when nothing matches', () => {
      mockUseMerchantSearch.mockReturnValue({ results: [], isSearching: false, allMerchants: [] });

      renderMerchantSearch();
      fireEvent.changeText(screen.getByPlaceholderText('Search merchants'), 'zzzzz');

      expect(screen.getByText('No merchants found')).toBeTruthy();
    });

    it('selecting a result records it as a recent and moves into the selected-merchant flow', async () => {
      const merchant = { ...makeMerchant({ id: 7, name: 'Swiggy', primaryCategory: 'dining' }), confidence: 90 };
      mockUseMerchantSearch.mockReturnValue({ results: [merchant], isSearching: false, allMerchants: [] });

      renderMerchantSearch();
      fireEvent.changeText(screen.getByPlaceholderText('Search merchants'), 'swiggy');
      fireEvent.press(screen.getByText('Swiggy'));

      await waitFor(() => expect(mockAddRecentMutate).toHaveBeenCalledWith(7));
      expect(mockTrackAnalyticsEvent).toHaveBeenCalledWith(
        'recommendation_merchant_selected',
        expect.objectContaining({ merchantId: 7, merchantName: 'Swiggy' })
      );
      expect(screen.getByText('Recommendations for Swiggy')).toBeTruthy();
    });
  });
});
