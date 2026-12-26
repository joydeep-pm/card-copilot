import type { ParserAdaptationPlanItem } from '@/remote/parsers/parserAdaptationWorkflow';

export interface ParserAdaptationWorkflowTrendSnapshot {
  timestamp: number;
  items: ParserAdaptationPlanItem[];
}

export interface ParserAdaptationWorkflowTrendIssue {
  key: 'high_priority_spike' | 'observe_only_dominates' | 'confidence_drop';
  severity: 'warning' | 'error';
  message: string;
}

export interface ParserAdaptationWorkflowTrendReport {
  snapshots: number;
  baselineTimestamp: number | null;
  latestTimestamp: number | null;
  baselineTotal: number | null;
  latestTotal: number | null;
  baselineHighPriority: number | null;
  latestHighPriority: number | null;
  highPriorityDelta: number | null;
  baselineObserveOnlySharePct: number | null;
  latestObserveOnlySharePct: number | null;
  observeOnlyShareDeltaPct: number | null;
  baselineAvgConfidence: number | null;
  latestAvgConfidence: number | null;
  avgConfidenceDelta: number | null;
  issues: ParserAdaptationWorkflowTrendIssue[];
  status: 'pass' | 'warn' | 'fail';
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function summarize(items: ParserAdaptationPlanItem[]) {
  const total = items.length;
  const highPriority = items.filter((x) => x.priority === 'high').length;
  const observeOnly = items.filter((x) => x.action === 'observe_only').length;
  const avgConfidence =
    total === 0 ? 0 : round2(items.reduce((sum, item) => sum + item.confidence, 0) / total);
  return {
    total,
    highPriority,
    observeOnlySharePct: total === 0 ? 0 : round2((observeOnly / total) * 100),
    avgConfidence,
  };
}

export function buildParserAdaptationWorkflowTrendReport(
  snapshots: ParserAdaptationWorkflowTrendSnapshot[],
  options?: {
    highPriorityWarnDelta?: number;
    highPriorityErrorDelta?: number;
    observeOnlyShareWarnDeltaPct?: number;
    confidenceDropWarn?: number;
    confidenceDropError?: number;
  }
): ParserAdaptationWorkflowTrendReport {
  const sorted = [...snapshots].sort((a, b) => a.timestamp - b.timestamp);
  const issues: ParserAdaptationWorkflowTrendIssue[] = [];
  if (sorted.length === 0) {
    return {
      snapshots: 0,
      baselineTimestamp: null,
      latestTimestamp: null,
      baselineTotal: null,
      latestTotal: null,
      baselineHighPriority: null,
      latestHighPriority: null,
      highPriorityDelta: null,
      baselineObserveOnlySharePct: null,
      latestObserveOnlySharePct: null,
      observeOnlyShareDeltaPct: null,
      baselineAvgConfidence: null,
      latestAvgConfidence: null,
      avgConfidenceDelta: null,
      issues,
      status: 'pass',
    };
  }

  const baselineSummary = summarize(sorted[0].items);
  const latestSummary = summarize(sorted[sorted.length - 1].items);

  const highPriorityDelta = latestSummary.highPriority - baselineSummary.highPriority;
  const observeOnlyShareDeltaPct = round2(
    latestSummary.observeOnlySharePct - baselineSummary.observeOnlySharePct
  );
  const avgConfidenceDelta = round2(latestSummary.avgConfidence - baselineSummary.avgConfidence);

  const highWarn = options?.highPriorityWarnDelta ?? 3;
  const highError = options?.highPriorityErrorDelta ?? 8;
  if (highPriorityDelta >= highWarn) {
    issues.push({
      key: 'high_priority_spike',
      severity: highPriorityDelta >= highError ? 'error' : 'warning',
      message: `High-priority parser adaptation items increased by ${highPriorityDelta}.`,
    });
  }

  const observeWarn = options?.observeOnlyShareWarnDeltaPct ?? 20;
  if (observeOnlyShareDeltaPct >= observeWarn && latestSummary.total >= 5) {
    issues.push({
      key: 'observe_only_dominates',
      severity: observeOnlyShareDeltaPct >= observeWarn * 2 ? 'error' : 'warning',
      message: `Observe-only actions share increased by ${observeOnlyShareDeltaPct} points; adaptation throughput may be stalling.`,
    });
  }

  const confidenceDropWarn = options?.confidenceDropWarn ?? 0.08;
  const confidenceDropError = options?.confidenceDropError ?? 0.2;
  if (avgConfidenceDelta <= -confidenceDropWarn) {
    issues.push({
      key: 'confidence_drop',
      severity: Math.abs(avgConfidenceDelta) >= confidenceDropError ? 'error' : 'warning',
      message: `Average adaptation confidence dropped by ${Math.abs(avgConfidenceDelta).toFixed(2)}.`,
    });
  }

  const status: ParserAdaptationWorkflowTrendReport['status'] =
    issues.some((i) => i.severity === 'error') ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    snapshots: sorted.length,
    baselineTimestamp: sorted[0].timestamp,
    latestTimestamp: sorted[sorted.length - 1].timestamp,
    baselineTotal: baselineSummary.total,
    latestTotal: latestSummary.total,
    baselineHighPriority: baselineSummary.highPriority,
    latestHighPriority: latestSummary.highPriority,
    highPriorityDelta,
    baselineObserveOnlySharePct: baselineSummary.observeOnlySharePct,
    latestObserveOnlySharePct: latestSummary.observeOnlySharePct,
    observeOnlyShareDeltaPct,
    baselineAvgConfidence: baselineSummary.avgConfidence,
    latestAvgConfidence: latestSummary.avgConfidence,
    avgConfidenceDelta,
    issues,
    status,
  };
}

