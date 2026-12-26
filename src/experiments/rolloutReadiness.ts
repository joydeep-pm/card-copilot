import type { ExperimentDefinition } from '@/experiments/assignment';
import type { ExperimentTelemetryReport } from '@/experiments/reporting';

export interface ExperimentRolloutReadiness {
  experimentKey: string;
  readiness: 'not_ready' | 'limited' | 'ready';
  status: 'pass' | 'warn' | 'fail';
  blockers: string[];
  warnings: string[];
  recommendation: string;
}

export function buildExperimentRolloutReadiness(input: {
  definition: ExperimentDefinition;
  report: ExperimentTelemetryReport;
  minExposuresForLimited?: number;
  minExposuresForReady?: number;
}): ExperimentRolloutReadiness {
  const minLimited = Math.max(1, input.minExposuresForLimited ?? 25);
  const minReady = Math.max(minLimited, input.minExposuresForReady ?? 100);
  const blockers: string[] = [];
  const warnings: string[] = [];

  const issueKeys = new Set(input.report.issues.map((x) => x.key));
  const hasError = input.report.issues.some((x) => x.severity === 'error') || input.report.status === 'fail';

  if (hasError) blockers.push('Resolve error-severity telemetry issues before rollout.');
  if (issueKeys.has('unknown_variant')) blockers.push('Telemetry contains unknown variants; fix instrumentation before rollout.');
  if (input.report.totalExposures < minLimited) blockers.push(`Need at least ${minLimited} exposures to evaluate rollout safely.`);

  if (issueKeys.has('low_sample_size') && input.report.totalExposures >= minLimited) {
    warnings.push('Telemetry sample is still small for confidence; limit exposure if rolling out.');
  }
  if (issueKeys.has('exposure_skew')) warnings.push('Exposure distribution deviates from expected weights.');
  if (input.report.status === 'warn' && !issueKeys.has('exposure_skew') && !issueKeys.has('low_sample_size')) {
    warnings.push('Review non-blocking telemetry warnings before widening rollout.');
  }

  let readiness: ExperimentRolloutReadiness['readiness'] = 'not_ready';
  if (blockers.length === 0 && input.report.totalExposures >= minReady && input.report.status === 'pass') {
    readiness = 'ready';
  } else if (blockers.length === 0) {
    readiness = 'limited';
  }

  const recommendation =
    readiness === 'ready'
      ? 'Eligible for broader rollout; continue monitoring skew and conversions.'
      : readiness === 'limited'
        ? 'Run a limited rollout and collect more exposures before broad enablement.'
        : 'Do not roll out yet; fix blockers and gather a minimum safe sample.';

  return {
    experimentKey: input.definition.key,
    readiness,
    status: input.report.status,
    blockers,
    warnings,
    recommendation,
  };
}

export function buildExperimentPortfolioReadiness(input: {
  definitions: ExperimentDefinition[];
  reports: ExperimentTelemetryReport[];
}): {
  generatedAt: number;
  totals: { total: number; ready: number; limited: number; notReady: number };
  results: ExperimentRolloutReadiness[];
} {
  const reportMap = new Map(input.reports.map((r) => [r.experimentKey, r]));
  const results = input.definitions.map((definition) => {
    const report = reportMap.get(definition.key);
    if (!report) {
      return {
        experimentKey: definition.key,
        readiness: 'not_ready' as const,
        status: 'warn' as const,
        blockers: ['No telemetry report available for this experiment.'],
        warnings: [],
        recommendation: 'Collect telemetry before considering rollout.',
      };
    }
    return buildExperimentRolloutReadiness({ definition, report });
  });

  return {
    generatedAt: Date.now(),
    totals: {
      total: results.length,
      ready: results.filter((x) => x.readiness === 'ready').length,
      limited: results.filter((x) => x.readiness === 'limited').length,
      notReady: results.filter((x) => x.readiness === 'not_ready').length,
    },
    results,
  };
}
