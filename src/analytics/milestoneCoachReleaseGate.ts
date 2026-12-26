import type { MilestoneProgramHealthReport } from '@/milestone/programHealth';
import type { ExperimentProgramHealthReport } from '@/experiments/programHealth';
import type { MilestoneForecastQualityReport, MilestoneActionPlan } from '@/milestone/insights';
import type { ScheduledMilestoneNudgesResult } from '@/milestone/nudgeScheduler';

export interface MilestoneCoachReleaseGateReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  decision: 'enable' | 'enable_limited' | 'hold';
  checks: {
    milestoneProgram: 'pass' | 'warn' | 'fail' | 'missing';
    experimentsProgram: 'pass' | 'warn' | 'fail' | 'missing';
    forecastQuality: 'pass' | 'warn' | 'fail' | 'missing';
    actionPlan: 'pass' | 'warn' | 'fail' | 'missing';
    nudgeScheduling: 'pass' | 'warn' | 'fail' | 'missing';
  };
  issues: { source: 'milestone_program' | 'experiments_program' | 'forecast_quality' | 'action_plan' | 'nudge_scheduling'; severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildMilestoneCoachReleaseGateReport(input: {
  milestoneProgram?: MilestoneProgramHealthReport | null;
  experimentsProgram?: ExperimentProgramHealthReport | null;
  forecastQuality?: MilestoneForecastQualityReport | null;
  actionPlan?: MilestoneActionPlan | null;
  nudgeScheduling?: ScheduledMilestoneNudgesResult | null;
  now?: Date;
}): MilestoneCoachReleaseGateReport {
  const now = input.now ?? new Date();
  const forecastQualityStatus: 'pass' | 'warn' | 'fail' | 'missing' = !input.forecastQuality
    ? 'missing'
    : input.forecastQuality.totalForecasts === 0
      ? 'warn'
      : input.forecastQuality.atRiskDueSoonCount > 0 && input.forecastQuality.avgCompletionProbability < 0.5
        ? 'warn'
        : 'pass';
  const actionPlanStatus: 'pass' | 'warn' | 'fail' | 'missing' = !input.actionPlan
    ? 'missing'
    : input.actionPlan.totalCandidates === 0
      ? 'warn'
      : 'pass';
  const nudgeSchedulingStatus: 'pass' | 'warn' | 'fail' | 'missing' = !input.nudgeScheduling
    ? 'missing'
    : input.nudgeScheduling.deliver.length === 0 && input.nudgeScheduling.suppressed.length > 0
      ? 'warn'
      : 'pass';

  const checks: MilestoneCoachReleaseGateReport['checks'] = {
    milestoneProgram: input.milestoneProgram?.status ?? 'missing',
    experimentsProgram: input.experimentsProgram?.status ?? 'missing',
    forecastQuality: forecastQualityStatus,
    actionPlan: actionPlanStatus,
    nudgeScheduling: nudgeSchedulingStatus,
  };

  const issues: MilestoneCoachReleaseGateReport['issues'] = [];
  if (!input.milestoneProgram) issues.push({ source: 'milestone_program', severity: 'warning', message: 'Milestone program health report missing.' });
  else input.milestoneProgram.issues.forEach((i) => issues.push({ source: 'milestone_program', severity: i.severity, message: i.message }));

  if (!input.experimentsProgram) issues.push({ source: 'experiments_program', severity: 'warning', message: 'Experiment program health report missing.' });
  else input.experimentsProgram.issues.forEach((i) => issues.push({ source: 'experiments_program', severity: i.severity, message: i.message }));

  if (!input.forecastQuality) {
    issues.push({ source: 'forecast_quality', severity: 'warning', message: 'Milestone forecast quality snapshot missing.' });
  } else {
    if (input.forecastQuality.totalForecasts === 0) issues.push({ source: 'forecast_quality', severity: 'warning', message: 'No milestone forecasts available for coach decisions.' });
    if (input.forecastQuality.atRiskDueSoonCount > 0 && input.forecastQuality.avgCompletionProbability < 0.5) {
      issues.push({ source: 'forecast_quality', severity: 'warning', message: 'At-risk due-soon milestones exist with low average completion probability.' });
    }
  }

  if (!input.actionPlan) {
    issues.push({ source: 'action_plan', severity: 'warning', message: 'Milestone action plan missing.' });
  } else if (input.actionPlan.totalCandidates === 0) {
    issues.push({ source: 'action_plan', severity: 'warning', message: 'Milestone action plan produced no actionable items.' });
  }

  if (!input.nudgeScheduling) {
    issues.push({ source: 'nudge_scheduling', severity: 'warning', message: 'Milestone nudge scheduling result missing.' });
  } else if (input.nudgeScheduling.deliver.length === 0 && input.nudgeScheduling.suppressed.length > 0) {
    issues.push({ source: 'nudge_scheduling', severity: 'warning', message: 'All milestone nudges were suppressed in scheduling simulation.' });
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warning');
  const decision: MilestoneCoachReleaseGateReport['decision'] = hasError ? 'hold' : hasWarn ? 'enable_limited' : 'enable';
  const status: MilestoneCoachReleaseGateReport['status'] = decision === 'hold' ? 'fail' : decision === 'enable_limited' ? 'warn' : 'pass';

  const recommendedActions = unique([
    ...(checks.milestoneProgram !== 'pass' ? ['Resolve milestone coverage/forecast/nudge audit warnings before broad coach rollout.'] : []),
    ...(checks.experimentsProgram !== 'pass' ? ['Keep milestone coaching experiments constrained until experiment program health is green.'] : []),
    ...(checks.actionPlan !== 'pass' ? ['Improve milestone strategy/action-plan generation so the coach always produces actionable guidance.'] : []),
    ...(checks.nudgeScheduling !== 'pass' ? ['Tune nudge cooldown/escalation scheduling to avoid zero-delivery outcomes.'] : []),
  ]);

  return { generatedAt: now.toISOString(), status, decision, checks, issues, recommendedActions };
}
