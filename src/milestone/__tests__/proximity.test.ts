import { calculateMilestoneProximity } from '../proximity';
import type { MilestoneWithProgress } from '../types';

describe('Milestone Proximity Calculation', () => {
  // Helper to create milestone with progress
  const createMilestone = (
    currentValue: number,
    thresholdValue: number,
    bonusValue: number,
    isAchieved: boolean = false
  ): MilestoneWithProgress => ({
    id: 1,
    userCardId: 1,
    milestoneDefId: 1,
    period: '2026-Q1',
    periodStart: new Date('2026-01-01'),
    periodEnd: new Date('2026-03-31'),
    currentValue,
    thresholdValue,
    isAchieved,
    lastUpdated: new Date(),
    type: 'spend_threshold',
    threshold: thresholdValue,
    bonusType: 'points',
    bonusValue,
    periodType: 'quarterly',
    description: `Spend ₹${thresholdValue.toLocaleString('en-IN')} this quarter for ${bonusValue} bonus points`,
    cardId: 101,
  });

  describe('Test 1: Empty milestones array', () => {
    it('should return proximity 0 for graceful fallback', () => {
      const result = calculateMilestoneProximity([], 1000);

      expect(result.proximity).toBe(0);
      expect(result.progressPct).toBe(0);
      expect(result.remaining).toBe(0);
      expect(result.bonusValue).toBe(0);
      expect(result.milestoneDescription).toBeNull();
    });
  });

  describe('Test 2: Single milestone at 85% progress', () => {
    it('should return high proximity (>= 0.4 from progress component)', () => {
      // 85% progress: 17,000 out of 20,000
      const milestone = createMilestone(17000, 20000, 1000);
      const result = calculateMilestoneProximity([milestone], 1000);

      expect(result.proximity).toBeGreaterThanOrEqual(0.4);
      expect(result.progressPct).toBe(85);
      expect(result.remaining).toBe(3000);
      expect(result.bonusValue).toBe(1000);
      expect(result.milestoneDescription).toBeTruthy();
    });
  });

  describe('Test 3: Single milestone at 30% progress', () => {
    it('should return low proximity (0 from progress component)', () => {
      // 30% progress: 6,000 out of 20,000
      const milestone = createMilestone(6000, 20000, 1000);
      const result = calculateMilestoneProximity([milestone], 1000);

      // Progress < 50% → 0 from progress component
      // Transaction impact: 1000 / 14000 = 7% < 25% → 0
      // Bonus value: 1000 / 1000 * 0.1 = 0.1 (capped at 0.3)
      expect(result.proximity).toBeLessThanOrEqual(0.1);
      expect(result.progressPct).toBe(30);
      expect(result.remaining).toBe(14000);
    });
  });

  describe('Test 4: Transaction covers 60% of remaining distance', () => {
    it('should get transaction impact boost (>= 0.15)', () => {
      // 70% progress: 14,000 out of 20,000, remaining = 6,000
      // Transaction: 4,000 (66% of remaining)
      const milestone = createMilestone(14000, 20000, 1000);
      const result = calculateMilestoneProximity([milestone], 4000);

      // Progress 70% (50-80 range) → 0.2
      // Transaction impact: 4000 / 6000 = 66% >= 50% → 0.3
      // Bonus value: 1000 / 4000 * 0.1 = 0.025
      // Total: 0.2 + 0.3 + 0.025 = 0.525
      expect(result.proximity).toBeGreaterThanOrEqual(0.5);
      expect(result.progressPct).toBe(70);
      expect(result.remaining).toBe(6000);
    });
  });

  describe('Test 5: High bonus value relative to transaction', () => {
    it('should increase proximity via bonus component', () => {
      // 75% progress: 15,000 out of 20,000
      // High bonus: 5,000 points for transaction of 500
      const milestone = createMilestone(15000, 20000, 5000);
      const result = calculateMilestoneProximity([milestone], 500);

      // Progress 75% (50-80 range) → 0.2
      // Transaction impact: 500 / 5000 = 10% < 25% → 0
      // Bonus value: 5000 / 500 * 0.1 = 1.0, capped at 0.3
      // Total: 0.2 + 0 + 0.3 = 0.5
      expect(result.proximity).toBeGreaterThanOrEqual(0.5);
      expect(result.bonusValue).toBe(5000);
    });
  });

  describe('Test 6: Already-achieved milestone is skipped', () => {
    it('should skip achieved milestone and pick next unachieved one', () => {
      const achievedMilestone = createMilestone(20000, 20000, 1000, true);
      const unachievedMilestone = createMilestone(5000, 10000, 500, false);

      const result = calculateMilestoneProximity([achievedMilestone, unachievedMilestone], 1000);

      // Should use unachievedMilestone (50% progress)
      expect(result.progressPct).toBe(50);
      expect(result.remaining).toBe(5000);
      expect(result.bonusValue).toBe(500);
    });
  });

  describe('Test 7: Multiple milestones picks highest progress unachieved', () => {
    it('should pick milestone with highest progress percentage', () => {
      const milestone30pct = createMilestone(3000, 10000, 500, false);
      const milestone70pct = createMilestone(14000, 20000, 1000, false);
      const milestone50pct = createMilestone(5000, 10000, 800, false);

      const result = calculateMilestoneProximity([milestone30pct, milestone70pct, milestone50pct], 1000);

      // Should pick milestone70pct (70% progress)
      expect(result.progressPct).toBe(70);
      expect(result.remaining).toBe(6000);
      expect(result.bonusValue).toBe(1000);
    });
  });

  describe('Test 8: Proximity capped at 1.0', () => {
    it('should cap proximity at 1.0 even with all components maxed', () => {
      // 95% progress: 19,000 out of 20,000
      // Transaction: 10,000 (covers remaining 10x over)
      // High bonus: 10,000
      const milestone = createMilestone(19000, 20000, 10000);
      const result = calculateMilestoneProximity([milestone], 10000);

      // All components maxed, but should cap at 1.0
      expect(result.proximity).toBeLessThanOrEqual(1.0);
      expect(result.progressPct).toBe(95);
    });
  });
});
