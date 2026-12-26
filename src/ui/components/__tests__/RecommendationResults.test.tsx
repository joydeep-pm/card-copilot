import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/ui/design-system/ThemeProvider';
import type { CardRecommendation } from '@/recommendation/types';
import RecommendationResults from '../RecommendationResults';

const mockPush = jest.fn();
const mockLog = jest.fn();
const mockRemoveRate = jest.fn(async (_input: unknown) => undefined);
const mockSaveRate = jest.fn(async (_input: unknown) => undefined);

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: jest.fn(),
}));

jest.mock('expo-linear-gradient', () => {
  const { View } = require('react-native');
  return { LinearGradient: View };
});

// Data-layer hooks: this suite covers presentation, not persistence.
jest.mock('@/hooks/useFavorites', () => ({
  useToggleFavorite: () => ({ mutate: jest.fn(), mutateAsync: jest.fn(), isPending: false }),
}));
jest.mock('@/hooks/useCustomRewardRules', () => ({
  useUpsertCustomRewardRule: () => ({ mutate: jest.fn(), mutateAsync: mockSaveRate, isPending: false }),
  useDeleteCustomRewardRules: () => ({ mutate: jest.fn(), mutateAsync: mockRemoveRate, isPending: false }),
}));
jest.mock('@/hooks/useTransactions', () => ({
  useLogTransaction: () => ({ mutate: jest.fn(), mutateAsync: mockLog, isPending: false }),
}));
jest.mock('@/hooks/useUserCards', () => ({
  useUserCards: () => ({
    data: [
      { id: 98, cardName: 'Top Card', displayName: 'Second Card', last4Digits: '9898' },
      { id: 1, cardName: 'Top Card', displayName: 'Top Card', last4Digits: null },
    ],
  }),
}));
jest.mock('@/hooks/useUserPreference', () => ({
  useUserPreference: () => ({ value: 'cash', setValue: jest.fn() }),
}));
jest.mock('@/db/operations/favorites', () => ({
  isFavorite: jest.fn(async () => false),
}));
jest.mock('@/analytics/events', () => ({
  trackAnalyticsEvent: jest.fn(),
  getRecentAnalyticsEvents: jest.fn(() => []),
  trackRuntimeError: jest.fn(),
}));

// CountUpMetric drives a requestAnimationFrame loop that sets state outside
// act(). Render its final value directly — the animation is not under test.
jest.mock('@/ui/components/motion', () => {
  const actual = jest.requireActual('@/ui/components/motion');
  const { Text } = require('react-native');
  return {
    ...actual,
    CountUpMetric: ({ value, prefix = '', suffix = '' }: { value: number; prefix?: string; suffix?: string }) => (
      <Text>{`${prefix}${value}${suffix}`}</Text>
    ),
  };
});

function makeRecommendation(overrides: Partial<CardRecommendation> = {}): CardRecommendation {
  return {
    userCardId: 1,
    cardDbId: 10,
    cardName: 'Regalia Gold',
    issuer: 'HDFC',
    network: 'visa',
    rank: 1,
    explanation: '5% cashback on online shopping.',
    expandedDetail: 'Base 1% plus 4% category accelerator.',
    reward: {
      baseRate: 0.01,
      categoryRate: 0.05,
      channelMultiplier: 1,
      effectiveRate: 0.05,
      rewardType: 'cashback',
      pointValue: 1,
      nativeReward: 250,
      cashValue: 250,
      isNearCap: false,
      isAtCap: false,
      capAmount: null,
      capType: null,
      currentCapUsage: null,
      promoBoostRate: null,
      promoExpiresAt: null,
      promoExpiresInDays: null,
      promoConfidence: null,
      milestoneProximity: 0,
      milestoneProgressPct: 0,
      milestoneRemaining: 0,
      milestoneBonusValue: 0,
      milestoneDescription: null,
    },
    confidence: { score: 0.9, band: 'high', reasons: ['merchant rule matched'] },
    explainability: {
      ruleSource: 'merchant_matrix',
      matchedCategory: 'shopping',
      matchedChannel: 'online',
      capApplied: false,
      assumptions: [],
      ruleFingerprint: null,
      ruleProvenance: null,
    },
    ...overrides,
  };
}

function renderResults(props: Partial<React.ComponentProps<typeof RecommendationResults>> = {}) {
  return render(
    <ThemeProvider>
      <RecommendationResults
        recommendations={[]}
        isLoading={false}
        hasNoCards={false}
        error={null}
        userId={1}
        merchantName="Amazon"
        merchantCategory="shopping"
        amount={5000}
        channel="online"
        {...props}
      />
    </ThemeProvider>
  );
}

describe('RecommendationResults state precedence', () => {
  beforeEach(() => jest.clearAllMocks());

  it('prompts to add cards when the wallet is empty', () => {
    renderResults({ hasNoCards: true });

    expect(screen.getByText('Add payment methods first')).toBeTruthy();
    expect(screen.getByText('Go to Card Wallet')).toBeTruthy();
  });

  it('shows the empty-wallet state even while loading', () => {
    // hasNoCards is checked first: a spinner would be misleading when the real
    // blocker is that the user has no cards at all.
    renderResults({ hasNoCards: true, isLoading: true });

    expect(screen.getByText('Add payment methods first')).toBeTruthy();
    expect(screen.queryByText('Finding your best card...')).toBeNull();
  });

  it('shows a loading state while scoring', () => {
    renderResults({ isLoading: true });

    expect(screen.getByText('Finding your best card...')).toBeTruthy();
  });

  it('prefers the loading state over an error', () => {
    renderResults({ isLoading: true, error: new Error('stale failure') });

    expect(screen.getByText('Finding your best card...')).toBeTruthy();
    expect(screen.queryByText('Error loading recommendations')).toBeNull();
  });

  it('surfaces the error message when scoring fails', () => {
    renderResults({ error: new Error('scorer exploded') });

    expect(screen.getByText('Error loading recommendations')).toBeTruthy();
    expect(screen.getByText('scorer exploded')).toBeTruthy();
  });

  it('falls back to generic copy when the error has no message', () => {
    renderResults({ error: new Error('') });

    expect(screen.getByText('Error loading recommendations')).toBeTruthy();
    expect(screen.getByText('Please try again.')).toBeTruthy();
  });

  it('shows the empty state when there are no results and no missing rules', () => {
    renderResults({ recommendations: [] });

    expect(screen.getByText('No recommendations available')).toBeTruthy();
  });

  it('does NOT show the empty state when missing rule cards exist', () => {
    // Missing-rule cards are actionable, so the screen must not dead-end.
    renderResults({
      recommendations: [],
      missingRuleCards: [
        { userCardId: 2, cardDbId: 20, cardName: 'Millennia', issuer: 'HDFC', network: 'visa' },
      ],
    });

    expect(screen.queryByText('No recommendations available')).toBeNull();
  });
});

describe('RecommendationResults with results', () => {
  beforeEach(() => jest.clearAllMocks());

  it('renders the top recommendation', () => {
    renderResults({ recommendations: [makeRecommendation()] });

    expect(screen.getByText('Regalia Gold')).toBeTruthy();
    expect(screen.queryByText('No recommendations available')).toBeNull();
  });

  it('renders alternates below the hero card', () => {
    renderResults({
      recommendations: [
        makeRecommendation(),
        makeRecommendation({ userCardId: 2, cardDbId: 20, cardName: 'Millennia', rank: 2 }),
      ],
    });

    expect(screen.getByText('Regalia Gold')).toBeTruthy();
    expect(screen.getByText('Millennia')).toBeTruthy();
  });

  it('warns the user when the top pick is low confidence', () => {
    renderResults({
      recommendations: [
        makeRecommendation({
          confidence: { score: 0.2, band: 'low', reasons: ['no merchant rule'] },
        }),
      ],
    });

    expect(screen.getByText('Lower-confidence recommendation')).toBeTruthy();
  });

  it('states the assumption when the top pick has a cap whose usage is unknown', () => {
    const base = makeRecommendation();
    renderResults({
      recommendations: [
        makeRecommendation({
          confidence: { score: 0.65, band: 'medium', reasons: ['cap usage unknown'] },
          explainability: { ...base.explainability, assumptions: ['cap_usage_unknown'] },
        }),
      ],
    });

    expect(screen.getByText('Spending cap not tracked yet')).toBeTruthy();
  });

  it('says when the rate has not been confirmed with the issuer', () => {
    const base = makeRecommendation();
    renderResults({
      recommendations: [
        makeRecommendation({
          confidence: { score: 0.75, band: 'medium', reasons: ['issuer terms not verified'] },
          explainability: { ...base.explainability, assumptions: ['issuer_terms_unverified'] },
        }),
      ],
    });

    expect(screen.getByText('Estimate, not confirmed by the bank')).toBeTruthy();
  });

  it.each([
    [['issuer_terms_match', 'point_value_assumed'], /Assumes ₹1 per point/],
    [['issuer_terms_match', 'issuer_excludes_spend'], /exclude this kind of spend/],
  ])('explains published bank terms: %j', (assumptions, body) => {
    const base = makeRecommendation();
    renderResults({
      recommendations: [
        makeRecommendation({ explainability: { ...base.explainability, ruleSource: 'issuer_terms', assumptions } }),
      ],
    });

    expect(screen.getByText(body)).toBeTruthy();
  });

  it('does not warn when the top pick is high confidence', () => {
    renderResults({ recommendations: [makeRecommendation()] });

    expect(screen.queryByText('Lower-confidence recommendation')).toBeNull();
  });
});

describe('saved rates', () => {
  it('lets the user correct the rate on the top pick', async () => {
    const base = makeRecommendation();
    renderResults({
      recommendations: [
        makeRecommendation({ userCardId: 1, explainability: { ...base.explainability, ruleSource: 'custom_fallback' } }),
      ],
    });
    expect(screen.getByText('Using the rate you saved')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Change your saved rate'));
    fireEvent.changeText(screen.getByPlaceholderText('e.g. 5'), '2');
    await act(async () => { fireEvent.press(screen.getByText('Save')); });
    expect(mockSaveRate).toHaveBeenCalledWith(expect.objectContaining({ userCardId: 1, merchantName: 'Amazon', rate: 0.02 }));
  });
});

describe('saved rate safety', () => {
  const openSaved = () => {
    const base = makeRecommendation();
    renderResults({
      recommendations: [
        makeRecommendation({ userCardId: 1, explainability: { ...base.explainability, ruleSource: 'custom_fallback' } }),
      ],
    });
    fireEvent.press(screen.getByLabelText('Change your saved rate'));
  };

  it('does not save a blank rate as zero', async () => {
    mockSaveRate.mockClear();
    openSaved();
    await act(async () => { fireEvent.press(screen.getByText('Save')); });
    expect(mockSaveRate).not.toHaveBeenCalled();
  });

  it('can remove a saved rate', async () => {
    openSaved();
    await act(async () => { fireEvent.press(screen.getByText('Remove my saved rate')); });
    expect(mockRemoveRate).toHaveBeenCalledWith({ userCardId: 1, merchantName: 'Amazon' });
  });
});

describe('logging the card used', () => {
  beforeEach(() => mockLog.mockReset().mockImplementation(async (payload) => payload));
  const open = () => {
    renderResults({ recommendations: [makeRecommendation({ userCardId: 1 })] });
    fireEvent.press(screen.getByLabelText('Log transaction'));
  };
  const choose = (label: string) => act(async () => { fireEvent.press(screen.getByLabelText(label)); });

  it('asks before logging, then records the chosen card without the other card\'s reward', async () => {
    open();
    expect(mockLog).not.toHaveBeenCalled();
    await choose('Used Second Card (9898)');
    expect(mockLog).toHaveBeenCalledWith(expect.objectContaining({
      recommendedUserCardId: 1, usedUserCardId: 98, usedCardName: 'Second Card', expectedRewardValue: 0,
    }));
    expect(screen.queryByText('Which card did you use?')).toBeNull();
  });

  it('can log when no card has an estimate', async () => {
    renderResults({
      missingRuleCards: [{ userCardId: 98, cardDbId: 1, cardName: 'Second Card', issuer: 'X', network: 'Visa' }],
    });
    fireEvent.press(screen.getByLabelText('Log transaction'));
    await choose('Used Second Card (9898)');
    expect(mockLog).toHaveBeenCalledWith(expect.objectContaining({ recommendedUserCardId: null, usedUserCardId: 98 }));
  });

  it('says when the bank does not count the spend towards its milestone', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockLog.mockImplementation(async (payload) => ({ ...payload, milestoneSkipped: 'excluded' }));
    open();
    await choose('Used Top Card');
    expect(alert).toHaveBeenCalledWith('Saved', expect.stringContaining('does not count this kind of spend'));
    alert.mockRestore();
  });

  it('records a payment made outside the wallet', async () => {
    open();
    await choose('Used Another card or method');
    expect(mockLog).toHaveBeenCalledWith(expect.objectContaining({ usedUserCardId: null, usedCardName: null }));
  });

  it('retries a failed save with the same event id', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockLog.mockRejectedValueOnce(new Error('disk'));
    open();
    await choose('Used Top Card');
    await choose('Used Top Card');
    expect(mockLog).toHaveBeenCalledTimes(2);
    expect(mockLog.mock.calls[1][0].eventId).toBe(mockLog.mock.calls[0][0].eventId);
    consoleError.mockRestore();
  });
});
