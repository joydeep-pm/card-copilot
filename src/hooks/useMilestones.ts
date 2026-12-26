import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getMilestonesForUserCards,
  activateMilestone,
  updateMilestoneProgress,
  deactivateMilestone,
  getMilestoneHistory,
} from '@/db/operations/milestones';
import { getMilestoneDefinitionsForCards } from '@/db/operations/milestoneDefinitions';
import { useUserCards } from '@/hooks/useUserCards';
import type { MilestoneWithProgress } from '@/milestone/types';

/**
 * Query key factory for milestones
 */
export const queryKeys = {
  milestones: (userId: number) => ['milestones', userId] as const,
  milestoneDefinitions: (cardDbIds: number[]) => ['milestoneDefinitions', ...cardDbIds] as const,
  milestoneHistory: (userCardId: number, milestoneDefId: number) =>
    ['milestoneHistory', userCardId, milestoneDefId] as const,
};

/**
 * Hook to fetch all active milestones for user's cards
 * @param userId - User ID
 * @returns Active milestones grouped by userCardId
 */
export function useMilestones(userId: number) {
  const { data: userCards, isLoading: cardsLoading } = useUserCards(userId);

  const query = useQuery({
    queryKey: queryKeys.milestones(userId),
    queryFn: async () => {
      if (!userCards || userCards.length === 0) {
        return [];
      }

      const userCardIds = userCards.map((card) => card.id);
      return await getMilestonesForUserCards(userCardIds);
    },
    enabled: !!userCards && userCards.length > 0,
    staleTime: 2 * 60 * 1000, // 2 minutes
  });

  // Group milestones by userCardId for easier UI rendering
  const milestonesByCard: Record<number, MilestoneWithProgress[]> = {};
  if (query.data) {
    query.data.forEach((milestone) => {
      if (!milestonesByCard[milestone.userCardId]) {
        milestonesByCard[milestone.userCardId] = [];
      }
      milestonesByCard[milestone.userCardId].push(milestone);
    });
  }

  return {
    milestones: query.data || [],
    milestonesByCard,
    isLoading: cardsLoading || query.isLoading,
    error: query.error,
  };
}

/**
 * Hook to fetch available milestone definitions for user's cards
 * @param cardDbIds - Array of card database IDs
 * @returns Available milestone definitions
 */
export function useMilestoneDefinitions(cardDbIds: number[]) {
  const query = useQuery({
    queryKey: queryKeys.milestoneDefinitions(cardDbIds),
    queryFn: () => getMilestoneDefinitionsForCards(cardDbIds),
    enabled: cardDbIds.length > 0,
    staleTime: 10 * 60 * 1000, // 10 minutes (definitions rarely change)
  });

  return {
    definitions: query.data || [],
    isLoading: query.isLoading,
    error: query.error,
  };
}

/**
 * Hook to fetch milestone history for a card+definition
 * @param userCardId - User card ID
 * @param milestoneDefId - Milestone definition ID
 * @returns Past milestone states
 */
export function useMilestoneHistory(userCardId: number, milestoneDefId: number) {
  const query = useQuery({
    queryKey: queryKeys.milestoneHistory(userCardId, milestoneDefId),
    queryFn: () => getMilestoneHistory(userCardId, milestoneDefId),
    staleTime: 5 * 60 * 1000, // 5 minutes
  });

  return {
    history: query.data || [],
    isLoading: query.isLoading,
    error: query.error,
  };
}

/**
 * Hook to activate milestone tracking
 * @returns Mutation function to activate a milestone
 */
export function useActivateMilestone() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ userCardId, milestoneDefId }: { userCardId: number; milestoneDefId: number }) =>
      activateMilestone(userCardId, milestoneDefId),
    onSuccess: () => {
      // Invalidate milestones cache to refetch active milestones
      queryClient.invalidateQueries({ queryKey: ['milestones'] });
    },
    onError: (error) => {
      console.error('Failed to activate milestone:', error);
    },
  });
}

/**
 * Hook to update milestone progress
 * @returns Mutation function to update progress
 */
export function useUpdateMilestoneProgress() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ milestoneStateId, newValue }: { milestoneStateId: number; newValue: number }) =>
      updateMilestoneProgress(milestoneStateId, newValue),
    onSuccess: () => {
      // Invalidate milestones cache to show updated progress
      queryClient.invalidateQueries({ queryKey: ['milestones'] });
    },
    onError: (error) => {
      console.error('Failed to update milestone progress:', error);
    },
  });
}

/**
 * Hook to deactivate milestone tracking
 * @returns Mutation function to deactivate a milestone
 */
export function useDeactivateMilestone() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (milestoneStateId: number) => deactivateMilestone(milestoneStateId),
    onSuccess: () => {
      // Invalidate milestones cache to remove deactivated milestone
      queryClient.invalidateQueries({ queryKey: ['milestones'] });
    },
    onError: (error) => {
      console.error('Failed to deactivate milestone:', error);
    },
  });
}
