import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  clearUserPreference,
  getUserPreference,
  setUserPreference,
} from '@/db/operations/preferences';

export const preferenceQueryKeys = {
  item: (userId: number, key: string) => ['userPreference', userId, key] as const,
};

export function useUserPreference(
  userId: number,
  key: string,
  fallback: string
) {
  const query = useQuery({
    queryKey: preferenceQueryKeys.item(userId, key),
    queryFn: () => getUserPreference(userId, key, fallback),
    staleTime: 30_000,
    enabled: userId > 0,
  });

  return {
    value: query.data ?? fallback,
    isLoading: query.isLoading,
    error: query.error,
  };
}

export function useSetUserPreference(userId: number, key: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (value: string) => setUserPreference(userId, key, value),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: preferenceQueryKeys.item(userId, key) });
    },
    onError: (error) => {
      console.error('Failed to set user preference:', error);
    },
  });
}

export function useClearUserPreference(userId: number, key: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => clearUserPreference(userId, key),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: preferenceQueryKeys.item(userId, key) });
    },
    onError: (error) => {
      console.error('Failed to clear user preference:', error);
    },
  });
}
