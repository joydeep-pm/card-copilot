import { useMemo } from 'react';
import type { CardRecommendation } from '@/recommendation/types';
import { usePostTransactionFeed } from './useIngestionEvents';
import { useRecommendations } from './useRecommendations';
import { derivePostTransactionContext, type PostTransactionContext } from './postTransactionFeedbackUtils';
import {
  assessPostTransactionFeedbackDecision,
  type PostTransactionFeedbackDecision,
} from './postTransactionFeedbackPolicy';

interface PostTransactionFeedbackResult {
  context: PostTransactionContext | null;
  topRecommendation: CardRecommendation | null;
  recommendations: CardRecommendation[];
  isLoading: boolean;
  hasNoCards: boolean;
  error: unknown;
  eligibilityDecision: PostTransactionFeedbackDecision;
  postTransactionCopyExperiment: {
    variant: string;
    source: string;
  } | null;
}

export function usePostTransactionFeedback(userId: number): PostTransactionFeedbackResult {
  const postTransactionFeed = usePostTransactionFeed(userId, { limit: 12 });
  const context = useMemo(
    () => derivePostTransactionContext(postTransactionFeed.events),
    [postTransactionFeed.events]
  );

  const recommendationsResult = useRecommendations(
    context?.merchantId ?? null,
    context?.merchantName ?? null,
    context?.merchantCategory ?? null,
    context?.channel ?? null,
    context?.amount ?? null,
    userId
  );
  const topRecommendation = recommendationsResult.recommendations[0] ?? null;
  const eligibilityDecision = useMemo(
    () =>
      assessPostTransactionFeedbackDecision({
        context,
        topRecommendation,
      }),
    [context, topRecommendation]
  );

  return {
    context,
    topRecommendation,
    recommendations: recommendationsResult.recommendations,
    isLoading: postTransactionFeed.isLoading || (context !== null && recommendationsResult.isLoading),
    hasNoCards: recommendationsResult.hasNoCards,
    error: postTransactionFeed.error ?? recommendationsResult.error,
    eligibilityDecision,
    postTransactionCopyExperiment: recommendationsResult.experimentAssignments.post_tx_feedback_copy_v1 ?? null,
  };
}
