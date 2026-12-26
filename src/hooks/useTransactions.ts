import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  clearTransactionHistory,
  getTransactionHistory,
  getTransactionSummary,
  logTransaction,
  LogTransactionInput,
} from '@/db/operations/transactions';

export const transactionQueryKeys = {
  history: (userId: number) => ['transactionHistory', userId] as const,
  summary: (userId: number) => ['transactionSummary', userId] as const,
};

export function useTransactionHistory(userId: number, limit: number = 50) {
  const query = useQuery({
    queryKey: [...transactionQueryKeys.history(userId), limit],
    queryFn: () => getTransactionHistory(userId, limit),
    staleTime: 30_000,
  });

  return {
    history: query.data || [],
    isLoading: query.isLoading,
    error: query.error,
  };
}

export function useTransactionSummary(userId: number) {
  const query = useQuery({
    queryKey: transactionQueryKeys.summary(userId),
    queryFn: () => getTransactionSummary(userId),
    staleTime: 30_000,
  });

  return {
    summary: query.data,
    isLoading: query.isLoading,
    error: query.error,
  };
}

export function useLogTransaction(userId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: Omit<LogTransactionInput, 'userId'>) =>
      logTransaction({ userId, ...payload }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: transactionQueryKeys.history(userId) });
      queryClient.invalidateQueries({ queryKey: transactionQueryKeys.summary(userId) });
      queryClient.invalidateQueries({ queryKey: ['milestones'] });
      queryClient.invalidateQueries({ queryKey: ['recommendations', userId] });
    },
    onError: (error) => {
      console.error('Failed to log transaction:', error);
    },
  });
}

export function useClearTransactionHistory(userId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => clearTransactionHistory(userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: transactionQueryKeys.history(userId) });
      queryClient.invalidateQueries({ queryKey: transactionQueryKeys.summary(userId) });
      queryClient.invalidateQueries({ queryKey: ['recommendations', userId] });
    },
    onError: (error) => {
      console.error('Failed to clear transaction history:', error);
    },
  });
}
