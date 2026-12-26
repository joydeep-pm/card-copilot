import type { MilestoneNudge } from '@/milestone/nudges';
import type {
  MilestoneNudgeDeliveryHistory,
  MilestoneNudgeSuppressionReason,
  ScheduledMilestoneNudgesResult,
} from '@/milestone/nudgeScheduler';

export type MilestoneNudgeDispatchChannel = 'in_app' | 'system_notification';
export type MilestoneNudgeDispatchStatus = 'delivered' | 'suppressed' | 'failed';
export type MilestoneNudgeDispatchReason =
  | MilestoneNudgeSuppressionReason
  | 'reminders_disabled'
  | 'dispatch_failed';

export interface MilestoneNudgeDispatchRecord {
  milestoneId: number;
  userCardId: number;
  riskLevel: MilestoneNudge['riskLevel'];
  projectedGap: number;
  timestamp: string;
  channel: MilestoneNudgeDispatchChannel;
  status: MilestoneNudgeDispatchStatus;
  reason: MilestoneNudgeDispatchReason;
}

export interface MilestoneNudgeRuntimeDispatcher {
  channel: MilestoneNudgeDispatchChannel;
  dispatch: (nudge: MilestoneNudge) => Promise<void>;
}

export interface MilestoneNudgeRuntimeDispatchReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  delivered: number;
  suppressed: number;
  failed: number;
  issues: string[];
  records: MilestoneNudgeDispatchRecord[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export async function dispatchScheduledMilestoneNudges(input: {
  scheduled: ScheduledMilestoneNudgesResult;
  remindersEnabled: boolean;
  dispatcher?: MilestoneNudgeRuntimeDispatcher | null;
  now?: Date;
}): Promise<MilestoneNudgeRuntimeDispatchReport> {
  const now = input.now ?? new Date();
  const records: MilestoneNudgeDispatchRecord[] = input.scheduled.suppressed.map((item) => ({
    milestoneId: item.nudge.milestoneId,
    userCardId: item.nudge.userCardId,
    riskLevel: item.nudge.riskLevel,
    projectedGap: item.nudge.projectedGap,
    timestamp: now.toISOString(),
    channel: 'in_app',
    status: 'suppressed',
    reason: item.reason,
  }));

  for (const nudge of input.scheduled.deliver) {
    if (!input.remindersEnabled) {
      records.push({
        milestoneId: nudge.milestoneId,
        userCardId: nudge.userCardId,
        riskLevel: nudge.riskLevel,
        projectedGap: nudge.projectedGap,
        timestamp: now.toISOString(),
        channel: 'in_app',
        status: 'suppressed',
        reason: 'reminders_disabled',
      });
      continue;
    }

    if (!input.dispatcher) {
      records.push({
        milestoneId: nudge.milestoneId,
        userCardId: nudge.userCardId,
        riskLevel: nudge.riskLevel,
        projectedGap: nudge.projectedGap,
        timestamp: now.toISOString(),
        channel: 'in_app',
        status: 'delivered',
        reason: 'cooldown',
      });
      continue;
    }

    try {
      await input.dispatcher.dispatch(nudge);
      records.push({
        milestoneId: nudge.milestoneId,
        userCardId: nudge.userCardId,
        riskLevel: nudge.riskLevel,
        projectedGap: nudge.projectedGap,
        timestamp: now.toISOString(),
        channel: input.dispatcher.channel,
        status: 'delivered',
        reason: 'cooldown',
      });
    } catch {
      records.push({
        milestoneId: nudge.milestoneId,
        userCardId: nudge.userCardId,
        riskLevel: nudge.riskLevel,
        projectedGap: nudge.projectedGap,
        timestamp: now.toISOString(),
        channel: input.dispatcher.channel,
        status: 'failed',
        reason: 'dispatch_failed',
      });
    }
  }

  const delivered = records.filter((record) => record.status === 'delivered').length;
  const suppressed = records.filter((record) => record.status === 'suppressed').length;
  const failed = records.filter((record) => record.status === 'failed').length;

  const issues = unique([
    ...(failed > 0 ? [`Milestone nudge dispatch failed for ${failed} nudges.`] : []),
    ...(input.remindersEnabled && suppressed > delivered && delivered + suppressed > 0
      ? ['Milestone nudge suppressions exceed deliveries in this run.']
      : []),
  ]);

  const status: MilestoneNudgeRuntimeDispatchReport['status'] =
    failed > 0 ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    generatedAt: now.toISOString(),
    status,
    delivered,
    suppressed,
    failed,
    issues,
    records,
  };
}

function toDate(value: Date | string | number | undefined | null): Date | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function normalizeHistoryEntry(value: unknown): MilestoneNudgeDeliveryHistory | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Partial<MilestoneNudgeDeliveryHistory>;
  const milestoneId = Number(candidate.milestoneId);
  const shownAt = toDate(candidate.shownAt);
  if (!Number.isFinite(milestoneId) || milestoneId <= 0 || !shownAt) return null;
  const riskLevel =
    candidate.riskLevel === 'on_track' ||
    candidate.riskLevel === 'watch' ||
    candidate.riskLevel === 'at_risk' ||
    candidate.riskLevel === 'expired'
      ? candidate.riskLevel
      : 'watch';

  return {
    milestoneId,
    shownAt: shownAt.toISOString(),
    riskLevel,
    projectedGap: Number.isFinite(Number(candidate.projectedGap)) ? Number(candidate.projectedGap) : 0,
  };
}

export function parseMilestoneNudgeDispatchHistory(
  rawValue: string | null | undefined,
  options?: { maxEntries?: number }
): MilestoneNudgeDeliveryHistory[] {
  const maxEntries = Math.max(1, Math.min(options?.maxEntries ?? 120, 500));
  if (!rawValue || !rawValue.trim()) return [];
  try {
    const parsed = JSON.parse(rawValue);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => normalizeHistoryEntry(entry))
      .filter((entry): entry is MilestoneNudgeDeliveryHistory => entry !== null)
      .sort((a, b) => (toDate(b.shownAt)?.getTime() ?? 0) - (toDate(a.shownAt)?.getTime() ?? 0))
      .slice(0, maxEntries);
  } catch {
    return [];
  }
}

export function mergeMilestoneNudgeDispatchHistory(input: {
  existingHistory: MilestoneNudgeDeliveryHistory[];
  dispatchReport: MilestoneNudgeRuntimeDispatchReport;
  maxEntries?: number;
}): MilestoneNudgeDeliveryHistory[] {
  const maxEntries = Math.max(1, Math.min(input.maxEntries ?? 120, 500));
  const merged = new Map<number, MilestoneNudgeDeliveryHistory>();

  for (const entry of input.existingHistory) {
    const normalized = normalizeHistoryEntry(entry);
    if (!normalized) continue;
    const existing = merged.get(normalized.milestoneId);
    if (!existing) {
      merged.set(normalized.milestoneId, normalized);
      continue;
    }
    const existingDate = toDate(existing.shownAt);
    const candidateDate = toDate(normalized.shownAt);
    if ((candidateDate?.getTime() ?? 0) > (existingDate?.getTime() ?? 0)) {
      merged.set(normalized.milestoneId, normalized);
    }
  }

  for (const record of input.dispatchReport.records) {
    if (record.status !== 'delivered') continue;
    const candidate: MilestoneNudgeDeliveryHistory = {
      milestoneId: record.milestoneId,
      shownAt: record.timestamp,
      riskLevel: record.riskLevel,
      projectedGap: record.projectedGap,
    };
    const existing = merged.get(record.milestoneId);
    const existingDate = existing ? toDate(existing.shownAt) : null;
    const candidateDate = toDate(candidate.shownAt);
    if (!existing || (candidateDate?.getTime() ?? 0) > (existingDate?.getTime() ?? 0)) {
      merged.set(record.milestoneId, candidate);
    }
  }

  return [...merged.values()]
    .sort((a, b) => (toDate(b.shownAt)?.getTime() ?? 0) - (toDate(a.shownAt)?.getTime() ?? 0))
    .slice(0, maxEntries);
}
