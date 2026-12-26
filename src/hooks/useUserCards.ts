import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  addCardToWallet,
  getUserCards,
  removeCardFromWallet,
  updateUserCardDetails,
} from '@/db/operations/userCards';

/**
 * Query key factory for user cards to prevent cache key mismatches
 */
export const queryKeys = {
  userCards: (userId: number) => ['userCards', userId] as const,
};

/**
 * Hook to fetch user's cards with card details
 * @param userId - User ID
 * @returns React Query result with user cards
 */
export function useUserCards(userId: number) {
  return useQuery({
    queryKey: queryKeys.userCards(userId),
    queryFn: () => getUserCards(userId),
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

/**
 * Hook to add a card to user's wallet
 * @param userId - User ID
 * @returns Mutation function and state
 */
export function useAddCard(userId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (cardDbId: number) => addCardToWallet(userId, cardDbId),
    onSuccess: () => {
      // Invalidate and refetch user cards
      queryClient.invalidateQueries({ queryKey: queryKeys.userCards(userId) });
    },
    onError: (error) => {
      console.error('Failed to add card:', error);
    },
  });
}

/**
 * Hook to remove a card from user's wallet
 * @param userId - User ID
 * @returns Mutation function and state
 */
export function useRemoveCard(userId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (userCardId: number) => removeCardFromWallet(userCardId),
    onSuccess: () => {
      // Invalidate and refetch user cards
      queryClient.invalidateQueries({ queryKey: queryKeys.userCards(userId) });
    },
    onError: (error) => {
      console.error('Failed to remove card:', error);
    },
  });
}

/**
 * Hook to update editable user card details.
 * @param userId - User ID
 * @returns Mutation function and state
 */
export function useUpdateCard(userId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      userCardId,
      displayName,
      last4Digits,
    }: {
      userCardId: number;
      displayName?: string;
      last4Digits?: string | null;
    }) => updateUserCardDetails(userCardId, { displayName, last4Digits }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.userCards(userId) });
    },
    onError: (error) => {
      console.error('Failed to update card:', error);
    },
  });
}
