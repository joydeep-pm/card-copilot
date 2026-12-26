import React from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useRecommendations } from '../useRecommendations';

let mockMilestones: unknown[] = [];
jest.mock('use-debounce', () => ({ useDebounce: (value: unknown) => [value] }));
jest.mock('../useUserCards', () => ({
  useUserCards: () => ({
    data: [
      {
        id: 1, userId: 1, cardDbId: 101, displayName: 'Atlas', last4Digits: '1234', network: 'Visa',
        isActive: true, customRewards: null, createdAt: new Date(), updatedAt: new Date(),
        issuer: 'Axis Bank', cardName: 'Atlas Credit Card', annualFee: 5000,
      },
    ],
    isLoading: false,
  }),
}));
jest.mock('@/db/client', () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }) },
}));
jest.mock('@/db/operations/rewardRules', () => ({
  getRewardRulesForCards: async () => [
    { id: 1, cardId: 101, category: 'base', channels: ['online', 'offline'], rate: 0.01, pointValue: 1, capType: null, capAmount: null },
  ],
}));
jest.mock('@/db/operations/merchantRewardMatrix', () => ({ getMerchantRewardMatrixForCards: async () => [] }));
jest.mock('@/db/operations/userCustomRewardRules', () => ({ getCustomRewardRulesForUserCards: async () => [] }));
jest.mock('@/db/operations/milestones', () => ({ getMilestonesForUserCards: async () => mockMilestones }));
jest.mock('@/db/operations/transactions', () => ({ getTransactionHistory: async () => [] }));
jest.mock('@/db/operations/merchantActivePromoOffer', () => ({ getActivePromoOfferForMerchant: async () => null }));
jest.mock('@/db/operations/ruleVersionLifecycle', () => ({
  recordRuleVersionSnapshotForUser: async () => ({ activeFingerprints: [], changes: [], registry: { entries: [] } }),
}));
jest.mock('@/experiments/assignment', () => ({ getIcoExperimentAssignmentsWithConfig: () => ({}) }));
jest.mock('@/experiments/telemetryTracking', () => ({
  trackExperimentExposure: jest.fn(),
  trackExperimentPrimarySuccess: jest.fn(),
  trackExperimentSecondarySuccess: jest.fn(),
}));

const milestone = (bonusType: string) => ({
  id: 1, userId: 1, userCardId: 1, milestoneId: 1, description: 'Spend 3L', thresholdType: 'annual_spend',
  thresholdValue: 300000, bonusType, bonusValue: 2500, currentValue: 11000, isAchieved: false,
  periodStart: new Date(), periodEnd: new Date(Date.now() + 5 * 86_400_000), progress: 0.04, remaining: 289000,
});

const clients: QueryClient[] = [];
afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
});

async function nudgesFor(merchant: string, category: string, bonusType = 'points') {
  mockMilestones = [milestone(bonusType)];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  clients.push(client);
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useRecommendations(5, merchant, category, 'online', 1000, 1, null), { wrapper });
  await waitFor(() => expect(result.current.recommendations.length + result.current.missingRuleCards.length).toBeGreaterThan(0));
  return result.current.deadlineNudges;
}

describe('milestone deadline alerts', () => {
  it('shows one where the spend counts towards the milestone', async () => {
    expect(await nudgesFor('Swiggy', 'dining')).toHaveLength(1);
  });

  it('shows none for fuel, which Axis excludes from Atlas milestones', async () => {
    expect(await nudgesFor('Indian Oil', 'fuel')).toHaveLength(0);
  });

  it('still shows a personal goal, which the bank rules do not limit', async () => {
    expect(await nudgesFor('Indian Oil', 'fuel', 'tracking_goal')).toHaveLength(1);
  });
});
