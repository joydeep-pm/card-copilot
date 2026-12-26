import type { RuleVersionFingerprint } from '@/recommendation/ruleMetadata';

export interface RuleVersionSnapshot {
  timestamp: number;
  fingerprints: RuleVersionFingerprint[];
}

export interface RuleVersionChange {
  cardId: number;
  beforeFingerprint: string | null;
  afterFingerprint: string | null;
  beforeRuleCount: number | null;
  afterRuleCount: number | null;
  changeType: 'added' | 'removed' | 'updated' | 'unchanged';
}

export interface RuleVersionRegistryReport {
  snapshots: number;
  latestTimestamp: number | null;
  baselineTimestamp: number | null;
  totals: {
    cardsTracked: number;
    added: number;
    removed: number;
    updated: number;
    unchanged: number;
  };
  changedCards: RuleVersionChange[];
}

function toMap(fingerprints: RuleVersionFingerprint[]): Map<number, RuleVersionFingerprint> {
  const map = new Map<number, RuleVersionFingerprint>();
  fingerprints.forEach((f) => map.set(f.cardId, f));
  return map;
}

export function diffRuleVersionFingerprints(
  before: RuleVersionFingerprint[],
  after: RuleVersionFingerprint[]
): RuleVersionChange[] {
  const beforeMap = toMap(before);
  const afterMap = toMap(after);
  const cardIds = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort((a, b) => a - b);

  return cardIds.map((cardId) => {
    const prev = beforeMap.get(cardId) ?? null;
    const next = afterMap.get(cardId) ?? null;
    const changeType: RuleVersionChange['changeType'] =
      prev == null && next != null
        ? 'added'
        : prev != null && next == null
          ? 'removed'
          : prev != null && next != null && prev.fingerprint !== next.fingerprint
            ? 'updated'
            : 'unchanged';

    return {
      cardId,
      beforeFingerprint: prev?.fingerprint ?? null,
      afterFingerprint: next?.fingerprint ?? null,
      beforeRuleCount: prev?.ruleCount ?? null,
      afterRuleCount: next?.ruleCount ?? null,
      changeType,
    };
  });
}

export function buildRuleVersionRegistryReport(snapshots: RuleVersionSnapshot[]): RuleVersionRegistryReport {
  const sorted = [...snapshots].sort((a, b) => a.timestamp - b.timestamp);
  if (sorted.length === 0) {
    return {
      snapshots: 0,
      latestTimestamp: null,
      baselineTimestamp: null,
      totals: { cardsTracked: 0, added: 0, removed: 0, updated: 0, unchanged: 0 },
      changedCards: [],
    };
  }
  const baseline = sorted[0];
  const latest = sorted[sorted.length - 1];
  const changes = diffRuleVersionFingerprints(baseline.fingerprints, latest.fingerprints);

  return {
    snapshots: sorted.length,
    latestTimestamp: latest.timestamp,
    baselineTimestamp: baseline.timestamp,
    totals: {
      cardsTracked: changes.length,
      added: changes.filter((x) => x.changeType === 'added').length,
      removed: changes.filter((x) => x.changeType === 'removed').length,
      updated: changes.filter((x) => x.changeType === 'updated').length,
      unchanged: changes.filter((x) => x.changeType === 'unchanged').length,
    },
    changedCards: changes.filter((x) => x.changeType !== 'unchanged'),
  };
}
