import type { ParserAdaptationPlanItem } from '@/remote/parsers/parserAdaptationWorkflow';

export interface ParserAdaptationActivationPlan {
  status: 'idle' | 'ready';
  activations: {
    planItemId: string;
    candidateKey: string;
    action: ParserAdaptationPlanItem['action'];
    priority: ParserAdaptationPlanItem['priority'];
    confidence: number;
    queue: 'immediate' | 'review' | 'observe';
    reason: string;
  }[];
  deferred: { planItemId: string; reason: string }[];
  notes: string[];
}

export interface BuildParserAdaptationActivationPlanOptions {
  limit?: number;
  minConfidence?: number;
  highPriorityImmediate?: boolean;
}

export function buildParserAdaptationActivationPlan(
  items: ParserAdaptationPlanItem[],
  options: BuildParserAdaptationActivationPlanOptions = {}
): ParserAdaptationActivationPlan {
  const limit = Math.max(1, Math.min(options.limit ?? 20, 100));
  const minConfidence = Math.max(0, Math.min(options.minConfidence ?? 0.45, 0.99));
  const highPriorityImmediate = options.highPriorityImmediate ?? true;

  const sorted = [...items].sort((a, b) => {
    const pw = { high: 3, medium: 2, low: 1 };
    const byPriority = pw[b.priority] - pw[a.priority];
    if (byPriority !== 0) return byPriority;
    if (b.score !== a.score) return b.score - a.score;
    return b.confidence - a.confidence;
  });

  const activations: ParserAdaptationActivationPlan['activations'] = [];
  const deferred: ParserAdaptationActivationPlan['deferred'] = [];
  const notes: string[] = [];

  for (const item of sorted) {
    if (activations.length >= limit) {
      deferred.push({ planItemId: item.id, reason: 'activation_limit_reached' });
      continue;
    }
    if (item.action === 'observe_only') {
      deferred.push({ planItemId: item.id, reason: 'observe_only' });
      continue;
    }
    if (item.confidence < minConfidence) {
      deferred.push({ planItemId: item.id, reason: 'low_confidence' });
      continue;
    }

    const queue =
      highPriorityImmediate && item.priority === 'high' && item.confidence >= Math.max(0.6, minConfidence)
        ? 'immediate'
        : item.priority === 'low'
          ? 'observe'
          : 'review';

    activations.push({
      planItemId: item.id,
      candidateKey: item.candidateKey,
      action: item.action,
      priority: item.priority,
      confidence: item.confidence,
      queue,
      reason:
        queue === 'immediate'
          ? 'high-priority and sufficiently confident'
          : queue === 'review'
            ? 'requires human review before applying'
            : 'monitor after lightweight activation',
    });
  }

  if (activations.length === 0) {
    notes.push('No adaptation plan items met activation thresholds.');
  }

  return {
    status: activations.length > 0 ? 'ready' : 'idle',
    activations,
    deferred,
    notes,
  };
}
