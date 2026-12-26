import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  deleteUserCustomRewardRules,
  upsertUserCustomRewardRule,
  type UpsertCustomRewardRuleInput,
} from '@/db/operations/userCustomRewardRules';

export function useUpsertCustomRewardRule(userId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpsertCustomRewardRuleInput) => upsertUserCustomRewardRule(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['recommendations', userId] });
      queryClient.invalidateQueries({ queryKey: ['userCards', userId] });
    },
    onError: (error) => {
      console.error('Failed to save custom reward rule:', error);
    },
  });
}


export function useDeleteCustomRewardRules(userId: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: { userCardId: number; merchantName: string }) =>
      deleteUserCustomRewardRules(input.userCardId, input.merchantName),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['recommendations', userId] });
    },
    onError: (error) => {
      console.error('Failed to remove custom reward rule:', error);
    },
  });
}
