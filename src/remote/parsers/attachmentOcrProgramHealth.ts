import type { AttachmentOcrBacklogPlan } from '@/remote/parsers/attachmentOcrBacklog';

type Status = 'pass' | 'warn' | 'fail';

export interface AttachmentOcrProgramHealthReport {
  generatedAt: string;
  status: Status;
  totals: {
    queued: number;
    immediate: number;
    next: number;
    backlog: number;
    skipped: number;
  };
  queueMix: {
    high: number;
    medium: number;
    low: number;
  };
  batchPressure: {
    immediateFillPct: number;
    nextFillPct: number;
    backlogSharePct: number;
    level: 'balanced' | 'congested' | 'critical';
  };
  issues: string[];
  recommendedActions: string[];
}

export function buildAttachmentOcrProgramHealthReport(
  backlogPlan: AttachmentOcrBacklogPlan | null | undefined,
  options?: { now?: Date; backlogWarnAbove?: number; backlogFailAbove?: number; lowQueueWarnShareAbove?: number }
): AttachmentOcrProgramHealthReport {
  const now = options?.now ?? new Date();
  if (!backlogPlan) {
    return {
      generatedAt: now.toISOString(),
      status: 'warn',
      totals: { queued: 0, immediate: 0, next: 0, backlog: 0, skipped: 0 },
      queueMix: { high: 0, medium: 0, low: 0 },
      batchPressure: { immediateFillPct: 0, nextFillPct: 0, backlogSharePct: 0, level: 'balanced' },
      issues: ['Attachment OCR backlog plan missing.'],
      recommendedActions: ['Generate OCR backlog plan before enabling OCR processing automation.'],
    };
  }

  const backlogWarnAbove = Math.max(10, options?.backlogWarnAbove ?? 40);
  const backlogFailAbove = Math.max(backlogWarnAbove + 1, options?.backlogFailAbove ?? 120);
  const lowQueueWarnShareAbove = Math.max(0, Math.min(1, options?.lowQueueWarnShareAbove ?? 0.5));
  const totalPlanned = Math.max(1, totalsFromPlan(backlogPlan));

  const queueMix = backlogPlan.queue.reduce(
    (acc, item) => {
      if (item.queuePriority === 'high') acc.high += 1;
      else if (item.queuePriority === 'medium') acc.medium += 1;
      else if (item.queuePriority === 'low') acc.low += 1;
      return acc;
    },
    { high: 0, medium: 0, low: 0 }
  );

  const totals = {
    queued: backlogPlan.totals.queued,
    immediate: backlogPlan.batches.immediate.length,
    next: backlogPlan.batches.next.length,
    backlog: backlogPlan.batches.backlog.length,
    skipped: backlogPlan.totals.skipped,
  };
  const batchPressure = {
    immediateFillPct: pct(totals.immediate, totalPlanned),
    nextFillPct: pct(totals.next, totalPlanned),
    backlogSharePct: pct(totals.backlog, totalPlanned),
    level:
      totals.backlog >= backlogFailAbove
        ? ('critical' as const)
        : totals.backlog >= backlogWarnAbove || totals.backlog > totals.immediate + totals.next
          ? ('congested' as const)
          : ('balanced' as const),
  };

  const issues: string[] = [];
  if (totals.queued === 0) {
    issues.push('No OCR statement attachments are queued.');
  }
  if (totals.backlog >= backlogFailAbove) {
    issues.push(`OCR backlog queue is critically deep (${totals.backlog} deferred items).`);
  } else if (totals.backlog >= backlogWarnAbove) {
    issues.push(`OCR backlog queue is growing (${totals.backlog} deferred items).`);
  }
  const lowShare = totals.queued > 0 ? queueMix.low / totals.queued : 0;
  if (totals.queued >= 6 && lowShare > lowQueueWarnShareAbove) {
    issues.push(`Low-priority OCR candidates dominate queue (${Math.round(lowShare * 100)}%).`);
  }
  if (totals.immediate === 0 && totals.queued > 0) {
    issues.push('OCR queue has no immediate batch despite queued statement candidates.');
  }
  if (batchPressure.level === 'congested') {
    issues.push(`OCR batch pressure is congested (${batchPressure.backlogSharePct}% backlog share).`);
  } else if (batchPressure.level === 'critical') {
    issues.push(`OCR batch pressure is critical (${batchPressure.backlogSharePct}% backlog share).`);
  }

  const status: Status =
    issues.some((x) => x.includes('critically')) ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  const recommendedActions = [...new Set([
    ...(totals.backlog > 0 ? ['Run OCR worker on the immediate batch before expanding attachment intake scope.'] : []),
    ...(totals.backlog >= backlogWarnAbove ? ['Increase OCR throughput or tighten intake heuristics to reduce deferred backlog.'] : []),
    ...(totals.queued > 0 && queueMix.high === 0 ? ['Revisit OCR intake scoring; no high-priority statement candidates detected in current queue.'] : []),
    ...(batchPressure.level !== 'balanced' ? ['Rebalance OCR batch caps (immediate/next) to reduce backlog pressure.'] : []),
  ])];

  return {
    generatedAt: now.toISOString(),
    status,
    totals,
    queueMix,
    batchPressure,
    issues,
    recommendedActions,
  };
}

function totalsFromPlan(plan: AttachmentOcrBacklogPlan): number {
  return (
    plan.batches.immediate.length +
    plan.batches.next.length +
    plan.batches.backlog.length
  );
}

function pct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Number(((part / total) * 100).toFixed(1));
}
