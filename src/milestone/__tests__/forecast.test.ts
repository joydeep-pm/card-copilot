import { buildMilestoneForecasts, buildMilestoneStrategies, forecastMilestone } from '@/milestone/forecast';
import type { MilestoneWithProgress } from '@/milestone/types';

function makeMilestone(overrides: Partial<MilestoneWithProgress>): MilestoneWithProgress {
  return {
    id: 1,
    userCardId: 10,
    milestoneDefId: 20,
    period: '2026-02',
    periodStart: new Date('2026-02-01T00:00:00.000Z'),
    periodEnd: new Date('2026-02-28T23:59:59.000Z'),
    currentValue: 20000,
    thresholdValue: 100000,
    isAchieved: false,
    lastUpdated: new Date('2026-02-12T00:00:00.000Z'),
    type: 'spend_threshold',
    threshold: 100000,
    bonusType: 'cashback',
    bonusValue: 1000,
    periodType: 'monthly',
    description: 'Spend 1L in a month',
    cardId: 30,
    ...overrides,
  };
}

describe('forecastMilestone', () => {
  it('marks milestone as at_risk when current pace is below required pace', () => {
    const milestone = makeMilestone({ currentValue: 15000, thresholdValue: 100000 });
    const forecast = forecastMilestone(milestone, new Date('2026-02-20T00:00:00.000Z'));

    expect(forecast.riskLevel).toBe('at_risk');
    expect(forecast.paceRequiredPerDay).toBeGreaterThan(forecast.paceCurrentPerDay);
    expect(forecast.remainingValue).toBe(85000);
  });

  it('marks milestone as on_track when pace is sufficient', () => {
    const milestone = makeMilestone({ currentValue: 70000, thresholdValue: 100000 });
    const forecast = forecastMilestone(milestone, new Date('2026-02-20T00:00:00.000Z'));

    expect(forecast.riskLevel).toBe('on_track');
    expect(forecast.completionProbability).toBeGreaterThanOrEqual(0.95);
  });
});

describe('buildMilestoneForecasts and strategies', () => {
  it('returns only unachieved milestones and generates weekly guidance', () => {
    const input = [
      makeMilestone({ id: 1, userCardId: 100, currentValue: 25000, thresholdValue: 100000 }),
      makeMilestone({ id: 2, userCardId: 101, isAchieved: true, currentValue: 100000, thresholdValue: 100000 }),
      makeMilestone({ id: 3, userCardId: 102, currentValue: 50000, thresholdValue: 120000 }),
    ];

    const forecasts = buildMilestoneForecasts(input, new Date('2026-02-20T00:00:00.000Z'));
    expect(forecasts.some((item) => item.milestoneId === 2)).toBe(false);
    expect(forecasts.length).toBe(2);

    const strategies = buildMilestoneStrategies(forecasts, { limit: 2 });
    expect(strategies.length).toBeLessThanOrEqual(2);
    strategies.forEach((item) => {
      expect(item.amountNeededPerDay).toBeGreaterThanOrEqual(0);
      expect(item.amountNeededThisWeek).toBeGreaterThanOrEqual(0);
    });
  });
});
