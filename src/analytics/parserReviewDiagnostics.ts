import type { IngestionEvent } from '@/db/schema';
import type { ParserAdaptationPlanItem } from '@/remote/parsers/parserAdaptationWorkflow';
import { buildParserDiagnosticsPacket, type ParserDiagnosticsPacket } from '@/analytics/parserDiagnosticsPacket';
import type { ActivationExecutionAuditSummary } from '@/remote/parsers/parserActivationExecution';
import { buildParserPipelineQualityReport } from '@/remote/parsers/parserPipelineQuality';
import { buildParserReplayBatchPlan } from '@/remote/parsers/parserReplayBatches';
import { buildRuleVerificationCandidates } from '@/remote/parsers/ruleVerificationCandidates';
import { buildRuleVerificationInboxSummary } from '@/remote/parsers/ruleVerificationInboxPlanner';
import { buildParserAdaptationActivationPlan } from '@/remote/parsers/parserAdaptationActivation';
import { buildRuleVerificationApplyLoopGateReport } from '@/remote/parsers/ruleVerificationApplyLoopGate';
import { buildParserAdaptationCandidatesFromEvents } from '@/remote/parsers/parserAdaptationSignals';
import { buildParserAdaptationPlan } from '@/remote/parsers/parserAdaptationWorkflow';
import { buildParserAdaptationWorkflowTrendReport } from '@/remote/parsers/parserAdaptationWorkflowTrend';
import { executeParserActivations } from '@/remote/parsers/parserActivationExecution';
import {
  buildActivationExecutionAuditReport,
  type ActivationExecutionAuditReport,
} from '@/remote/parsers/parserActivationExecutionAudit';

export interface ParserDiagnosticsExportPayload {
  generatedAt: string;
  userId: number;
  status: ParserDiagnosticsPacket['status'];
  decision: ParserDiagnosticsPacket['decision'];
  checks: ParserDiagnosticsPacket['checks'];
  summary: ParserDiagnosticsPacket['summary'];
  activationExecution?: ActivationExecutionAuditSummary;
  activationExecutionAudit?: ActivationExecutionAuditReport;
  topIssues: string[];
  recommendedActions: string[];
}

export interface ParserReviewDiagnosticsSnapshot {
  packet: ParserDiagnosticsPacket;
  exportPayload: ParserDiagnosticsExportPayload;
}

function safeTimestamp(value: Date | string | number | null | undefined): number | null {
  if (!value) return null;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

function formatIssue(issue: ParserDiagnosticsPacket['issues'][number]): string {
  return `[${issue.severity.toUpperCase()}][${issue.source}] ${issue.message}`;
}

export function buildParserReviewDiagnosticsSnapshot(input: {
  userId: number;
  events: IngestionEvent[];
  adaptationPlan: ParserAdaptationPlanItem[];
  now?: Date;
}): ParserReviewDiagnosticsSnapshot {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const lookbackBoundary = nowMs - 14 * 24 * 60 * 60 * 1000;

  const quality = buildParserPipelineQualityReport(input.events, { topErrorLimit: 5, topCandidateLimit: 6 });
  const replayPlan = buildParserReplayBatchPlan(quality);

  const verificationCandidates = buildRuleVerificationCandidates(
    input.events.map((event) => ({
      id: event.id,
      source: event.source,
      parseStatus: event.parseStatus,
      eventKind:
        event.parsedPayload && typeof event.parsedPayload === 'object'
          ? ((event.parsedPayload as { eventKind?: unknown }).eventKind as string | undefined)
          : undefined,
      merchantKey: event.merchantKey,
      merchantLabel: event.merchantLabel,
      channel: event.channel,
      amount: event.amount,
      metadata: event.metadata,
      parseError: event.parseError,
    }))
  );
  const inboxSummary = buildRuleVerificationInboxSummary(verificationCandidates, { now, limit: 20 });
  const activationPlan = buildParserAdaptationActivationPlan(input.adaptationPlan, { limit: 20 });
  const applyLoopGate = buildRuleVerificationApplyLoopGateReport({ inboxSummary, activationPlan, now });

  const baselineEvents = input.events.filter((event) => {
    const timestamp = safeTimestamp(event.updatedAt);
    return timestamp !== null && timestamp <= lookbackBoundary;
  });
  const trendSnapshots = [
    ...(baselineEvents.length > 0
      ? [
          {
            timestamp: lookbackBoundary,
            items: buildParserAdaptationPlan(
              buildParserAdaptationCandidatesFromEvents(
                baselineEvents.map((event) => ({
                  id: event.id,
                  source: event.source,
                  parseStatus: event.parseStatus,
                  merchantLabel: event.merchantLabel,
                  merchantKey: event.merchantKey,
                  channel: event.channel,
                  metadata: event.metadata,
                  parsedPayload: event.parsedPayload,
                  parseNotes: event.parseNotes,
                  parseError: event.parseError,
                  updatedAt: event.updatedAt,
                }))
              ),
              { limit: 30 }
            ),
          },
        ]
      : []),
    { timestamp: nowMs, items: input.adaptationPlan },
  ];
  const adaptationTrend = buildParserAdaptationWorkflowTrendReport(trendSnapshots);

  const activationExecution = executeParserActivations({
    activationPlan,
    applyLoopGate,
    now,
  });
  const activationExecutionAudit = buildActivationExecutionAuditReport([activationExecution]);

  const packet = buildParserDiagnosticsPacket({
    quality,
    replayPlan,
    applyLoopGate,
    adaptationTrend,
    activationExecution: activationExecution.audit,
    now,
  });

  return {
    packet,
    exportPayload: {
      generatedAt: packet.generatedAt,
      userId: input.userId,
      status: packet.status,
      decision: packet.decision,
      checks: packet.checks,
      summary: packet.summary,
      activationExecution: packet.activationExecution,
      activationExecutionAudit,
      topIssues: packet.issues.slice(0, 5).map(formatIssue),
      recommendedActions: packet.recommendedActions.slice(0, 5),
    },
  };
}

export interface ApplyLoopUiSummary {
  canApply: boolean;
  gateStatus: 'pass' | 'warn' | 'fail' | 'missing';
  gateDecision: string;
  headline: string;
  detail: string;
  nextAction: string | null;
  rulesReady: number;
  rulesTotal: number;
}

export function buildApplyLoopUiSummary(
  snapshot: ParserReviewDiagnosticsSnapshot,
  adaptationPlan: ParserAdaptationPlanItem[],
): ApplyLoopUiSummary {
  const gate = snapshot.packet.checks.applyLoopGate;
  const decision = snapshot.packet.decision;
  const activeRules = adaptationPlan.filter((item) => item.action !== 'observe_only');
  const readyRules = activeRules.filter((item) => item.confidence >= 0.5);

  const canApply = gate === 'pass' && readyRules.length > 0;

  let headline: string;
  let detail: string;
  if (gate === 'pass' && readyRules.length > 0) {
    headline = `${readyRules.length} rule${readyRules.length === 1 ? '' : 's'} ready to apply`;
    detail = 'All gate checks passed. You can apply reviewed rules now.';
  } else if (gate === 'pass' && readyRules.length === 0) {
    headline = 'No rules ready yet';
    detail = 'Gate checks passed but no rules have enough confidence. Review more events first.';
  } else if (gate === 'warn') {
    headline = 'Review recommended before applying';
    detail = 'Some gate checks flagged warnings. Review the inbox before applying rules.';
  } else if (gate === 'fail') {
    headline = 'Apply blocked';
    detail = 'Gate checks failed. Resolve issues in the review queue before applying.';
  } else {
    headline = 'Not enough data';
    detail = 'Sync more events to generate apply-loop signals.';
  }

  const nextAction = snapshot.packet.recommendedActions.length > 0
    ? snapshot.packet.recommendedActions[0]
    : null;

  return {
    canApply,
    gateStatus: gate,
    gateDecision: decision,
    headline,
    detail,
    nextAction,
    rulesReady: readyRules.length,
    rulesTotal: activeRules.length,
  };
}

export interface ApplyLoopDryRunResult {
  rulesChecked: number;
  wouldApply: number;
  wouldSkip: number;
  skippedReasons: string[];
  ruleDetails: {
    merchantLabel: string;
    action: string;
    confidence: number;
    willApply: boolean;
    reason: string;
  }[];
}

export function runApplyLoopDryRun(
  adaptationPlan: ParserAdaptationPlanItem[],
  snapshot: ParserReviewDiagnosticsSnapshot,
): ApplyLoopDryRunResult {
  const activeRules = adaptationPlan.filter((item) => item.action !== 'observe_only');
  const ruleDetails = activeRules.map((item) => {
    const willApply = item.confidence >= 0.5 && snapshot.packet.checks.applyLoopGate !== 'fail';
    let reason: string;
    if (snapshot.packet.checks.applyLoopGate === 'fail') {
      reason = 'Gate check failed — resolve issues first';
    } else if (item.confidence < 0.5) {
      reason = `Confidence too low (${(item.confidence * 100).toFixed(0)}%)`;
    } else {
      reason = 'Ready to apply';
    }
    return {
      merchantLabel: item.merchantLabel,
      action: item.action,
      confidence: item.confidence,
      willApply,
      reason,
    };
  });

  const wouldApply = ruleDetails.filter((r) => r.willApply).length;
  const wouldSkip = ruleDetails.filter((r) => !r.willApply).length;
  const skippedReasons = [...new Set(ruleDetails.filter((r) => !r.willApply).map((r) => r.reason))];

  return {
    rulesChecked: activeRules.length,
    wouldApply,
    wouldSkip,
    skippedReasons,
    ruleDetails,
  };
}

export function formatParserDiagnosticsExportText(payload: ParserDiagnosticsExportPayload): string {
  const topIssues = payload.topIssues.length > 0 ? payload.topIssues.join('\n- ') : 'None';
  const recommended = payload.recommendedActions.length > 0 ? payload.recommendedActions.join('\n- ') : 'None';
  return [
    'Card Co-Pilot Parser Diagnostics',
    `Generated: ${payload.generatedAt}`,
    `User ID: ${payload.userId}`,
    '',
    `Status: ${payload.status}`,
    `Decision: ${payload.decision}`,
    '',
    'Checks:',
    `- Quality: ${payload.checks.quality}`,
    `- Replay plan: ${payload.checks.replayPlan}`,
    `- Apply-loop gate: ${payload.checks.applyLoopGate}`,
    `- Adaptation trend: ${payload.checks.adaptationTrend}`,
    `- Activation execution audit: ${payload.checks.activationExecutionAudit}`,
    '',
    'Summary:',
    `- Total events: ${payload.summary.totalEvents}`,
    `- Review coverage: ${payload.summary.reviewCoveragePct.toFixed(1)}%`,
    `- Pending replay batches: ${payload.summary.pendingReplayBatches}`,
    `- Top error fingerprint: ${payload.summary.topErrorFingerprint ?? 'n/a'}`,
    `- Latest high-priority adaptations: ${payload.summary.latestHighPriorityAdaptations ?? 0}`,
    '',
    ...(payload.activationExecution
      ? [
          'Activation execution:',
          `- Attempted: ${payload.activationExecution.attempted}`,
          `- Applied: ${payload.activationExecution.applied}`,
          `- Deferred: ${payload.activationExecution.deferred}`,
          `- Rejected: ${payload.activationExecution.rejected}`,
          '',
        ]
      : []),
    ...(payload.activationExecutionAudit
      ? [
          'Activation execution audit:',
          `- Status: ${payload.activationExecutionAudit.status}`,
          `- Application rate: ${payload.activationExecutionAudit.applicationRatePct ?? 0}%`,
          `- Rejection reasons tracked: ${Object.keys(payload.activationExecutionAudit.rejectionReasons).length}`,
          '',
        ]
      : []),
    'Top issues:',
    `- ${topIssues}`,
    '',
    'Recommended actions:',
    `- ${recommended}`,
  ].join('\n');
}
