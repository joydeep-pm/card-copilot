/**
 * Resolve a merchant-level MCC from merchant metadata.
 * Only a single explicit 4-digit `mcc` is trusted. Category-level lists (commonMccs),
 * arrays, short codes and unparseable metadata return null: an MCC is never inferred.
 */
export function resolveMerchantMcc(metadata: unknown): string | null {
  let source: unknown = metadata;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      return null;
    }
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const raw = (source as Record<string, unknown>).mcc;
  const text = typeof raw === 'number' && Number.isFinite(raw) ? String(Math.trunc(raw)) : typeof raw === 'string' ? raw.trim() : '';
  return /^\d{4}$/.test(text) ? text : null;
}
