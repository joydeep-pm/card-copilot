/**
 * Channel vocabulary.
 * - "pos" (matrix data) and "offline" (UI, reward rules) both mean card-present in-store.
 *   They are one channel, canonically "offline".
 * - "app" and "online" are NOT equated; "upi" stays distinct. Anything unrecognised is kept
 *   as-is and matches only rules that list it explicitly or use "any".
 */
export function canonicalChannel(value: string | null | undefined): string {
  const channel = (value ?? '').trim().toLowerCase();
  return channel === 'pos' ? 'offline' : channel;
}
