import type { MilestoneCoverageReport } from '@/milestone/coverage';

export interface MilestoneCoverageTrendSnapshot {
  timestamp: number;
  report: MilestoneCoverageReport;
}

export interface MilestoneCoverageTrendIssue {
  key: 'coverage_drop' | 'unknown_bucket_spike' | 'fee_waiver_coverage_drop';
  severity: 'warning' | 'error';
  message: string;
}

export interface MilestoneCoverageTrendReport {
  snapshots: number;
  baselineTimestamp: number | null;
  latestTimestamp: number | null;
  baselineTotal: number | null;
  latestTotal: number | null;
  totalDelta: number | null;
  baselineUnknownLikePct: number | null;
  latestUnknownLikePct: number | null;
  unknownLikePctDelta: number | null;
  baselineFeeWaiverCount: number | null;
  latestFeeWaiverCount: number | null;
  feeWaiverDelta: number | null;
  issues: MilestoneCoverageTrendIssue[];
  status: 'pass' | 'warn' | 'fail';
}

function pct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 10000) / 100;
}

export function buildMilestoneCoverageTrendReport(
  snapshots: MilestoneCoverageTrendSnapshot[],
  options?: {
    unknownLikeWarnDeltaPct?: number;
    unknownLikeErrorDeltaPct?: number;
    coverageDropWarn?: number;
    coverageDropError?: number;
  }
): MilestoneCoverageTrendReport {
  const sorted = [...snapshots].sort((a, b) => a.timestamp - b.timestamp);
  const issues: MilestoneCoverageTrendIssue[] = [];

  if (sorted.length === 0) {
    return {
      snapshots: 0,
      baselineTimestamp: null,
      latestTimestamp: null,
      baselineTotal: null,
      latestTotal: null,
      totalDelta: null,
      baselineUnknownLikePct: null,
      latestUnknownLikePct: null,
      unknownLikePctDelta: null,
      baselineFeeWaiverCount: null,
      latestFeeWaiverCount: null,
      feeWaiverDelta: null,
      issues,
      status: 'pass',
    };
  }

  const baseline = sorted[0].report;
  const latest = sorted[sorted.length - 1].report;
  const totalDelta = latest.total - baseline.total;
  const baselineUnknownLikePct = pct(baseline.unknownLikeCount, Math.max(1, baseline.total));
  const latestUnknownLikePct = pct(latest.unknownLikeCount, Math.max(1, latest.total));
  const unknownLikePctDelta = Math.round((latestUnknownLikePct - baselineUnknownLikePct) * 100) / 100;
  const baselineFeeWaiverCount = baseline.byBucket.fee_waiver ?? 0;
  const latestFeeWaiverCount = latest.byBucket.fee_waiver ?? 0;
  const feeWaiverDelta = latestFeeWaiverCount - baselineFeeWaiverCount;

  const coverageDropWarn = options?.coverageDropWarn ?? 5;
  const coverageDropError = options?.coverageDropError ?? 15;
  if (totalDelta <= -coverageDropWarn) {
    issues.push({
      key: 'coverage_drop',
      severity: Math.abs(totalDelta) >= coverageDropError ? 'error' : 'warning',
      message: `Milestone coverage total dropped by ${Math.abs(totalDelta)} definitions.`,
    });
  }

  const unknownWarn = options?.unknownLikeWarnDeltaPct ?? 8;
  const unknownErr = options?.unknownLikeErrorDeltaPct ?? 20;
  if (unknownLikePctDelta >= unknownWarn && latest.total >= 5) {
    issues.push({
      key: 'unknown_bucket_spike',
      severity: unknownLikePctDelta >= unknownErr ? 'error' : 'warning',
      message: `Unknown/other milestone classification share increased by ${unknownLikePctDelta} points.`,
    });
  }

  if (baselineFeeWaiverCount > 0 && feeWaiverDelta < 0) {
    issues.push({
      key: 'fee_waiver_coverage_drop',
      severity: feeWaiverDelta <= -3 ? 'error' : 'warning',
      message: `Fee-waiver milestone coverage dropped by ${Math.abs(feeWaiverDelta)}.`,
    });
  }

  const status: MilestoneCoverageTrendReport['status'] =
    issues.some((i) => i.severity === 'error') ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    snapshots: sorted.length,
    baselineTimestamp: sorted[0].timestamp,
    latestTimestamp: sorted[sorted.length - 1].timestamp,
    baselineTotal: baseline.total,
    latestTotal: latest.total,
    totalDelta,
    baselineUnknownLikePct,
    latestUnknownLikePct,
    unknownLikePctDelta,
    baselineFeeWaiverCount,
    latestFeeWaiverCount,
    feeWaiverDelta,
    issues,
    status,
  };
}

