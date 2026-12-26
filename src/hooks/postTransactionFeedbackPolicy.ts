import type { CardRecommendation } from '@/recommendation/types';
import type { PostTransactionContext } from '@/hooks/postTransactionFeedbackUtils';

export type PostTransactionFeedbackSuppressionReason =
  | 'missing_context'
  | 'missing_recommendation'
  | 'stale_event'
  | 'cooldown_active'
  | 'low_estimated_uplift';

export interface PostTransactionFeedbackDecision {
  shouldShow: boolean;
  reason: PostTransactionFeedbackSuppressionReason | 'show';
  estimatedUplift: number;
  policyVersion: string;
}

export interface PostTransactionFeedbackPolicyInput {
  context: PostTransactionContext | null;
  topRecommendation: CardRecommendation | null;
  now?: Date;
  lastShownAt?: Date | null;
  minUpliftInr?: number;
  staleHours?: number;
  cooldownMinutes?: number;
}

const POST_TRANSACTION_FEEDBACK_POLICY_VERSION = 'ico19-feedback-policy-v2';

export function assessPostTransactionFeedbackDecision(
  input: PostTransactionFeedbackPolicyInput
): PostTransactionFeedbackDecision {
  const now = input.now ?? new Date();
  const minUpliftInr = Math.max(1, input.minUpliftInr ?? 20);
  const staleHours = Math.max(1, input.staleHours ?? 72);
  const cooldownMinutes = Math.max(1, input.cooldownMinutes ?? 120);

  if (!input.context) {
    return { shouldShow: false, reason: 'missing_context', estimatedUplift: 0, policyVersion: POST_TRANSACTION_FEEDBACK_POLICY_VERSION };
  }
  if (!input.topRecommendation) {
    return { shouldShow: false, reason: 'missing_recommendation', estimatedUplift: 0, policyVersion: POST_TRANSACTION_FEEDBACK_POLICY_VERSION };
  }

  const estimatedUplift = Math.max(0, Math.round(input.topRecommendation.reward.cashValue));
  const eventTimestamp = input.context.eventTimestamp?.getTime() ?? null;
  if (eventTimestamp != null) {
    const ageMs = now.getTime() - eventTimestamp;
    if (ageMs > staleHours * 60 * 60 * 1000) {
      return {
        shouldShow: false,
        reason: 'stale_event',
        estimatedUplift,
        policyVersion: POST_TRANSACTION_FEEDBACK_POLICY_VERSION,
      };
    }
  }

  if (input.lastShownAt) {
    const sinceLastMs = now.getTime() - input.lastShownAt.getTime();
    if (sinceLastMs < cooldownMinutes * 60 * 1000) {
      return {
        shouldShow: false,
        reason: 'cooldown_active',
        estimatedUplift,
        policyVersion: POST_TRANSACTION_FEEDBACK_POLICY_VERSION,
      };
    }
  }

  if (estimatedUplift < minUpliftInr) {
    return {
      shouldShow: false,
      reason: 'low_estimated_uplift',
      estimatedUplift,
      policyVersion: POST_TRANSACTION_FEEDBACK_POLICY_VERSION,
    };
  }

  return {
    shouldShow: true,
    reason: 'show',
    estimatedUplift,
    policyVersion: POST_TRANSACTION_FEEDBACK_POLICY_VERSION,
  };
}

