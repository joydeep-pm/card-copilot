export interface SearchLandingDiscoveryProgramHealthReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  decision: 'rollout' | 'rollout_limited' | 'hold';
  checks: {
    bentoRecentsNearby: 'pass' | 'warn' | 'fail' | 'missing';
    exploreDiscovery: 'pass' | 'warn' | 'fail' | 'missing';
    premiumTileSystem: 'pass' | 'warn' | 'fail' | 'missing';
    rankingPersonalization: 'pass' | 'warn' | 'fail' | 'missing';
  };
  issues: {
    source: 'bento_recents_nearby' | 'explore_discovery' | 'premium_tile_system' | 'ranking_personalization';
    severity: 'warning' | 'error';
    message: string;
  }[];
  recommendedActions: string[];
}

interface HealthCheckInput {
  status: 'pass' | 'warn' | 'fail';
  issues?: { severity: 'warning' | 'error'; message: string }[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildSearchLandingDiscoveryProgramHealthReport(input: {
  bentoRecentsNearby?: HealthCheckInput | null;
  exploreDiscovery?: HealthCheckInput | null;
  premiumTileSystem?: HealthCheckInput | null;
  rankingPersonalization?: HealthCheckInput | null;
  now?: Date;
}): SearchLandingDiscoveryProgramHealthReport {
  const now = input.now ?? new Date();
  const checks: SearchLandingDiscoveryProgramHealthReport['checks'] = {
    bentoRecentsNearby: input.bentoRecentsNearby?.status ?? 'missing',
    exploreDiscovery: input.exploreDiscovery?.status ?? 'missing',
    premiumTileSystem: input.premiumTileSystem?.status ?? 'missing',
    rankingPersonalization: input.rankingPersonalization?.status ?? 'missing',
  };

  const issues: SearchLandingDiscoveryProgramHealthReport['issues'] = [];

  const appendIssues = (
    source: SearchLandingDiscoveryProgramHealthReport['issues'][number]['source'],
    label: string,
    value?: HealthCheckInput | null,
  ) => {
    if (!value) {
      issues.push({ source, severity: 'warning', message: `${label} health report missing.` });
      return;
    }
    (value.issues ?? []).forEach((issue) => {
      issues.push({ source, severity: issue.severity, message: issue.message });
    });
  };

  appendIssues('bento_recents_nearby', 'Search landing recents/nearby bento', input.bentoRecentsNearby);
  appendIssues('explore_discovery', 'Search landing explore discovery', input.exploreDiscovery);
  appendIssues('premium_tile_system', 'Search landing premium tile system', input.premiumTileSystem);
  appendIssues('ranking_personalization', 'Search landing ranking/personalization', input.rankingPersonalization);

  const hasFailCheck = Object.values(checks).some((value) => value === 'fail');
  const hasError = issues.some((issue) => issue.severity === 'error');
  const hasWarnLike = Object.values(checks).some((value) => value === 'warn' || value === 'missing') || issues.some((issue) => issue.severity === 'warning');

  const decision: SearchLandingDiscoveryProgramHealthReport['decision'] = hasError || hasFailCheck
    ? 'hold'
    : hasWarnLike
      ? 'rollout_limited'
      : 'rollout';

  const status: SearchLandingDiscoveryProgramHealthReport['status'] = decision === 'hold'
    ? 'fail'
    : decision === 'rollout_limited'
      ? 'warn'
      : 'pass';

  const recommendedActions = unique([
    ...(checks.bentoRecentsNearby !== 'pass' ? ['Stabilize recents/nearby bento tiles for small-screen Android layouts.'] : []),
    ...(checks.exploreDiscovery !== 'pass' ? ['Tune explore discovery chip/tile prioritization to reduce empty-list dead ends.'] : []),
    ...(checks.premiumTileSystem !== 'pass' ? ['Unify search tile motion/spacing/visual recipe before broad rollout.'] : []),
    ...(checks.rankingPersonalization !== 'pass' ? ['Improve discovery ranking blend quality and guardrail fallback ordering.'] : []),
  ]);

  return {
    generatedAt: now.toISOString(),
    status,
    decision,
    checks,
    issues,
    recommendedActions,
  };
}
