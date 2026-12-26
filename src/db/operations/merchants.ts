import { db } from '@/db/client';
import { merchants } from '@/db/schema';
import Fuse from 'fuse.js';
import type { Merchant } from '@/db/schema';
import {
  categorizeMerchantHybrid,
  type MerchantCategoryMatch,
  type MerchantCategoryMethod,
} from './merchantCategorization';

export { categorizeMerchantHybrid };
export type { MerchantCategoryMatch, MerchantCategoryMethod };

/**
 * Get all merchants from database
 * @returns Array of all merchants
 */
export async function getAllMerchants(): Promise<Merchant[]> {
  return await db.select().from(merchants);
}

/**
 * Merchant search result with confidence score
 */
export interface MerchantSearchResult extends Merchant {
  confidence: number;
}

/**
 * Search merchants using fuzzy matching with Fuse.js
 * @param searchTerm - Search query string
 * @param merchants - Array of merchants to search through
 * @returns Array of matched merchants with confidence scores
 */
export function searchMerchants(
  searchTerm: string,
  merchantsList: Merchant[]
): MerchantSearchResult[] {
  // Return empty array if search term is too short
  if (!searchTerm || searchTerm.trim().length < 2) {
    return [];
  }

  // Create Fuse.js instance with optimized configuration
  const fuse = new Fuse(merchantsList, {
    keys: [
      { name: 'name', weight: 2 }, // Highest weight for merchant name
      { name: 'searchAliases', weight: 1.5 }, // Medium weight for aliases
      'primaryCategory', // Lower weight for category
    ],
    threshold: 0.3, // Balance between accuracy and flexibility
    distance: 100,
    minMatchCharLength: 2,
    includeScore: true,
    shouldSort: true,
  });

  // Perform search and map results with confidence scores
  const results = fuse.search(searchTerm);

  return results.map((result) => ({
    ...result.item,
    confidence: Math.round((1 - (result.score || 0)) * 100), // Convert Fuse score to confidence percentage
  }));
}
