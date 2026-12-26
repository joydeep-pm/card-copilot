import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useDebounce } from 'use-debounce';
import Fuse from 'fuse.js';
import { getAllMerchants } from '@/db/operations/merchants';

/**
 * Hook for fuzzy merchant search with debouncing
 * @param searchTerm - Search query string
 * @returns Search results and loading state
 */
export function useMerchantSearch(searchTerm: string) {
  // Debounce search input (300ms)
  const [debouncedSearch] = useDebounce(searchTerm, 300);

  // Fetch all merchants once (cached forever since merchants rarely change)
  const { data: allMerchants = [] } = useQuery({
    queryKey: ['merchants'],
    queryFn: getAllMerchants,
    staleTime: Infinity, // Merchants data is static
  });

  // Create Fuse instance once (only recreated when merchants data changes)
  const fuse = useMemo(() => {
    if (allMerchants.length === 0) return null;

    return new Fuse(allMerchants, {
      keys: [
        { name: 'name', weight: 2 },
        { name: 'searchAliases', weight: 1.5 },
        'primaryCategory',
      ],
      threshold: 0.3,
      distance: 100,
      minMatchCharLength: 2,
      includeScore: true,
      shouldSort: true,
    });
  }, [allMerchants]);

  // Perform search when debounced search changes
  const results = useMemo(() => {
    if (!fuse || !debouncedSearch || debouncedSearch.trim().length < 2) {
      return [];
    }

    const searchResults = fuse.search(debouncedSearch);

    return searchResults.map((result) => ({
      ...result.item,
      confidence: Math.round((1 - (result.score || 0)) * 100),
    }));
  }, [fuse, debouncedSearch]);

  return {
    results,
    isSearching: searchTerm !== debouncedSearch,
    allMerchants,
  };
}
