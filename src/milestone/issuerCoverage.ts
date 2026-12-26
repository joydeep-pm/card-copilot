import type { MilestoneDefinition } from '@/db/schema';
import { classifyMilestoneBenefit, type MilestoneBenefitBucket } from '@/milestone/coverage';

export interface IssuerCardReference {
  cardDbId: number | null;
  issuer: string | null;
}

export interface IssuerMilestoneCoverageRow {
  issuerKey: string;
  issuerLabel: string;
  cardCount: number;
  milestoneCount: number;
  byBucket: Record<MilestoneBenefitBucket, number>;
}

export interface IssuerMilestoneCoverageReport {
  totalIssuers: number;
  issuersWithMilestones: number;
  coveragePct: number;
  byIssuer: IssuerMilestoneCoverageRow[];
  missingIssuerKeys: string[];
  unknownIssuerCardIds: number[];
  status: 'pass' | 'warn' | 'fail';
  issues: string[];
}

function pct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 10000) / 100;
}

function emptyBucketCounts(): Record<MilestoneBenefitBucket, number> {
  return {
    fee_waiver: 0,
    welcome_bonus: 0,
    cashback_bonus: 0,
    points_bonus: 0,
    voucher: 0,
    lounge: 0,
    movie: 0,
    golf: 0,
    transaction_count: 0,
    category_spend: 0,
    other: 0,
  };
}

function canonicalIssuerFromText(value: string): string {
  const normalized = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!normalized) return 'unknown';
  if (normalized.includes('hdfc')) return 'hdfc';
  if (normalized.includes('icici')) return 'icici';
  if (normalized.includes('statebank') || normalized === 'sbi' || normalized.startsWith('sbi')) return 'sbi';
  if (normalized.includes('axis')) return 'axis';
  if (normalized.includes('americanexpress') || normalized.includes('amex')) return 'amex';
  if (normalized.includes('kotak')) return 'kotak';
  if (normalized.includes('indusind')) return 'indusind';
  if (normalized.includes('yesbank') || normalized === 'yes') return 'yes_bank';
  if (normalized.includes('idfc')) return 'idfc';
  if (normalized.includes('au')) return 'au';
  return normalized;
}

export function normalizeIssuerKey(issuer: string | null | undefined): string {
  if (!issuer) return 'unknown';
  return canonicalIssuerFromText(issuer);
}

export function buildIssuerMilestoneCoverageReport(
  cards: IssuerCardReference[],
  definitions: MilestoneDefinition[]
): IssuerMilestoneCoverageReport {
  const cardIdsByIssuer = new Map<string, Set<number>>();
  const labelByIssuer = new Map<string, string>();
  const cardIssuerByCardId = new Map<number, string>();
  const unknownIssuerCardIds: number[] = [];

  for (const card of cards) {
    if (!card.cardDbId) continue;
    const issuerKey = normalizeIssuerKey(card.issuer);
    if (issuerKey === 'unknown') {
      unknownIssuerCardIds.push(card.cardDbId);
      continue;
    }
    if (!cardIdsByIssuer.has(issuerKey)) cardIdsByIssuer.set(issuerKey, new Set<number>());
    cardIdsByIssuer.get(issuerKey)?.add(card.cardDbId);
    cardIssuerByCardId.set(card.cardDbId, issuerKey);
    if (!labelByIssuer.has(issuerKey) && card.issuer) labelByIssuer.set(issuerKey, card.issuer);
  }

  const coverageByIssuer = new Map<string, IssuerMilestoneCoverageRow>();
  for (const [issuerKey, ids] of cardIdsByIssuer.entries()) {
    coverageByIssuer.set(issuerKey, {
      issuerKey,
      issuerLabel: labelByIssuer.get(issuerKey) ?? issuerKey.toUpperCase(),
      cardCount: ids.size,
      milestoneCount: 0,
      byBucket: emptyBucketCounts(),
    });
  }

  for (const definition of definitions) {
    const issuerKey = cardIssuerByCardId.get(definition.cardId);
    if (!issuerKey) continue;
    const row = coverageByIssuer.get(issuerKey);
    if (!row) continue;
    row.milestoneCount += 1;
    const bucket = classifyMilestoneBenefit(definition);
    row.byBucket[bucket] += 1;
  }

  const byIssuer = [...coverageByIssuer.values()].sort((a, b) => b.milestoneCount - a.milestoneCount || a.issuerKey.localeCompare(b.issuerKey));
  const totalIssuers = byIssuer.length;
  const issuersWithMilestones = byIssuer.filter((row) => row.milestoneCount > 0).length;
  const coveragePct = pct(issuersWithMilestones, totalIssuers);
  const missingIssuerKeys = byIssuer.filter((row) => row.milestoneCount === 0).map((row) => row.issuerKey);

  const issues: string[] = [];
  if (totalIssuers === 0) {
    issues.push('No issuer-linked cards found for milestone coverage mapping.');
  } else {
    if (coveragePct < 40) issues.push(`Issuer milestone coverage is critically low (${coveragePct}%).`);
    else if (coveragePct < 75) issues.push(`Issuer milestone coverage is below target (${coveragePct}%).`);
    if (missingIssuerKeys.length > 0) {
      issues.push(`Missing milestone definitions for issuers: ${missingIssuerKeys.join(', ')}.`);
    }
  }
  if (unknownIssuerCardIds.length > 0) {
    issues.push(`Found cards with unknown issuer normalization (${unknownIssuerCardIds.length}).`);
  }

  const status: IssuerMilestoneCoverageReport['status'] =
    issues.some((issue) => issue.includes('critically low')) ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    totalIssuers,
    issuersWithMilestones,
    coveragePct,
    byIssuer,
    missingIssuerKeys,
    unknownIssuerCardIds: unknownIssuerCardIds.slice(0, 50),
    status,
    issues,
  };
}
