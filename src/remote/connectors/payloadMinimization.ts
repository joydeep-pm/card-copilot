export interface MinimizeIngestionPayloadInput {
  source: 'gmail' | 'sms' | string;
  rawPayload: Record<string, unknown> | null | undefined;
  parsedPayload: Record<string, unknown> | null | undefined;
  includeSensitiveRaw?: boolean;
}

function hashString(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `h${(hash >>> 0).toString(16)}`;
}

function previewText(value: string) {
  const compact = value.replace(/\s+/g, ' ').trim();
  return compact.length > 80 ? `${compact.slice(0, 80)}…` : compact;
}

function minimizeGmailRaw(raw: Record<string, unknown>, includeSensitiveRaw: boolean) {
  const snippet = typeof raw.snippet === 'string' ? raw.snippet : '';
  return {
    id: raw.id ?? null,
    threadId: raw.threadId ?? null,
    from: raw.from ?? null,
    subject: raw.subject ?? null,
    ...(includeSensitiveRaw
      ? { snippet }
      : {
          snippetPreview: previewText(snippet),
          snippetLength: snippet.length,
          snippetHash: hashString(snippet),
        }),
  };
}

function minimizeSmsRaw(raw: Record<string, unknown>, includeSensitiveRaw: boolean) {
  const body = typeof raw.body === 'string' ? raw.body : '';
  return {
    id: raw.id ?? null,
    sender: raw.sender ?? null,
    ...(includeSensitiveRaw
      ? { body }
      : {
          bodyPreview: previewText(body),
          bodyLength: body.length,
          bodyHash: hashString(body),
        }),
  };
}

function minimizeParsedPayload(parsed: Record<string, unknown> | null | undefined) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return parsed ?? null;
  const next = { ...parsed };
  const reasons = Array.isArray(next.reasons) ? next.reasons.slice(0, 8) : next.reasons;
  next.reasons = reasons;
  if (next.promoOffer && typeof next.promoOffer === 'object' && !Array.isArray(next.promoOffer)) {
    const promo = { ...(next.promoOffer as Record<string, unknown>) };
    if (Array.isArray(promo.reasons)) {
      promo.reasons = promo.reasons.slice(0, 8);
    }
    next.promoOffer = promo;
  }
  return next;
}

export function minimizeIngestionPayloads(input: MinimizeIngestionPayloadInput) {
  const includeSensitiveRaw = input.includeSensitiveRaw === true;
  const raw = input.rawPayload && typeof input.rawPayload === 'object' && !Array.isArray(input.rawPayload)
    ? (input.rawPayload as Record<string, unknown>)
    : null;

  let rawPayload = raw;
  if (raw) {
    if (input.source === 'gmail') rawPayload = minimizeGmailRaw(raw, includeSensitiveRaw);
    else if (input.source === 'sms') rawPayload = minimizeSmsRaw(raw, includeSensitiveRaw);
  }

  return {
    rawPayload,
    parsedPayload: minimizeParsedPayload(input.parsedPayload),
  };
}

