export interface PromoOfferParseInput {
  subject?: string | null;
  body?: string | null;
  from?: string | null;
}

export interface PromoOfferParseResult {
  hasPromoSignals: boolean;
  expiresAt: string | null;
  expiresInDays: number | null;
  bonusRate: number | null;
  confidence: number;
  reasons: string[];
}

function normalizeText(...parts: (string | null | undefined)[]): string {
  return parts
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function parseDateCandidate(day: number, month: number, year: number): Date | null {
  const safeYear = year < 100 ? 2000 + year : year;
  const date = new Date(Date.UTC(safeYear, month - 1, day, 23, 59, 59));
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== safeYear ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

function extractExplicitExpiry(text: string): { date: Date | null; reason: string | null } {
  const patterns = [
    /(?:valid till|valid until|expires on|expiry|offer ends on)\s*[:\-]?\s*(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/i,
    /(?:valid till|valid until|expires on|offer ends on)\s*[:\-]?\s*(\d{1,2})\s+([a-z]{3,9})(?:\s+(\d{2,4}))?/i,
  ];

  const monthMap: Record<string, number> = {
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12,
  };

  const slashMatch = text.match(patterns[0]);
  if (slashMatch) {
    const day = Number(slashMatch[1]);
    const month = Number(slashMatch[2]);
    const year = Number(slashMatch[3] || new Date().getUTCFullYear());
    return { date: parseDateCandidate(day, month, year), reason: 'explicit_date_numeric' };
  }

  const monthNameMatch = text.match(patterns[1]);
  if (monthNameMatch) {
    const day = Number(monthNameMatch[1]);
    const month = monthMap[(monthNameMatch[2] || '').toLowerCase()];
    const year = Number(monthNameMatch[3] || new Date().getUTCFullYear());
    if (!month) return { date: null, reason: null };
    return { date: parseDateCandidate(day, month, year), reason: 'explicit_date_month_name' };
  }

  return { date: null, reason: null };
}

function extractRelativeExpiry(text: string): { date: Date | null; days: number | null; reason: string | null } {
  const match = text.match(/(?:expires?|valid)\s+(?:in|for)\s+(\d{1,3})\s+days?/i);
  if (!match) return { date: null, days: null, reason: null };
  const days = Number(match[1]);
  if (!Number.isFinite(days) || days <= 0) return { date: null, days: null, reason: null };
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return { date, days, reason: 'relative_days' };
}

function extractPromoBonusRate(text: string): { bonusRate: number | null; reason: string | null } {
  const pctMatch = text.match(/(?:up to\s*)?(\d{1,2}(?:\.\d+)?)%\s*(?:cashback|reward|rewards|back|value back)/i);
  if (!pctMatch) return { bonusRate: null, reason: null };
  const pct = Number(pctMatch[1]);
  if (!Number.isFinite(pct) || pct <= 0) return { bonusRate: null, reason: null };
  return { bonusRate: Math.min(0.5, Math.round((pct / 100) * 1000) / 1000), reason: 'promo_rate_pct' };
}

export function parsePromoOfferDetails(input: PromoOfferParseInput): PromoOfferParseResult {
  const text = normalizeText(input.subject, input.body, input.from);
  const reasons: string[] = [];
  let confidence = 0.1;

  const hasPromoSignals = /(offer|cashback|bonus|discount|coupon|voucher|welcome benefit|limited period)/i.test(text);
  if (hasPromoSignals) {
    confidence += 0.35;
    reasons.push('promo_keywords');
  }

  const bonus = extractPromoBonusRate(text);
  if (bonus.bonusRate !== null && bonus.reason) {
    confidence += 0.2;
    reasons.push(bonus.reason);
  }

  const explicit = extractExplicitExpiry(text);
  if (explicit.date && explicit.reason) {
    confidence += 0.4;
    reasons.push(explicit.reason);
    return {
      hasPromoSignals,
      expiresAt: explicit.date.toISOString(),
      expiresInDays: null,
      bonusRate: bonus.bonusRate,
      confidence: Math.min(0.99, Math.round(confidence * 100) / 100),
      reasons,
    };
  }

  const relative = extractRelativeExpiry(text);
  if (relative.date && relative.reason) {
    confidence += 0.25;
    reasons.push(relative.reason);
    return {
      hasPromoSignals,
      expiresAt: relative.date.toISOString(),
      expiresInDays: relative.days,
      bonusRate: bonus.bonusRate,
      confidence: Math.min(0.99, Math.round(confidence * 100) / 100),
      reasons,
    };
  }

  return {
    hasPromoSignals,
    expiresAt: null,
    expiresInDays: null,
    bonusRate: bonus.bonusRate,
    confidence: Math.min(0.99, Math.round(confidence * 100) / 100),
    reasons,
  };
}
