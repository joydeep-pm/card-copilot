import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createIngestionEvent,
  getIngestionQualityMetrics,
  listPostTransactionFeed,
  listIngestionEvents,
  type CreateIngestionEventInput,
  type IngestionQualityMetrics,
  type IngestionParseStatus,
  type ListPostTransactionFeedFilters,
  type ListIngestionEventsFilters,
  updateIngestionEvent,
  type UpdateIngestionEventInput,
} from '@/db/operations/ingestionEvents';
import { getParserAdaptationPlan } from '@/db/operations/parserAdaptation';
import type { ParserAdaptationPlanItem } from '@/remote/parsers/parserAdaptationWorkflow';

export const ingestionQueryKeys = {
  list: (userId: number, filtersKey: string) => ['ingestionEvents', userId, filtersKey] as const,
};

function buildFiltersKey(filters?: ListIngestionEventsFilters) {
  if (!filters) return 'all';
  return JSON.stringify({
    statuses: filters.statuses ?? [],
    source: filters.source ?? '',
    from: filters.from?.toISOString() ?? '',
    to: filters.to?.toISOString() ?? '',
    limit: filters.limit ?? 100,
  });
}

export function useIngestionEvents(userId: number, filters?: ListIngestionEventsFilters) {
  const filtersKey = buildFiltersKey(filters);

  const query = useQuery({
    queryKey: ingestionQueryKeys.list(userId, filtersKey),
    queryFn: () => listIngestionEvents(userId, filters),
    enabled: userId > 0,
    staleTime: 15_000,
  });

  return {
    events: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}

export function usePostTransactionFeed(userId: number, filters?: ListPostTransactionFeedFilters) {
  const filtersKey = JSON.stringify({
    source: filters?.source ?? '',
    from: filters?.from?.toISOString() ?? '',
    to: filters?.to?.toISOString() ?? '',
    limit: filters?.limit ?? 100,
  });

  const query = useQuery({
    queryKey: ['postTransactionFeed', userId, filtersKey],
    queryFn: () => listPostTransactionFeed(userId, filters),
    enabled: userId > 0,
    staleTime: 10_000,
  });

  return {
    events: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}

export function useIngestionQualityMetrics(
  userId: number,
  filters?: { from?: Date; to?: Date }
) {
  const filtersKey = JSON.stringify({
    from: filters?.from?.toISOString() ?? '',
    to: filters?.to?.toISOString() ?? '',
  });

  const query = useQuery<IngestionQualityMetrics>({
    queryKey: ['ingestionQualityMetrics', userId, filtersKey],
    queryFn: () => getIngestionQualityMetrics(userId, filters),
    enabled: userId > 0,
    staleTime: 15_000,
  });

  return {
    metrics: query.data ?? null,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}

export function useParserAdaptationPlan(
  userId: number,
  options?: { windowDays?: number; limit?: number; planLimit?: number }
) {
  const optionsKey = JSON.stringify({
    windowDays: options?.windowDays ?? 30,
    limit: options?.limit ?? 150,
    planLimit: options?.planLimit ?? 50,
  });

  const query = useQuery<ParserAdaptationPlanItem[]>({
    queryKey: ['parserAdaptationPlan', userId, optionsKey],
    queryFn: () => getParserAdaptationPlan(userId, options),
    enabled: userId > 0,
    staleTime: 30_000,
  });

  return {
    plan: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}

export function useCreateIngestionEvent(userId: number, filtersForInvalidation?: ListIngestionEventsFilters) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: Omit<CreateIngestionEventInput, 'userId'>) =>
      createIngestionEvent({ ...input, userId }),
    onSuccess: () => {
      const key = buildFiltersKey(filtersForInvalidation);
      queryClient.invalidateQueries({ queryKey: ingestionQueryKeys.list(userId, key) });
      queryClient.invalidateQueries({ queryKey: ['ingestionEvents', userId] });
      queryClient.invalidateQueries({ queryKey: ['postTransactionFeed', userId] });
    },
    onError: (error) => {
      console.error('Failed to create ingestion event:', error);
    },
  });
}

export function useUpdateIngestionEvent(userId: number, filtersForInvalidation?: ListIngestionEventsFilters) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: { eventId: number; patch: UpdateIngestionEventInput }) =>
      updateIngestionEvent(userId, input.eventId, input.patch),
    onSuccess: () => {
      const key = buildFiltersKey(filtersForInvalidation);
      queryClient.invalidateQueries({ queryKey: ingestionQueryKeys.list(userId, key) });
      queryClient.invalidateQueries({ queryKey: ['ingestionEvents', userId] });
      queryClient.invalidateQueries({ queryKey: ['postTransactionFeed', userId] });
    },
    onError: (error) => {
      console.error('Failed to update ingestion event:', error);
    },
  });
}

export function ingestionStatusesForFilter(filter: 'all' | IngestionParseStatus): IngestionParseStatus[] | undefined {
  if (filter === 'all') return undefined;
  return [filter];
}
