import { eq } from 'drizzle-orm';
import type { RewardRule } from '@/db/schema';
import { buildRuleVersionFingerprint, type RuleVersionFingerprint } from '@/recommendation/ruleMetadata';
import {
  buildRuleVersionRegistryReport,
  type RuleVersionRegistryReport,
  type RuleVersionSnapshot,
} from '@/recommendation/ruleVersionRegistry';

const REGISTRY_VERSION = 1;
const DEFAULT_MAX_SNAPSHOTS = 20;

interface RuleVersionRegistryStore {
  version: number;
  updatedAt: string;
  snapshots: RuleVersionSnapshot[];
}

export interface RuleVersionRegistryMetadataAdapter {
  readValue(key: string): Promise<string | null>;
  writeValue(key: string, value: string): Promise<void>;
}

async function createDefaultAdapter(): Promise<RuleVersionRegistryMetadataAdapter> {
  const [{ db }, schema] = await Promise.all([import('@/db/client'), import('@/db/schema')]);
  const metadataTable = schema.metadata;

  return {
    async readValue(key) {
      const rows = await db
        .select({ value: metadataTable.value })
        .from(metadataTable)
        .where(eq(metadataTable.key, key))
        .limit(1);
      return rows[0]?.value ?? null;
    },
    async writeValue(key, value) {
      await db
        .insert(metadataTable)
        .values({ key, value })
        .onConflictDoUpdate({
          target: metadataTable.key,
          set: { value },
        });
    },
  };
}

function buildEmptyStore(now: Date): RuleVersionRegistryStore {
  return {
    version: REGISTRY_VERSION,
    updatedAt: now.toISOString(),
    snapshots: [],
  };
}

function normalizeFingerprint(raw: unknown): RuleVersionFingerprint | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const candidate = raw as Partial<RuleVersionFingerprint>;
  const cardId = Number(candidate.cardId);
  const fingerprint = typeof candidate.fingerprint === 'string' ? candidate.fingerprint.trim() : '';
  if (!Number.isFinite(cardId) || cardId <= 0 || !fingerprint) return null;

  const ruleCountRaw = Number(candidate.ruleCount);
  const ruleCount = Number.isFinite(ruleCountRaw) && ruleCountRaw >= 0 ? Math.floor(ruleCountRaw) : 0;
  const generatedAt =
    typeof candidate.generatedAt === 'string' && candidate.generatedAt.trim().length > 0
      ? candidate.generatedAt
      : new Date(0).toISOString();

  return {
    cardId,
    fingerprint,
    ruleCount,
    generatedAt,
  };
}

function normalizeSnapshot(raw: unknown): RuleVersionSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const candidate = raw as { timestamp?: unknown; fingerprints?: unknown };
  const timestamp = Number(candidate.timestamp);
  if (!Number.isFinite(timestamp)) return null;

  const fingerprints = Array.isArray(candidate.fingerprints)
    ? candidate.fingerprints.map(normalizeFingerprint).filter((entry): entry is RuleVersionFingerprint => entry !== null)
    : [];

  if (fingerprints.length === 0) return null;

  return {
    timestamp,
    fingerprints: fingerprints.sort((a, b) => a.cardId - b.cardId),
  };
}

function parseStore(rawValue: string | null, now: Date): RuleVersionRegistryStore {
  if (!rawValue) return buildEmptyStore(now);
  try {
    const parsed = JSON.parse(rawValue) as Partial<RuleVersionRegistryStore>;
    const snapshots = Array.isArray(parsed?.snapshots)
      ? parsed.snapshots.map(normalizeSnapshot).filter((entry): entry is RuleVersionSnapshot => entry !== null)
      : [];
    return {
      version: Number.isFinite(Number(parsed?.version)) ? Number(parsed?.version) : REGISTRY_VERSION,
      updatedAt:
        typeof parsed?.updatedAt === 'string' && parsed.updatedAt.trim().length > 0
          ? parsed.updatedAt
          : now.toISOString(),
      snapshots: snapshots.sort((a, b) => a.timestamp - b.timestamp),
    };
  } catch {
    return buildEmptyStore(now);
  }
}

function serializeStore(store: RuleVersionRegistryStore): string {
  return JSON.stringify({
    version: store.version,
    updatedAt: store.updatedAt,
    snapshots: store.snapshots,
  });
}

function toSnapshotSignature(snapshot: RuleVersionSnapshot): string {
  const normalized = [...snapshot.fingerprints]
    .sort((a, b) => a.cardId - b.cardId)
    .map((entry) => `${entry.cardId}:${entry.fingerprint}:${entry.ruleCount}`);
  return normalized.join('|');
}

function snapshotsEqual(a: RuleVersionSnapshot | null, b: RuleVersionSnapshot): boolean {
  if (!a) return false;
  return toSnapshotSignature(a) === toSnapshotSignature(b);
}

export function buildRuleVersionMetadataKey(userId: number): string {
  return `rule_version_registry_v1:user:${Math.max(0, Math.trunc(userId))}`;
}

export function buildRuleVersionSnapshot(input: {
  cardDbIds: number[];
  rewardRules: RewardRule[];
  now?: Date;
}): RuleVersionSnapshot | null {
  const now = input.now ?? new Date();
  const cardDbIds = Array.from(
    new Set(input.cardDbIds.filter((cardId): cardId is number => Number.isFinite(cardId) && cardId > 0))
  ).sort((a, b) => a - b);

  if (cardDbIds.length === 0) return null;

  return {
    timestamp: now.getTime(),
    fingerprints: cardDbIds.map((cardId) => buildRuleVersionFingerprint(cardId, input.rewardRules, { now })),
  };
}

export interface RuleVersionLifecycleResult {
  stored: boolean;
  report: RuleVersionRegistryReport;
  snapshots: RuleVersionSnapshot[];
}

export async function recordRuleVersionSnapshotForUser(input: {
  userId: number;
  cardDbIds: number[];
  rewardRules: RewardRule[];
  now?: Date;
  maxSnapshots?: number;
  adapter?: RuleVersionRegistryMetadataAdapter;
}): Promise<RuleVersionLifecycleResult> {
  const now = input.now ?? new Date();
  const adapter = input.adapter ?? (await createDefaultAdapter());
  const maxSnapshots = Math.max(2, Math.trunc(input.maxSnapshots ?? DEFAULT_MAX_SNAPSHOTS));
  const key = buildRuleVersionMetadataKey(input.userId);
  const storedValue = await adapter.readValue(key);
  const currentStore = parseStore(storedValue, now);

  const nextSnapshot = buildRuleVersionSnapshot({
    cardDbIds: input.cardDbIds,
    rewardRules: input.rewardRules,
    now,
  });

  if (!nextSnapshot) {
    return {
      stored: false,
      snapshots: currentStore.snapshots,
      report: buildRuleVersionRegistryReport(currentStore.snapshots),
    };
  }

  const previousSnapshot = currentStore.snapshots[currentStore.snapshots.length - 1] ?? null;
  const shouldStore = !snapshotsEqual(previousSnapshot, nextSnapshot);
  const nextSnapshots = shouldStore
    ? [...currentStore.snapshots, nextSnapshot].slice(-maxSnapshots)
    : currentStore.snapshots;

  if (shouldStore) {
    await adapter.writeValue(
      key,
      serializeStore({
        version: REGISTRY_VERSION,
        updatedAt: now.toISOString(),
        snapshots: nextSnapshots,
      })
    );
  }

  return {
    stored: shouldStore,
    snapshots: nextSnapshots,
    report: buildRuleVersionRegistryReport(nextSnapshots),
  };
}

export async function getRuleVersionRegistryReportForUser(
  userId: number,
  options?: { adapter?: RuleVersionRegistryMetadataAdapter; now?: Date }
): Promise<RuleVersionRegistryReport> {
  const now = options?.now ?? new Date();
  const adapter = options?.adapter ?? (await createDefaultAdapter());
  const key = buildRuleVersionMetadataKey(userId);
  const storedValue = await adapter.readValue(key);
  const currentStore = parseStore(storedValue, now);
  return buildRuleVersionRegistryReport(currentStore.snapshots);
}
