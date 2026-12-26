import React from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useRecommendations } from '../useRecommendations';

jest.mock('use-debounce', () => ({ useDebounce: (value: unknown) => [value] }));
jest.mock('../useUserCards', () => ({
  useUserCards: () => ({
    data: [
      {
        id: 1, userId: 1, cardDbId: 101, displayName: 'Test Card', last4Digits: '1234', network: 'Visa',
        isActive: true, customRewards: null, createdAt: new Date(), updatedAt: new Date(),
        issuer: 'HDFC', cardName: 'Test', annualFee: 0,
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
    { id: 1, cardId: 101, category: 'base', channels: ['online', 'offline'], rate: 0.01, pointValue: 1, capType: null, capAmount: null, priority: 0, exclusions: null },
    { id: 2, cardId: 101, category: 'mcc:5732', channels: ['online', 'offline'], rate: 0.04, pointValue: 1, capType: null, capAmount: null, priority: 0, exclusions: null },
  ],
}));
jest.mock('@/db/operations/merchantRewardMatrix', () => ({ getMerchantRewardMatrixForCards: async () => [] }));
jest.mock('@/db/operations/userCustomRewardRules', () => ({ getCustomRewardRulesForUserCards: async () => [] }));
jest.mock('@/db/operations/milestones', () => ({ getMilestonesForUserCards: async () => [] }));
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

const clients: QueryClient[] = [];
afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
});

function run(mcc: string | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  clients.push(client);
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    () => useRecommendations(5, 'Croma', 'electronics', 'offline', 1000, 1, mcc),
    { wrapper }
  );
}

describe('useRecommendations MCC pass-through', () => {
  it('uses the MCC accelerator when the caller supplies a matching MCC', async () => {
    const { result } = run('5732');
    await waitFor(() => expect(result.current.recommendations.length).toBeGreaterThan(0));
    expect(result.current.recommendations[0].reward.effectiveRate).toBe(0.04);
  });

  it('stays on the base rate when the MCC is unknown', async () => {
    const { result } = run(null);
    await waitFor(() => expect(result.current.recommendations.length).toBeGreaterThan(0));
    expect(result.current.recommendations[0].reward.effectiveRate).toBe(0.01);
  });
});
