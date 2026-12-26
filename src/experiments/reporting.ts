import type { ExperimentDefinition } from '@/experiments/assignment';

export interface ExperimentTelemetryEvent {
  experimentKey: string;
  variant: string;
  timestamp?: number;
  type: 'exposure' | 'primary_success' | 'secondary_success';
}

export interface ExperimentVariantTelemetrySummary {
  variant: string;
  exposures: number;
  primarySuccesses: number;
  secondarySuccesses: number;
  primaryConversionPct: number;
  secondaryConversionPct: number;
  expectedWeightPct: number | null;
  exposureSharePct: number;
}

export interface ExperimentTelemetryReport {
  experimentKey: string;
  totalEvents: number;
  totalExposures: number;
  variants: ExperimentVariantTelemetrySummary[];
  issues: {
    key: 'unknown_variant' | 'low_sample_size' | 'exposure_skew';
    severity: 'warning' | 'error';
    message: string;
  }[];
  status: 'pass' | 'warn' | 'fail';
}

function pct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Number(((numerator / denominator) * 100).toFixed(1));
}

export function buildExperimentTelemetryReport(input: {
  definition: ExperimentDefinition;
  events: ExperimentTelemetryEvent[];
  minExposureSample?: number;
  skewTolerancePct?: number;
}): ExperimentTelemetryReport {
  const { definition } = input;
  const minExposureSample = Math.max(1, input.minExposureSample ?? 30);
  const skewTolerancePct = Math.max(5, input.skewTolerancePct ?? 20);
  const variantMap = new Map<string, ExperimentVariantTelemetrySummary>();
  const issues: ExperimentTelemetryReport['issues'] = [];

  for (const variant of definition.variants) {
    variantMap.set(variant.key, {
      variant: variant.key,
      exposures: 0,
      primarySuccesses: 0,
      secondarySuccesses: 0,
      primaryConversionPct: 0,
      secondaryConversionPct: 0,
      expectedWeightPct: null,
      exposureSharePct: 0,
    });
  }

  let totalExposures = 0;
  let totalEvents = 0;
  const unknownVariantCounts = new Map<string, number>();

  for (const event of input.events) {
    if (event.experimentKey !== definition.key) continue;
    totalEvents += 1;

    const variant = variantMap.get(event.variant);
    if (!variant) {
      unknownVariantCounts.set(event.variant, (unknownVariantCounts.get(event.variant) ?? 0) + 1);
      continue;
    }
    if (event.type === 'exposure') {
      variant.exposures += 1;
      totalExposures += 1;
    } else if (event.type === 'primary_success') {
      variant.primarySuccesses += 1;
    } else if (event.type === 'secondary_success') {
      variant.secondarySuccesses += 1;
    }
  }

  const totalWeight = definition.variants.reduce((sum, variant) => sum + Math.max(0, variant.weight), 0);
  const variants = [...variantMap.values()].map((variantSummary) => {
    const def = definition.variants.find((variant) => variant.key === variantSummary.variant);
    const expectedWeightPct = def && totalWeight > 0 ? pct(def.weight, totalWeight) : null;
    const exposureSharePct = pct(variantSummary.exposures, Math.max(1, totalExposures));
    return {
      ...variantSummary,
      expectedWeightPct,
      exposureSharePct,
      primaryConversionPct: pct(variantSummary.primarySuccesses, Math.max(1, variantSummary.exposures)),
      secondaryConversionPct: pct(variantSummary.secondarySuccesses, Math.max(1, variantSummary.exposures)),
    };
  });

  if (unknownVariantCounts.size > 0) {
    issues.push({
      key: 'unknown_variant',
      severity: 'warning',
      message: `Unknown variants seen in telemetry: ${[...unknownVariantCounts.keys()].join(', ')}`,
    });
  }

  if (totalExposures > 0 && totalExposures < minExposureSample) {
    issues.push({
      key: 'low_sample_size',
      severity: 'warning',
      message: `Low exposure sample size (${totalExposures} < ${minExposureSample}).`,
    });
  }

  for (const variant of variants) {
    if (variant.expectedWeightPct == null || totalExposures === 0) continue;
    const diff = Math.abs(variant.exposureSharePct - variant.expectedWeightPct);
    if (diff > skewTolerancePct) {
      issues.push({
        key: 'exposure_skew',
        severity: diff > skewTolerancePct * 1.5 ? 'error' : 'warning',
        message: `${variant.variant} exposure share deviates by ${diff.toFixed(1)} points from expected weight.`,
      });
    }
  }

  const status =
    issues.some((issue) => issue.severity === 'error')
      ? 'fail'
      : issues.length > 0
        ? 'warn'
        : 'pass';

  return {
    experimentKey: definition.key,
    totalEvents,
    totalExposures,
    variants: variants.sort((a, b) => b.exposures - a.exposures || a.variant.localeCompare(b.variant)),
    issues,
    status,
  };
}
