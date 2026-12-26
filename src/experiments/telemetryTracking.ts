import { trackAnalyticsEvent } from '@/analytics/events';

interface ExperimentTelemetryTrackingInput {
  experimentKey: string;
  variant: string;
  source?: string;
  payload?: Record<string, unknown>;
  dedupeMs?: number;
}

function normalizeText(value: string): string {
  return value.trim();
}

function buildBasePayload(input: ExperimentTelemetryTrackingInput): Record<string, unknown> {
  const experimentKey = normalizeText(input.experimentKey);
  const variant = normalizeText(input.variant);
  const source = typeof input.source === 'string' ? normalizeText(input.source) : undefined;

  return {
    experimentKey,
    variant,
    ...(source ? { source } : {}),
    ...(input.payload ?? {}),
  };
}

export function trackExperimentExposure(input: ExperimentTelemetryTrackingInput): void {
  trackAnalyticsEvent('experiment_assignment_resolved', buildBasePayload(input), {
    dedupeMs: input.dedupeMs,
  });
}

export function trackExperimentPrimarySuccess(input: ExperimentTelemetryTrackingInput): void {
  trackAnalyticsEvent('experiment_primary_success', buildBasePayload(input), {
    dedupeMs: input.dedupeMs,
  });
}

export function trackExperimentSecondarySuccess(input: ExperimentTelemetryTrackingInput): void {
  trackAnalyticsEvent('experiment_secondary_success', buildBasePayload(input), {
    dedupeMs: input.dedupeMs,
  });
}
