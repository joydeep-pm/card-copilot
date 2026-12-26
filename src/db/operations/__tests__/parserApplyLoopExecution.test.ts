import { applyParserAdaptationPlanExecution, type ParserApplyLoopAdapter } from '@/db/operations/parserApplyLoopExecution';
import type { ParserAdaptationPlanItem } from '@/remote/parsers/parserAdaptationWorkflow';

function item(overrides: Partial<ParserAdaptationPlanItem>): ParserAdaptationPlanItem {
  return {
    id: 'gmail|swiggy|transaction|merchant_alias_expansion',
    candidateKey: 'gmail:swiggy:transaction',
    merchantKey: 'swiggy',
    merchantLabel: 'Swiggy',
    source: 'gmail',
    eventKind: 'transaction',
    action: 'merchant_alias_expansion',
    priority: 'high',
    score: 10,
    confidence: 0.82,
    rationale: 'alias gap',
    sampleEventIds: [101, 102],
    patchTemplate: { aliasesToAdd: ['Swiggy'] },
    ...overrides,
  };
}

describe('db/operations/parserApplyLoopExecution', () => {
  it('applies high-confidence alias expansion and annotates events', async () => {
    const calls: { annotations: number[] } = { annotations: [] };
    const adapter: ParserApplyLoopAdapter = {
      resolveMerchantForKey: jest.fn().mockResolvedValue({ id: 1, searchAliases: ['Swiggy Instamart'] }),
      upsertMerchantAlias: jest.fn().mockResolvedValue(true),
      annotateIngestionEvents: jest.fn(async (_userId, ids) => {
        calls.annotations.push(...ids);
        return ids.length;
      }),
    };

    const result = await applyParserAdaptationPlanExecution({
      userId: 9,
      adaptationPlan: [item({})],
      applyLoopGateStatus: 'pass',
      adapter,
      now: new Date('2026-02-28T10:00:00.000Z'),
    });

    expect(result.attempted).toBe(1);
    expect(result.applied).toBe(1);
    expect(result.aliasUpdates).toBe(1);
    expect(result.eventAnnotations).toBe(2);
    expect(calls.annotations).toEqual([101, 102]);
  });

  it('skips non-high-priority items when gate is warn', async () => {
    const adapter: ParserApplyLoopAdapter = {
      resolveMerchantForKey: jest.fn().mockResolvedValue(null),
      upsertMerchantAlias: jest.fn().mockResolvedValue(false),
      annotateIngestionEvents: jest.fn(async (_userId, _ids) => 0),
    };

    const result = await applyParserAdaptationPlanExecution({
      userId: 9,
      adaptationPlan: [
        item({ priority: 'medium', confidence: 0.75, action: 'parser_pattern_review', sampleEventIds: [] }),
      ],
      applyLoopGateStatus: 'warn',
      adapter,
    });

    expect(result.applied).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.skippedReasons.join(' ')).toContain('Warn gate allows only high-priority auto application');
  });

  it('skips all items when gate is fail', async () => {
    const adapter: ParserApplyLoopAdapter = {
      resolveMerchantForKey: jest.fn(),
      upsertMerchantAlias: jest.fn(),
      annotateIngestionEvents: jest.fn(async () => 0),
    };

    const result = await applyParserAdaptationPlanExecution({
      userId: 9,
      adaptationPlan: [item({ priority: 'high', confidence: 0.9 })],
      applyLoopGateStatus: 'fail',
      adapter,
    });

    expect(result.applied).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.skippedReasons[0]).toContain('gate is not ready');
    expect(adapter.resolveMerchantForKey).not.toHaveBeenCalled();
  });

  it('skips items below confidence threshold', async () => {
    const adapter: ParserApplyLoopAdapter = {
      resolveMerchantForKey: jest.fn(),
      upsertMerchantAlias: jest.fn(),
      annotateIngestionEvents: jest.fn(async () => 0),
    };

    const result = await applyParserAdaptationPlanExecution({
      userId: 9,
      adaptationPlan: [item({ confidence: 0.3 })],
      applyLoopGateStatus: 'pass',
      minConfidence: 0.5,
      adapter,
    });

    expect(result.applied).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.skippedReasons[0]).toContain('Confidence below threshold');
  });

  it('skips merchant_alias_expansion when merchant not found in catalog', async () => {
    const adapter: ParserApplyLoopAdapter = {
      resolveMerchantForKey: jest.fn().mockResolvedValue(null),
      upsertMerchantAlias: jest.fn(),
      annotateIngestionEvents: jest.fn(async () => 0),
    };

    const result = await applyParserAdaptationPlanExecution({
      userId: 9,
      adaptationPlan: [item({ action: 'merchant_alias_expansion', confidence: 0.9 })],
      applyLoopGateStatus: 'pass',
      adapter,
    });

    expect(result.applied).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.skippedReasons[0]).toContain('No merchant catalog row matched');
    expect(adapter.upsertMerchantAlias).not.toHaveBeenCalled();
  });

  it('handles mixed success/failure across multiple plan items', async () => {
    let callCount = 0;
    const adapter: ParserApplyLoopAdapter = {
      resolveMerchantForKey: jest.fn().mockImplementation(async () => {
        callCount += 1;
        return callCount === 1 ? { id: 1, searchAliases: [] } : null;
      }),
      upsertMerchantAlias: jest.fn().mockResolvedValue(true),
      annotateIngestionEvents: jest.fn(async (_userId, ids) => ids.length),
    };

    const result = await applyParserAdaptationPlanExecution({
      userId: 9,
      adaptationPlan: [
        item({ id: 'item-1', merchantKey: 'merchant-a', confidence: 0.9, sampleEventIds: [1] }),
        item({ id: 'item-2', merchantKey: 'merchant-b', confidence: 0.9, sampleEventIds: [2] }),
        item({ id: 'item-3', merchantKey: 'merchant-c', confidence: 0.3, sampleEventIds: [3] }),
      ],
      applyLoopGateStatus: 'pass',
      adapter,
    });

    expect(result.attempted).toBe(3);
    expect(result.applied).toBe(1);
    expect(result.skipped).toBe(2);
    expect(result.aliasUpdates).toBe(1);
    expect(result.eventAnnotations).toBe(3);
  });

  it('handles empty adaptation plan', async () => {
    const adapter: ParserApplyLoopAdapter = {
      resolveMerchantForKey: jest.fn(),
      upsertMerchantAlias: jest.fn(),
      annotateIngestionEvents: jest.fn(),
    };

    const result = await applyParserAdaptationPlanExecution({
      userId: 9,
      adaptationPlan: [],
      applyLoopGateStatus: 'pass',
      adapter,
    });

    expect(result.attempted).toBe(0);
    expect(result.applied).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.aliasUpdates).toBe(0);
    expect(result.eventAnnotations).toBe(0);
  });

  it('filters out observe_only items from execution', async () => {
    const adapter: ParserApplyLoopAdapter = {
      resolveMerchantForKey: jest.fn(),
      upsertMerchantAlias: jest.fn(),
      annotateIngestionEvents: jest.fn(),
    };

    const result = await applyParserAdaptationPlanExecution({
      userId: 9,
      adaptationPlan: [
        item({ action: 'observe_only' }),
        item({ action: 'parser_pattern_review' }),
      ],
      applyLoopGateStatus: 'pass',
      adapter,
    });

    expect(result.attempted).toBe(1);
  });

  it('deduplicates skipped reasons', async () => {
    const adapter: ParserApplyLoopAdapter = {
      resolveMerchantForKey: jest.fn().mockResolvedValue(null),
      upsertMerchantAlias: jest.fn(),
      annotateIngestionEvents: jest.fn(async () => 0),
    };

    const result = await applyParserAdaptationPlanExecution({
      userId: 9,
      adaptationPlan: [
        item({ id: 'item-1', merchantKey: 'a', confidence: 0.9 }),
        item({ id: 'item-2', merchantKey: 'b', confidence: 0.9 }),
      ],
      applyLoopGateStatus: 'pass',
      adapter,
    });

    expect(result.skippedReasons).toHaveLength(1);
    expect(result.skippedReasons[0]).toContain('No merchant catalog row matched');
  });

  it('annotates events even for skipped items', async () => {
    const annotations: { ids: number[]; outcome: string }[] = [];
    const adapter: ParserApplyLoopAdapter = {
      resolveMerchantForKey: jest.fn().mockResolvedValue(null),
      upsertMerchantAlias: jest.fn(),
      annotateIngestionEvents: jest.fn(async (_userId, ids, annotation) => {
        annotations.push({ ids, outcome: annotation.outcome });
        return ids.length;
      }),
    };

    await applyParserAdaptationPlanExecution({
      userId: 9,
      adaptationPlan: [item({ sampleEventIds: [10, 20] })],
      applyLoopGateStatus: 'pass',
      adapter,
    });

    expect(annotations).toHaveLength(1);
    expect(annotations[0].ids).toEqual([10, 20]);
    expect(annotations[0].outcome).toBe('skipped');
  });

  it('does not increment aliasUpdates when alias already exists', async () => {
    const adapter: ParserApplyLoopAdapter = {
      resolveMerchantForKey: jest.fn().mockResolvedValue({ id: 1, searchAliases: ['Swiggy'] }),
      upsertMerchantAlias: jest.fn().mockResolvedValue(false),
      annotateIngestionEvents: jest.fn(async (_userId, ids) => ids.length),
    };

    const result = await applyParserAdaptationPlanExecution({
      userId: 9,
      adaptationPlan: [item({ patchTemplate: { aliasesToAdd: ['Swiggy'] } })],
      applyLoopGateStatus: 'pass',
      adapter,
    });

    expect(result.applied).toBe(1);
    expect(result.aliasUpdates).toBe(0);
  });
});
