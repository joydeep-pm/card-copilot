import { getRecommendations } from '../engine';
import type { RecommendationInput, UserCardWithDetails } from '../types';
import type { RewardRule } from '@/db/schema';
import type { MilestoneWithProgress } from '@/milestone/types';

describe('Recommendation Engine', () => {
  // Mock user cards
  const mockUserCards: UserCardWithDetails[] = [
    {
      id: 1,
      userId: 1,
      cardDbId: 101,
      displayName: 'HDFC Regalia',
      last4Digits: '1234',
      network: 'Visa',
      isActive: true,
      customRewards: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      issuer: 'HDFC',
      cardName: 'Regalia',
      annualFee: 2500,
    },
    {
      id: 2,
      userId: 1,
      cardDbId: 102,
      displayName: 'SBI Elite',
      last4Digits: '5678',
      network: 'Mastercard',
      isActive: true,
      customRewards: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      issuer: 'SBI',
      cardName: 'Elite',
      annualFee: 4999,
    },
    {
      id: 3,
      userId: 1,
      cardDbId: 103,
      displayName: 'Axis Atlas',
      last4Digits: '9012',
      network: 'Visa',
      isActive: true,
      customRewards: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      // Fictional issuer: the real Atlas follows its published terms, not these test rates.
      issuer: 'Test Bank',
      cardName: 'Atlas',
      annualFee: 10000,
    },
  ];

  describe('Test 1: Basic ranking', () => {
    it('should rank cards by base reward rate correctly', () => {
      // Card 1: 1% base rate
      // Card 2: 2% base rate
      // Card 3: 3% base rate
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'groceries',
          channels: ['online', 'offline'],
          rate: 0.01,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
        {
          id: 2,
          cardId: 102,
          category: 'groceries',
          channels: ['online', 'offline'],
          rate: 0.02,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
        {
          id: 3,
          cardId: 103,
          category: 'groceries',
          channels: ['online', 'offline'],
          rate: 0.03,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
      ];

      const input: RecommendationInput = {
        merchantCategory: 'groceries',
        channel: 'online',
        amount: 1000,
        userCards: mockUserCards,
      };

      const result = getRecommendations(input, rewardRules);

      expect(result.recommendations).toHaveLength(3);
      expect(result.recommendations[0].cardName).toBe('Atlas');
      expect(result.recommendations[0].rank).toBe(1);
      expect(result.recommendations[0].reward.cashValue).toBe(30);
      expect(result.recommendations[0].reward.effectiveRate).toBe(0.03);
    });
  });

  describe('Test 2: Accelerated category rates', () => {
    it('should prioritize category-specific rates over base rates', () => {
      // Card A: 1% base, 5% for dining
      // Card B: 2% base, no dining bonus
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'base',
          channels: ['online', 'offline'],
          rate: 0.01,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
        {
          id: 2,
          cardId: 101,
          category: 'dining',
          channels: ['online', 'offline'],
          rate: 0.05,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 10,
          exclusions: null,
        },
        {
          id: 3,
          cardId: 102,
          category: 'base',
          channels: ['online', 'offline'],
          rate: 0.02,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
      ];

      const input: RecommendationInput = {
        merchantCategory: 'dining',
        channel: 'online',
        amount: 1000,
        userCards: [mockUserCards[0], mockUserCards[1]],
      };

      const result = getRecommendations(input, rewardRules);

      expect(result.recommendations[0].cardName).toBe('Regalia');
      expect(result.recommendations[0].reward.categoryRate).toBe(0.05);
      expect(result.recommendations[0].reward.effectiveRate).toBe(0.05);
      expect(result.recommendations[0].reward.cashValue).toBe(50);
    });
  });

  describe('Test 3: Channel-specific filtering', () => {
    it('should only apply rules when channel matches', () => {
      // Card has 2% for online shopping, only online channel
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'base',
          channels: ['online', 'offline'],
          rate: 0.01,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
        {
          id: 2,
          cardId: 101,
          category: 'online_shopping',
          channels: ['online'], // Online only
          rate: 0.02,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 10,
          exclusions: null,
        },
      ];

      // Test 1: Online channel - should get 2%
      const onlineInput: RecommendationInput = {
        merchantCategory: 'online_shopping',
        channel: 'online',
        amount: 1000,
        userCards: [mockUserCards[0]],
      };

      const onlineResult = getRecommendations(onlineInput, rewardRules);
      expect(onlineResult.recommendations[0].reward.effectiveRate).toBe(0.02);

      // Test 2: Offline channel - should fall back to base 1%
      const offlineInput: RecommendationInput = {
        merchantCategory: 'online_shopping',
        channel: 'offline',
        amount: 1000,
        userCards: [mockUserCards[0]],
      };

      const offlineResult = getRecommendations(offlineInput, rewardRules);
      expect(offlineResult.recommendations[0].reward.effectiveRate).toBe(0.01);
    });
  });

  describe('Test 4: Spend cap population', () => {
    it('should populate cap fields from reward rules', () => {
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'dining',
          channels: ['online', 'offline'],
          rate: 0.05,
          pointValue: 1,
          capType: 'quarterly',
          capAmount: 5000,
          priority: 10,
          exclusions: null,
        },
        {
          id: 2,
          cardId: 102,
          category: 'dining',
          channels: ['online', 'offline'],
          rate: 0.03,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
      ];

      const input: RecommendationInput = {
        merchantCategory: 'dining',
        channel: 'online',
        amount: 1000,
        userCards: [mockUserCards[0], mockUserCards[1]],
      };

      const result = getRecommendations(input, rewardRules);

      // Card A with cap should still rank higher (no actual cap tracking yet in Phase 3)
      expect(result.recommendations[0].cardName).toBe('Regalia');
      expect(result.recommendations[0].reward.capAmount).toBe(5000);
      expect(result.recommendations[0].reward.capType).toBe('quarterly');
      expect(result.recommendations[0].reward.currentCapUsage).toBeNull();
      expect(result.recommendations[0].reward.isNearCap).toBe(false);
      expect(result.recommendations[0].reward.isAtCap).toBe(false);

      // Card B without cap
      expect(result.recommendations[1].reward.capAmount).toBeNull();
      expect(result.recommendations[1].reward.capType).toBeNull();
    });
  });

  describe('Test 4.1: Period cap tracking + MCC accelerators', () => {
    it('should apply monthly cap usage snapshot when available', () => {
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'dining',
          channels: ['online', 'offline'],
          rate: 0.05,
          pointValue: 1,
          capType: 'monthly',
          capAmount: 5000,
          priority: 10,
          exclusions: null,
        },
      ];

      const input: RecommendationInput = {
        merchantCategory: 'dining',
        channel: 'online',
        amount: 1500,
        userCards: [mockUserCards[0]],
        capUsageByUserCardId: {
          1: { monthly: 4200, quarterly: 4200, annual: 4200 },
        },
      };

      const result = getRecommendations(input, rewardRules);
      const reward = result.recommendations[0].reward;
      expect(reward.cashValue).toBe(40);
      expect(reward.isAtCap).toBe(true);
      expect(reward.isNearCap).toBe(false);
      expect(reward.currentCapUsage).toBe(5000);
    });

    it('should mark near-cap for period caps before full exhaustion', () => {
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'dining',
          channels: ['online', 'offline'],
          rate: 0.05,
          pointValue: 1,
          capType: 'monthly',
          capAmount: 5000,
          priority: 10,
          exclusions: null,
        },
      ];

      const input: RecommendationInput = {
        merchantCategory: 'dining',
        channel: 'online',
        amount: 1300,
        userCards: [mockUserCards[0]],
        capUsageByUserCardId: {
          1: { monthly: 2800, quarterly: 2800, annual: 2800 },
        },
      };

      const result = getRecommendations(input, rewardRules);
      const reward = result.recommendations[0].reward;
      expect(reward.cashValue).toBe(65);
      expect(reward.isAtCap).toBe(false);
      expect(reward.isNearCap).toBe(true);
      expect(reward.currentCapUsage).toBe(4100);
    });

    it('should prioritize mcc accelerator category rules when MCC matches', () => {
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'base',
          channels: ['online', 'offline'],
          rate: 0.01,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
        {
          id: 2,
          cardId: 101,
          category: 'dining',
          channels: ['online'],
          rate: 0.03,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 10,
          exclusions: null,
        },
        {
          id: 3,
          cardId: 101,
          category: 'mcc:5812',
          channels: ['online'],
          rate: 0.07,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 20,
          exclusions: null,
        },
      ];

      const result = getRecommendations(
        {
          merchantCategory: 'dining',
          merchantMcc: '5812',
          channel: 'online',
          amount: 1000,
          userCards: [mockUserCards[0]],
        },
        rewardRules
      );

      expect(result.recommendations[0].reward.effectiveRate).toBe(0.07);
      expect(result.recommendations[0].explainability.matchedCategory).toBe('mcc:5812');
      expect(result.recommendations[0].explainability.assumptions).toContain('mcc_accelerator_match');
    });
  });

  describe('Test 5: Top 3 limit', () => {
    it('should return only top 3 cards when more are available', () => {
      const fiveCards: UserCardWithDetails[] = [
        ...mockUserCards,
        {
          id: 4,
          userId: 1,
          cardDbId: 104,
          displayName: 'ICICI Amazon',
          last4Digits: '3456',
          network: 'Visa',
          isActive: true,
          customRewards: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          issuer: 'ICICI',
          cardName: 'Amazon',
          annualFee: 0,
        },
        {
          id: 5,
          userId: 1,
          cardDbId: 105,
          displayName: 'Kotak White',
          last4Digits: '7890',
          network: 'Visa',
          isActive: true,
          customRewards: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          issuer: 'Kotak',
          cardName: 'White',
          annualFee: 1500,
        },
      ];

      const rewardRules: RewardRule[] = [
        { id: 1, cardId: 101, category: 'base', channels: ['online', 'offline'], rate: 0.01, pointValue: 1, capType: null, capAmount: null, priority: 0, exclusions: null },
        { id: 2, cardId: 102, category: 'base', channels: ['online', 'offline'], rate: 0.02, pointValue: 1, capType: null, capAmount: null, priority: 0, exclusions: null },
        { id: 3, cardId: 103, category: 'base', channels: ['online', 'offline'], rate: 0.03, pointValue: 1, capType: null, capAmount: null, priority: 0, exclusions: null },
        { id: 4, cardId: 104, category: 'base', channels: ['online', 'offline'], rate: 0.04, pointValue: 1, capType: null, capAmount: null, priority: 0, exclusions: null },
        { id: 5, cardId: 105, category: 'base', channels: ['online', 'offline'], rate: 0.05, pointValue: 1, capType: null, capAmount: null, priority: 0, exclusions: null },
      ];

      const input: RecommendationInput = {
        merchantCategory: 'base',
        channel: 'online',
        amount: 1000,
        userCards: fiveCards,
      };

      const result = getRecommendations(input, rewardRules);

      expect(result.recommendations).toHaveLength(3);
      expect(result.recommendations[0].cardName).toBe('White'); // 5%
      expect(result.recommendations[1].cardName).toBe('Amazon'); // 4%
      expect(result.recommendations[2].cardName).toBe('Atlas'); // 3%
    });
  });

  describe('Test 6: Explanation generation', () => {
    it('should generate concise explanations with rate and category', () => {
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'dining',
          channels: ['online', 'offline'],
          rate: 0.05,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 10,
          exclusions: null,
        },
      ];

      const input: RecommendationInput = {
        merchantCategory: 'dining',
        channel: 'online',
        amount: 1000,
        userCards: [mockUserCards[0]],
      };

      const result = getRecommendations(input, rewardRules);

      expect(result.recommendations[0].explanation).toMatch(/5(\.0)?%/);
      expect(result.recommendations[0].explanation).toContain('dining');
      expect(result.recommendations[0].expandedDetail).toContain('cashback');
      expect(result.recommendations[0].expandedDetail).toMatch(/5(\.0)?%/);
    });
  });

  describe('Test 7: Reward currency display (points vs cashback)', () => {
    it('should show both native points and INR value', () => {
      // Points-based card: 1 point = 0.25 INR
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'travel',
          channels: ['online', 'offline'],
          rate: 0.04, // 4 points per 100 INR
          pointValue: 0.25, // 1 point = 0.25 INR
          capType: null,
          capAmount: null,
          priority: 10,
          exclusions: null,
        },
      ];

      const input: RecommendationInput = {
        merchantCategory: 'travel',
        channel: 'online',
        amount: 1000,
        userCards: [mockUserCards[0]],
      };

      const result = getRecommendations(input, rewardRules);

      // 1000 * 0.04 = 40 INR cash value
      expect(result.recommendations[0].reward.cashValue).toBe(40);
      // 40 / 0.25 = 160 points
      expect(result.recommendations[0].reward.nativeReward).toBe(160);
      expect(result.recommendations[0].reward.pointValue).toBe(0.25);
      expect(result.recommendations[0].reward.rewardType).toBe('points');
    });
  });

  describe('Test 8: Tiebreaker (stable ordering)', () => {
    it('should break ties by base rate then card name alphabetically', () => {
      // Two cards with same effective rate
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101, // HDFC Regalia
          category: 'base',
          channels: ['online', 'offline'],
          rate: 0.02,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
        {
          id: 2,
          cardId: 102, // SBI Elite
          category: 'base',
          channels: ['online', 'offline'],
          rate: 0.02,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
      ];

      const input: RecommendationInput = {
        merchantCategory: 'base',
        channel: 'online',
        amount: 1000,
        userCards: [mockUserCards[0], mockUserCards[1]],
      };

      const result = getRecommendations(input, rewardRules);

      // Both have same rate, so alphabetical by card name: "Elite" < "Regalia"
      expect(result.recommendations[0].cardName).toBe('Elite');
      expect(result.recommendations[1].cardName).toBe('Regalia');
    });
  });

  describe('Test 9: All base rate (no-win scenario)', () => {
    it('should rank and explain even when no category-specific rules match', () => {
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'base',
          channels: ['online', 'offline'],
          rate: 0.01,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
        {
          id: 2,
          cardId: 102,
          category: 'base',
          channels: ['online', 'offline'],
          rate: 0.015,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
      ];

      const input: RecommendationInput = {
        merchantCategory: 'unknown_category',
        channel: 'online',
        amount: 1000,
        userCards: [mockUserCards[0], mockUserCards[1]],
      };

      const result = getRecommendations(input, rewardRules);

      // Should still rank by base rate
      expect(result.recommendations).toHaveLength(2);
      expect(result.recommendations[0].cardName).toBe('Elite'); // 1.5%
      expect(result.recommendations[0].reward.effectiveRate).toBe(0.015);
      expect(result.recommendations[0].explanation).toBeTruthy();
      expect(result.recommendations[0].explanation.length).toBeGreaterThan(0);
    });
  });

  describe('Test 10: Milestone proximity boosts card ranking', () => {
    it('should rank card with milestone higher than card with better base rate', () => {
      // Card A: 3% rate + milestone at 85%
      // Card B: 5% rate + no milestone
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'groceries',
          channels: ['online', 'offline'],
          rate: 0.03,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
        {
          id: 2,
          cardId: 102,
          category: 'groceries',
          channels: ['online', 'offline'],
          rate: 0.05,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
      ];

      // Milestone for Card A (HDFC Regalia, id=1) at 85% progress
      const milestones: MilestoneWithProgress[] = [
        {
          id: 1,
          userCardId: 1, // Card A
          milestoneDefId: 1,
          period: '2026-Q1',
          periodStart: new Date('2026-01-01'),
          periodEnd: new Date('2026-03-31'),
          currentValue: 17000,
          thresholdValue: 20000,
          isAchieved: false,
          lastUpdated: new Date(),
          type: 'spend_threshold',
          threshold: 20000,
          bonusType: 'points',
          bonusValue: 1000,
          periodType: 'quarterly',
          description: 'Spend ₹20,000 this quarter for 1,000 bonus points',
          cardId: 101,
        },
      ];

      const input: RecommendationInput = {
        merchantCategory: 'groceries',
        channel: 'online',
        amount: 1000,
        userCards: [mockUserCards[0], mockUserCards[1]],
        milestones,
      };

      const result = getRecommendations(input, rewardRules);

      // With composite scoring:
      // Card A: normalized 3% = 0.15, proximity ~0.4 → (0.15 * 0.6) + (0.4 * 0.4) = 0.09 + 0.16 = 0.25
      // Card B: normalized 5% = 0.25, proximity 0 → (0.25 * 0.6) + (0 * 0.4) = 0.15
      // Card A should rank higher
      expect(result.recommendations[0].cardName).toBe('Regalia');
      expect(result.recommendations[0].reward.milestoneProximity).toBeGreaterThan(0.3);
      expect(result.recommendations[0].reward.milestoneProgressPct).toBe(85);
      expect(result.recommendations[1].cardName).toBe('Elite');
    });
  });

  describe('Test 11: No milestones = Phase 3 behavior unchanged', () => {
    it('should produce identical results to Phase 3 when milestones array is empty', () => {
      // Same setup as Test 1
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'groceries',
          channels: ['online', 'offline'],
          rate: 0.01,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
        {
          id: 2,
          cardId: 102,
          category: 'groceries',
          channels: ['online', 'offline'],
          rate: 0.02,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
        {
          id: 3,
          cardId: 103,
          category: 'groceries',
          channels: ['online', 'offline'],
          rate: 0.03,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
      ];

      const input: RecommendationInput = {
        merchantCategory: 'groceries',
        channel: 'online',
        amount: 1000,
        userCards: mockUserCards,
        milestones: [], // Empty milestones
      };

      const result = getRecommendations(input, rewardRules);

      // Should rank by effective rate (Phase 3 behavior)
      expect(result.recommendations).toHaveLength(3);
      expect(result.recommendations[0].cardName).toBe('Atlas'); // 3%
      expect(result.recommendations[1].cardName).toBe('Elite'); // 2%
      expect(result.recommendations[2].cardName).toBe('Regalia'); // 1%
      // Milestone fields should be zeros/null
      expect(result.recommendations[0].reward.milestoneProximity).toBe(0);
      expect(result.recommendations[0].reward.milestoneDescription).toBeNull();
    });
  });

  describe('Test 12: Milestone explanation appears in recommendation', () => {
    it('should include milestone nudge text when milestone is active', () => {
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'dining',
          channels: ['online', 'offline'],
          rate: 0.05,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 10,
          exclusions: null,
        },
      ];

      const milestones: MilestoneWithProgress[] = [
        {
          id: 1,
          userCardId: 1,
          milestoneDefId: 1,
          period: '2026-Q1',
          periodStart: new Date('2026-01-01'),
          periodEnd: new Date('2026-03-31'),
          currentValue: 15000,
          thresholdValue: 20000,
          isAchieved: false,
          lastUpdated: new Date(),
          type: 'spend_threshold',
          threshold: 20000,
          bonusType: 'points',
          bonusValue: 1000,
          periodType: 'quarterly',
          description: 'Spend ₹20,000 this quarter for 1,000 bonus points',
          cardId: 101,
        },
      ];

      const input: RecommendationInput = {
        merchantCategory: 'dining',
        channel: 'online',
        amount: 1000,
        userCards: [mockUserCards[0]],
        milestones,
      };

      const result = getRecommendations(input, rewardRules);

      // Concise explanation should contain milestone nudge
      expect(result.recommendations[0].explanation).toContain('away from');
      expect(result.recommendations[0].explanation).toContain('bonus');

      // Expanded detail should contain milestone section
      expect(result.recommendations[0].expandedDetail).toContain('Milestone:');
      expect(result.recommendations[0].expandedDetail).toContain('Progress:');
      expect(result.recommendations[0].expandedDetail).toContain('75%');
    });
  });

  describe('Test 13: Confidence and explainability payload', () => {
    it('should not claim high confidence for a merchant match without issuer evidence', () => {
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'base',
          channels: ['online', 'offline'],
          rate: 0.01,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 0,
          exclusions: null,
        },
      ];

      const input: RecommendationInput = {
        merchantCategory: 'dining',
        channel: 'online',
        amount: 2000,
        userCards: [mockUserCards[0]],
      };

      const merchantRules = [
        {
          id: 1,
          source: 'kimi_workbook',
          issuer: 'HDFC',
          cardName: 'Regalia',
          cardId: 101,
          merchantKey: 'swiggy',
          merchantLabel: 'Swiggy',
          channel: 'online',
          rate: 0.08,
          pointValue: 1,
          capText: null,
          rawEarnRate: '8%',
          parseStatus: 'parsed',
          isScoreable: true,
          priority: 999,
          metadata: null,
          createdAt: new Date(),
        },
      ];

      const result = getRecommendations(input, rewardRules, merchantRules);
      expect(result.recommendations[0].confidence.band).toBe('medium');
      expect(result.recommendations[0].explainability.assumptions).toContain('issuer_terms_unverified');
      expect(result.recommendations[0].explainability.ruleSource).toBe('merchant_matrix');
      expect(result.recommendations[0].explainability.ruleFingerprint).toBe('matrix:kimi_workbook:1:parsed:0.08');
      expect(result.recommendations[0].explainability.ruleProvenance).toMatchObject({
        source: 'merchant_matrix',
        sourceId: 'merchant_matrix:swiggy',
        sourceVersion: 'matrix:kimi_workbook:1:parsed:0.08',
      });
    });

    it('should apply transaction caps to reward value when configured', () => {
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'dining',
          channels: ['online'],
          rate: 0.1,
          pointValue: 1,
          capType: 'transaction',
          capAmount: 1000,
          priority: 10,
          exclusions: null,
        },
      ];

      const input: RecommendationInput = {
        merchantCategory: 'dining',
        channel: 'online',
        amount: 2000,
        userCards: [mockUserCards[0]],
      };

      const result = getRecommendations(input, rewardRules);
      expect(result.recommendations[0].reward.cashValue).toBe(100);
      expect(result.recommendations[0].reward.isAtCap).toBe(true);
      expect(result.recommendations[0].explainability.ruleFingerprint).toMatch(/^rv_[a-f0-9]{8}$/);
      expect(result.recommendations[0].explainability.ruleProvenance).toMatchObject({
        source: 'db_rule',
        sourceId: 'db_rule:1',
      });
    });

    it('should apply active promo boost with expiry-aware explainability output', () => {
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'dining',
          channels: ['online'],
          rate: 0.05,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 10,
          exclusions: null,
        },
      ];

      const input: RecommendationInput = {
        merchantCategory: 'dining',
        channel: 'online',
        amount: 1000,
        userCards: [mockUserCards[0]],
        activePromoOffer: {
          bonusRate: 0.02,
          confidence: 0.91,
          expiresAt: '2026-03-05T00:00:00.000Z',
          expiresInDays: 5,
          reasons: ['promo_keywords', 'promo_rate_pct'],
        },
      };

      const result = getRecommendations(input, rewardRules);
      const rec = result.recommendations[0];
      expect(rec.reward.effectiveRate).toBe(0.07);
      expect(rec.reward.cashValue).toBe(70);
      expect(rec.reward.promoBoostRate).toBe(0.02);
      expect(rec.reward.promoExpiresAt).toBe('2026-03-05T00:00:00.000Z');
      expect(rec.confidence.reasons).toContain('promo_detected');
      expect(rec.explanation).toContain('Promo +2.0%');
      expect(rec.expandedDetail).toContain('Promo boost: +2.0%');
    });

    it('should apply conditional reward expressions when branch conditions match', () => {
      const rewardRules: RewardRule[] = [
        {
          id: 1,
          cardId: 101,
          category: 'dining',
          channels: ['online'],
          rate: 0.03,
          pointValue: 1,
          capType: null,
          capAmount: null,
          priority: 10,
          exclusions: {
            conditionalRates: [
              {
                when: {
                  allOf: [
                    { channels: ['online'] },
                    { mccs: ['5812'] },
                  ],
                  minAmount: 1000,
                },
                rate: 0.08,
                capType: 'transaction',
                capAmount: 1500,
              },
            ],
          } as any,
        },
      ];

      const result = getRecommendations(
        {
          merchantCategory: 'dining',
          merchantMcc: '5812',
          channel: 'online',
          amount: 2000,
          userCards: [mockUserCards[0]],
        },
        rewardRules
      );

      const reward = result.recommendations[0].reward;
      expect(reward.effectiveRate).toBe(0.08);
      expect(reward.cashValue).toBe(120);
      expect(reward.capType).toBe('transaction');
      expect(result.recommendations[0].explainability.assumptions).toContain('conditional_expression_match');
    });
  });
});
