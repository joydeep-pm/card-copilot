import { useQuery } from '@tanstack/react-query';
import { getUserProfile } from '@/db/operations/users';

export function useUserProfile(userId: number) {
  const query = useQuery({
    queryKey: ['userProfile', userId],
    queryFn: () => getUserProfile(userId),
    enabled: userId > 0,
    staleTime: 60_000,
  });

  return {
    profile: query.data,
    isLoading: query.isLoading,
    error: query.error,
  };
}
