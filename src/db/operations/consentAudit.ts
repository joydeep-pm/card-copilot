import { and, desc, eq, gte, lte } from 'drizzle-orm';
import { db } from '@/db/client';
import { consentAuditEvents } from '@/db/schema';
import { queueSupabaseUserSync } from '@/remote/sync';

export type ConsentAuditSource =
  | 'onboarding_tutorial'
  | 'settings_data_access'
  | 'settings_advanced'
  | 'settings_automation'
  | 'settings_general'
  | 'system';

export type ConsentAuditEventType =
  | 'viewed'
  | 'granted'
  | 'revoked'
  | 'updated'
  | 'permission_requested'
  | 'permission_granted'
  | 'permission_denied'
  | 'connector_connected'
  | 'connector_disconnected';

export interface CreateConsentAuditEventInput {
  userId: number;
  source: ConsentAuditSource | string;
  consentKey: string;
  eventType: ConsentAuditEventType | string;
  previousValue?: string | null;
  newValue?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface ListConsentAuditEventsInput {
  source?: string;
  consentKey?: string;
  limit?: number;
}

export interface ExportConsentAuditEventsInput extends ListConsentAuditEventsInput {
  from?: Date;
  to?: Date;
}

export interface ConsentAuditExportRow {
  id: number;
  userId: number;
  source: string;
  consentKey: string;
  eventType: string;
  previousValue: string | null;
  newValue: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ConsentAuditExportBundle {
  rows: ConsentAuditExportRow[];
  csv: string;
  summary: {
    total: number;
    byEventType: Record<string, number>;
    byConsentKey: Record<string, number>;
    bySource: Record<string, number>;
    latestEventAt: string | null;
  };
}

function normalizeValue(value?: string | null): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  return trimmed ? trimmed.slice(0, 128) : null;
}

function normalizeSource(source: string): string {
  const value = source.trim().toLowerCase();
  return value ? value.slice(0, 64) : 'system';
}

function normalizeEventType(eventType: string): string {
  const value = eventType.trim().toLowerCase();
  return value ? value.slice(0, 64) : 'updated';
}

function normalizeConsentKey(consentKey: string): string {
  const value = consentKey.trim();
  return value ? value.slice(0, 120) : 'unknown';
}

function normalizeMetadata(metadata?: Record<string, unknown> | null) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return null;
  }
  return metadata;
}

export async function createConsentAuditEvent(input: CreateConsentAuditEventInput) {
  if (!Number.isFinite(input.userId) || input.userId <= 0) return null;

  const [row] = await db
    .insert(consentAuditEvents)
    .values({
      userId: input.userId,
      source: normalizeSource(input.source),
      consentKey: normalizeConsentKey(input.consentKey),
      eventType: normalizeEventType(input.eventType),
      previousValue: normalizeValue(input.previousValue),
      newValue: normalizeValue(input.newValue),
      metadata: normalizeMetadata(input.metadata),
      createdAt: new Date(),
    })
    .returning();

  queueSupabaseUserSync(input.userId);
  return row;
}

export async function listConsentAuditEvents(
  userId: number,
  filters: ListConsentAuditEventsInput = {}
) {
  const predicates = [eq(consentAuditEvents.userId, userId)];

  if (filters.source) {
    predicates.push(eq(consentAuditEvents.source, normalizeSource(filters.source)));
  }
  if (filters.consentKey) {
    predicates.push(eq(consentAuditEvents.consentKey, normalizeConsentKey(filters.consentKey)));
  }

  return db
    .select()
    .from(consentAuditEvents)
    .where(and(...predicates))
    .orderBy(desc(consentAuditEvents.createdAt))
    .limit(Math.max(1, Math.min(filters.limit ?? 100, 500)));
}

function csvEscape(value: unknown): string {
  if (value == null) return '';
  const raw =
    typeof value === 'string'
      ? value
      : typeof value === 'object'
        ? JSON.stringify(value)
        : String(value);
  if (/[",\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function formatConsentAuditEventsCsv(rows: ConsentAuditExportRow[]): string {
  const headers = [
    'id',
    'userId',
    'createdAt',
    'source',
    'consentKey',
    'eventType',
    'previousValue',
    'newValue',
    'metadata',
  ];
  const lines = [headers.join(',')];
  rows.forEach((row) => {
    lines.push([
      row.id,
      row.userId,
      row.createdAt,
      row.source,
      row.consentKey,
      row.eventType,
      row.previousValue,
      row.newValue,
      row.metadata,
    ].map(csvEscape).join(','));
  });
  return lines.join('\n');
}

export function summarizeConsentAuditEvents(rows: ConsentAuditExportRow[]) {
  const byEventType: Record<string, number> = {};
  const byConsentKey: Record<string, number> = {};
  const bySource: Record<string, number> = {};
  let latestEventAt: string | null = null;

  rows.forEach((row) => {
    byEventType[row.eventType] = (byEventType[row.eventType] ?? 0) + 1;
    byConsentKey[row.consentKey] = (byConsentKey[row.consentKey] ?? 0) + 1;
    bySource[row.source] = (bySource[row.source] ?? 0) + 1;
    if (!latestEventAt || row.createdAt > latestEventAt) {
      latestEventAt = row.createdAt;
    }
  });

  return {
    total: rows.length,
    byEventType,
    byConsentKey,
    bySource,
    latestEventAt,
  };
}

export async function exportConsentAuditEvents(
  userId: number,
  filters: ExportConsentAuditEventsInput = {}
): Promise<ConsentAuditExportBundle> {
  const predicates = [eq(consentAuditEvents.userId, userId)];

  if (filters.source) {
    predicates.push(eq(consentAuditEvents.source, normalizeSource(filters.source)));
  }
  if (filters.consentKey) {
    predicates.push(eq(consentAuditEvents.consentKey, normalizeConsentKey(filters.consentKey)));
  }
  if (filters.from) {
    predicates.push(gte(consentAuditEvents.createdAt, filters.from));
  }
  if (filters.to) {
    predicates.push(lte(consentAuditEvents.createdAt, filters.to));
  }

  const rawRows = await db
    .select()
    .from(consentAuditEvents)
    .where(and(...predicates))
    .orderBy(desc(consentAuditEvents.createdAt))
    .limit(Math.max(1, Math.min(filters.limit ?? 2000, 10_000)));

  const rows = rawRows.map<ConsentAuditExportRow>((row) => ({
      id: row.id,
      userId: row.userId,
      source: row.source,
      consentKey: row.consentKey,
      eventType: row.eventType,
      previousValue: row.previousValue ?? null,
      newValue: row.newValue ?? null,
      metadata:
        row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, unknown>)
          : null,
      createdAt:
        row.createdAt instanceof Date
          ? row.createdAt.toISOString()
          : new Date(row.createdAt).toISOString(),
    }));

  return {
    rows,
    csv: formatConsentAuditEventsCsv(rows),
    summary: summarizeConsentAuditEvents(rows),
  };
}
