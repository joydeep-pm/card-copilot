import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getFavorites,
  getRecents,
  addFavorite,
  removeFavorite,
  addRecent,
  isFavorite,
  clearRecents,
} from '@/db/operations/favorites';

/**
 * Query key factory for favorites and recents
 */
export const queryKeys = {
  favorites: (userId: number) => ['favorites', userId] as const,
  recents: (userId: number) => ['recents', userId] as const,
};

/**
 * Hook to fetch user's favorite merchants
 */
export function useFavorites(userId: number) {
  const query = useQuery({
    queryKey: queryKeys.favorites(userId),
    queryFn: () => getFavorites(userId),
    staleTime: 5 * 60 * 1000, // 5 minutes
  });

  return {
    favorites: query.data || [],
    isLoading: query.isLoading,
    error: query.error,
  };
}

/**
 * Hook to fetch user's recent merchants
 */
export function useRecents(userId: number) {
  const query = useQuery({
    queryKey: queryKeys.recents(userId),
    queryFn: () => getRecents(userId),
    staleTime: 1 * 60 * 1000, // 1 minute
  });

  return {
    recents: query.data || [],
    isLoading: query.isLoading,
    error: query.error,
  };
}

/**
 * Hook to toggle favorite status of a merchant
 */
export function useToggleFavorite(userId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (merchantId: number) => {
      // Check current favorite status
      const favorited = await isFavorite(userId, merchantId);

      if (favorited) {
        await removeFavorite(userId, merchantId);
        return { action: 'removed' as const, merchantId };
      } else {
        await addFavorite(userId, merchantId);
        return { action: 'added' as const, merchantId };
      }
    },
    onSuccess: () => {
      // Invalidate favorites cache
      queryClient.invalidateQueries({ queryKey: queryKeys.favorites(userId) });
    },
    onError: (error) => {
      console.error('Failed to toggle favorite:', error);
    },
  });
}

/**
 * Hook to add a merchant to recents
 */
export function useAddRecent(userId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (merchantId: number) => addRecent(userId, merchantId),
    onSuccess: () => {
      // Invalidate recents cache
      queryClient.invalidateQueries({ queryKey: queryKeys.recents(userId) });
    },
    onError: (error) => {
      console.error('Failed to add recent:', error);
    },
  });
}

/**
 * Hook to clear user recents history.
 */
export function useClearRecents(userId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => clearRecents(userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.recents(userId) });
    },
    onError: (error) => {
      console.error('Failed to clear recents:', error);
    },
  });
}
