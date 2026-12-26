import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getCardYearSettings, setCardAnniversary } from '@/db/operations/cardAnniversary';
import type { CardAnniversary } from '@/milestone/cardYear';

export function useCardYearSettings(userCardIds: number[]) {
  return useQuery({
    queryKey: ['cardYear', ...userCardIds],
    queryFn: () => getCardYearSettings(userCardIds),
    enabled: userCardIds.length > 0,
  });
}

export function useSetCardAnniversary() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ userCardId, anniversary }: { userCardId: number; anniversary: CardAnniversary }) =>
      setCardAnniversary(userCardId, anniversary),
    onSuccess: () =>
      Promise.all(
        ['cardYear', 'milestones', 'recommendations'].map((key) => queryClient.invalidateQueries({ queryKey: [key] }))
      ),
  });
}
