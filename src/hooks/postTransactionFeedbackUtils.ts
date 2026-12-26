import type { IngestionEvent } from '@/db/schema';

interface ParsedPayloadShape {
  merchantId?: unknown;
  merchantName?: unknown;
  merchantLabel?: unknown;
  merchantCategory?: unknown;
  channel?: unknown;
  amount?: unknown;
}

export interface PostTransactionContext {
  eventId: number;
  merchantId: number | null;
  merchantName: string;
  merchantCategory: string;
  channel: string;
  amount: number;
  source: string;
  eventTimestamp: Date | null;
}

function getPayloadObject(payload: unknown): ParsedPayloadShape {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {};
  }
  return payload as ParsedPayloadShape;
}

function parseMerchantId(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.floor(raw);
  }
  if (typeof raw === 'string') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.floor(parsed);
    }
  }
  return null;
}

function parseAmount(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  if (typeof raw === 'string') {
    const normalized = Number(raw.replace(/[^\d.]/g, ''));
    if (Number.isFinite(normalized) && normalized > 0) {
      return Math.round(normalized);
    }
  }
  return null;
}

function parseString(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeChannel(raw: string | null): string {
  if (!raw) return 'online';
  const lowered = raw.toLowerCase();
  if (lowered === 'any') return 'online';
  if (lowered === 'offline') return 'pos';
  return lowered;
}

export function derivePostTransactionContext(events: IngestionEvent[]): PostTransactionContext | null {
  for (const event of events) {
    const payload = getPayloadObject(event.parsedPayload);
    const merchantName =
      parseString(event.merchantLabel) ??
      parseString(payload.merchantName) ??
      parseString(payload.merchantLabel);
    const amount = parseAmount(event.amount) ?? parseAmount(payload.amount);

    if (!merchantName || !amount) continue;

    const merchantCategory = parseString(payload.merchantCategory) ?? 'all';
    const merchantId = parseMerchantId(payload.merchantId);
    const eventChannel = parseString(event.channel);
    const payloadChannel = parseString(payload.channel);
    const selectedChannel =
      eventChannel && eventChannel.toLowerCase() !== 'any' ? eventChannel : payloadChannel;

    return {
      eventId: event.id,
      merchantId,
      merchantName,
      merchantCategory,
      channel: normalizeChannel(selectedChannel),
      amount,
      source: event.source,
      eventTimestamp: event.eventTimestamp ?? null,
    };
  }

  return null;
}
