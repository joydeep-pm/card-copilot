import { buildMilestoneActionPlan, buildMilestoneForecastQualityReport } from '@/milestone/insights';
import type { MilestoneForecast } from '@/milestone/forecast';

function makeForecast(overrides: Partial<MilestoneForecast>): MilestoneForecast {
  return {
    milestoneId: 1,
    userCardId: 100,
    description: 'Spend target',
    currentValue: 20000,
    thresholdValue: 100000,
    remainingValue: 80000,
    daysRemaining: 10,
    elapsedDays: 20,
    totalDays: 30,
    paceRequiredPerDay: 8000,
    paceCurrentPerDay: 1000,
    projectedFinalValue: 30000,
    projectedGap: 70000,
    completionProbability: 0.22,
    riskLevel: 'at_risk',
    ...overrides,
  };
}

describe('milestone insights helpers', () => {
  it('builds forecast quality report with counts and top risk ids', () => {
    const report = buildMilestoneForecastQualityReport([
      makeForecast({ milestoneId: 10, riskLevel: 'on_track', completionProbability: 0.96, projectedGap: 0, daysRemaining: 15 }),
      makeForecast({ milestoneId: 11, riskLevel: 'watch', completionProbability: 0.72, projectedGap: 10000, daysRemaining: 5 }),
      makeForecast({ milestoneId: 12, riskLevel: 'at_risk', completionProbability: 0.2, projectedGap: 50000, daysRemaining: 3 }),
    ]);

    expect(report.totalForecasts).toBe(3);
    expect(report.countsByRisk.on_track).toBe(1);
    expect(report.countsByRisk.watch).toBe(1);
    expect(report.countsByRisk.at_risk).toBe(1);
    expect(report.dueSoonCount).toBe(2);
    expect(report.atRiskDueSoonCount).toBe(2);
    expect(report.topRiskMilestoneIds[0]).toBe(12);
  });

  it('builds prioritized action plan with cadence and rationale', () => {
    const plan = buildMilestoneActionPlan(
      [
        makeForecast({ milestoneId: 20, userCardId: 501, description: 'Atlas quarterly', riskLevel: 'watch', completionProbability: 0.75, projectedGap: 20000, remainingValue: 25000, daysRemaining: 12, paceRequiredPerDay: 2100 }),
        makeForecast({ milestoneId: 21, userCardId: 502, description: 'Live+ monthly', riskLevel: 'at_risk', completionProbability: 0.25, projectedGap: 60000, remainingValue: 70000, daysRemaining: 6, paceRequiredPerDay: 11667 }),
      ],
      { now: new Date('2026-02-24T18:00:00.000Z') }
    );

    expect(plan.generatedAt).toBe('2026-02-24T18:00:00.000Z');
    expect(plan.totalCandidates).toBe(2);
    expect(plan.items[0].milestoneId).toBe(21);
    expect(plan.items[0].suggestedCadence).toBe('daily');
    expect(plan.items[0].rationale).toContain('Projected shortfall');
    expect(plan.items[1].suggestedCadence).toMatch(/weekly|alternate_days/);
  });
});

