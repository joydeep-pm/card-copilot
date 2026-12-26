import type { AnalyticsEvent } from '@/analytics/events';
import {
  ICO_EXPERIMENT_DEFINITIONS,
  type ExperimentDefinition,
} from '@/experiments/assignment';
import {
  buildExperimentTelemetryReport,
  type ExperimentTelemetryEvent,
  type ExperimentTelemetryReport,
} from '@/experiments/reporting';

type AnalyticsExperimentEventName =
  | 'experiment_assignment_resolved'
  | 'experiment_primary_success'
  | 'experiment_secondary_success';

export interface ExperimentTelemetryPortfolioReport {
  generatedAt: string;
  reports: ExperimentTelemetryReport[];
  summary: {
    experiments: number;
    pass: number;
    warn: number;
    fail: number;
    noExposure: number;
    totalEvents: number;
    totalExposures: number;
  };
}

interface ExtractTelemetryInput {
  events: Pick<AnalyticsEvent, 'name' | 'timestamp' | 'payload'>[];
  dedupeExposureWindowMs?: number;
}

const DEFAULT_EXPOSURE_DEDUPE_MS = 1200;

function normalizePayloadText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

function toTelemetryType(
  name: AnalyticsExperimentEventName,
): ExperimentTelemetryEvent['type'] {
  if (name === 'experiment_primary_success') return 'primary_success';
  if (name === 'experiment_secondary_success') return 'secondary_success';
  return 'exposure';
}

function toExperimentEventName(
  name: string,
): AnalyticsExperimentEventName | null {
  if (
    name === 'experiment_assignment_resolved' ||
    name === 'experiment_primary_success' ||
    name === 'experiment_secondary_success'
  ) {
    return name;
  }
  return null;
}

export function extractExperimentTelemetryEventsFromAnalytics(
  input: ExtractTelemetryInput,
): ExperimentTelemetryEvent[] {
  const dedupeWindowMs = Math.max(
    0,
    input.dedupeExposureWindowMs ?? DEFAULT_EXPOSURE_DEDUPE_MS,
  );
  const lastExposureTimestampByKey = new Map<string, number>();
  const out: ExperimentTelemetryEvent[] = [];

  for (const event of input.events) {
    const eventName = toExperimentEventName(event.name);
    if (!eventName) continue;

    const experimentKey = normalizePayloadText(event.payload.experimentKey);
    const variant = normalizePayloadText(event.payload.variant);
    if (!experimentKey || !variant) continue;

    const telemetryType = toTelemetryType(eventName);
    if (
      telemetryType === 'exposure' &&
      Number.isFinite(event.timestamp) &&
      dedupeWindowMs > 0
    ) {
      const source = normalizePayloadText(event.payload.source) ?? 'unknown';
      const dedupeKey = `${experimentKey}|${variant}|${source}`;
      const currentTimestamp = Math.floor(event.timestamp);
      const previousTimestamp = lastExposureTimestampByKey.get(dedupeKey);
      if (
        typeof previousTimestamp === 'number' &&
        currentTimestamp - previousTimestamp < dedupeWindowMs
      ) {
        continue;
      }
      lastExposureTimestampByKey.set(dedupeKey, currentTimestamp);
    }

    out.push({
      experimentKey,
      variant,
      type: telemetryType,
      timestamp: Number.isFinite(event.timestamp)
        ? Math.floor(event.timestamp)
        : undefined,
    });
  }

  return out;
}

export function buildExperimentTelemetryPortfolioReport(input: {
  events: ExperimentTelemetryEvent[];
  definitions?: ExperimentDefinition[];
  minExposureSample?: number;
  skewTolerancePct?: number;
  now?: Date;
}): ExperimentTelemetryPortfolioReport {
  const now = input.now ?? new Date();
  const definitions = input.definitions ?? ICO_EXPERIMENT_DEFINITIONS;
  const reports = definitions
    .map((definition) =>
      buildExperimentTelemetryReport({
        definition,
        events: input.events,
        minExposureSample: input.minExposureSample,
        skewTolerancePct: input.skewTolerancePct,
      }),
    )
    .sort((a, b) => a.experimentKey.localeCompare(b.experimentKey));

  const summary = {
    experiments: reports.length,
    pass: reports.filter((report) => report.status === 'pass').length,
    warn: reports.filter((report) => report.status === 'warn').length,
    fail: reports.filter((report) => report.status === 'fail').length,
    noExposure: reports.filter((report) => report.totalExposures === 0).length,
    totalEvents: reports.reduce((sum, report) => sum + report.totalEvents, 0),
    totalExposures: reports.reduce((sum, report) => sum + report.totalExposures, 0),
  };

  return {
    generatedAt: now.toISOString(),
    reports,
    summary,
  };
}

export function buildExperimentTelemetryPortfolioReportFromAnalytics(input: {
  analyticsEvents: Pick<AnalyticsEvent, 'name' | 'timestamp' | 'payload'>[];
  definitions?: ExperimentDefinition[];
  minExposureSample?: number;
  skewTolerancePct?: number;
  dedupeExposureWindowMs?: number;
  now?: Date;
}): ExperimentTelemetryPortfolioReport {
  const events = extractExperimentTelemetryEventsFromAnalytics({
    events: input.analyticsEvents,
    dedupeExposureWindowMs: input.dedupeExposureWindowMs,
  });
  return buildExperimentTelemetryPortfolioReport({
    events,
    definitions: input.definitions,
    minExposureSample: input.minExposureSample,
    skewTolerancePct: input.skewTolerancePct,
    now: input.now,
  });
}
