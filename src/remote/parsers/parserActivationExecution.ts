import type { ParserAdaptationActivationPlan } from '@/remote/parsers/parserAdaptationActivation';
import type { RuleVerificationApplyLoopGateReport } from '@/remote/parsers/ruleVerificationApplyLoopGate';

export type ActivationOutcome = 'applied' | 'deferred' | 'rejected';

export interface ActivationExecutionItem {
  planItemId: string;
  candidateKey: string;
  action: string;
  queue: 'immediate' | 'review' | 'observe';
  outcome: ActivationOutcome;
  reason: string;
}

export interface ActivationExecutionAuditSummary {
  attempted: number;
  applied: number;
  deferred: number;
  rejected: number;
  reasons: string[];
}

export interface ParserActivationExecutionResult {
  generatedAt: string;
  gateDecision: RuleVerificationApplyLoopGateReport['decision'] | 'missing';
  items: ActivationExecutionItem[];
  audit: ActivationExecutionAuditSummary;
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function resolveOutcome(
  activation: ParserAdaptationActivationPlan['activations'][number],
  gateDecision: RuleVerificationApplyLoopGateReport['decision'] | null,
): { outcome: ActivationOutcome; reason: string } {
  // Hard safety: gate hold rejects all immediate activations
  if (gateDecision === 'hold' && activation.queue === 'immediate') {
    return { outcome: 'rejected', reason: 'Gate decision is hold — immediate activation blocked.' };
  }

  // Gate hold also blocks review queue
  if (gateDecision === 'hold' && activation.queue === 'review') {
    return { outcome: 'rejected', reason: 'Gate decision is hold — review activation blocked.' };
  }

  // Low confidence safety guard (should already be filtered by activation plan, but belt-and-suspenders)
  if (activation.confidence < 0.4) {
    return { outcome: 'rejected', reason: `Confidence too low (${(activation.confidence * 100).toFixed(0)}%).` };
  }

  // Gate review_first: defer immediate to review
  if (gateDecision === 'review_first' && activation.queue === 'immediate') {
    return { outcome: 'deferred', reason: 'Gate requires review first — immediate downgraded to review.' };
  }

  // Observe queue items are always deferred
  if (activation.queue === 'observe') {
    return { outcome: 'deferred', reason: 'Observe-queue items deferred for monitoring.' };
  }

  // Gate advance or review_first with review/immediate queue
  if (activation.queue === 'immediate') {
    return { outcome: 'applied', reason: 'High-priority activation applied.' };
  }

  if (activation.queue === 'review') {
    return { outcome: 'deferred', reason: 'Review-queue item awaiting human review.' };
  }

  return { outcome: 'deferred', reason: 'Unknown queue state — deferred by default.' };
}

export function buildActivationExecutionAuditSummary(
  items: ActivationExecutionItem[],
): ActivationExecutionAuditSummary {
  const applied = items.filter((i) => i.outcome === 'applied').length;
  const deferred = items.filter((i) => i.outcome === 'deferred').length;
  const rejected = items.filter((i) => i.outcome === 'rejected').length;
  const reasons = unique(items.map((i) => i.reason));

  return {
    attempted: items.length,
    applied,
    deferred,
    rejected,
    reasons,
  };
}

export function executeParserActivations(input: {
  activationPlan?: ParserAdaptationActivationPlan | null;
  applyLoopGate?: RuleVerificationApplyLoopGateReport | null;
  now?: Date;
}): ParserActivationExecutionResult {
  const now = input.now ?? new Date();
  const activationPlan = input.activationPlan ?? null;
  const gateReport = input.applyLoopGate ?? null;
  const gateDecision = gateReport?.decision ?? null;

  if (!activationPlan || activationPlan.activations.length === 0) {
    return {
      generatedAt: now.toISOString(),
      gateDecision: gateDecision ?? 'missing',
      items: [],
      audit: { attempted: 0, applied: 0, deferred: 0, rejected: 0, reasons: [] },
    };
  }

  const items: ActivationExecutionItem[] = activationPlan.activations.map((activation) => {
    const { outcome, reason } = resolveOutcome(activation, gateDecision);
    return {
      planItemId: activation.planItemId,
      candidateKey: activation.candidateKey,
      action: activation.action,
      queue: activation.queue,
      outcome,
      reason,
    };
  });

  const audit = buildActivationExecutionAuditSummary(items);

  return {
    generatedAt: now.toISOString(),
    gateDecision: gateDecision ?? 'missing',
    items,
    audit,
  };
}
