import type { ImageSourcePropType } from 'react-native';
import { normalizeMerchantKey } from '@/recommendation/merchantKey';
import { LOGO_MAP } from './logoMap';

/**
 * Returns the bundled logo asset for a merchant, or null if none exists.
 */
export function getMerchantLogo(merchantName: string): ImageSourcePropType | null {
  const key = normalizeMerchantKey(merchantName);
  return LOGO_MAP[key] ?? null;
}

/**
 * Returns 1–2 character initials for fallback avatar display.
 */
export function getMerchantInitials(merchantName: string): string {
  const trimmed = merchantName.trim();
  if (!trimmed) return '?';
  return trimmed.charAt(0).toUpperCase();
}
