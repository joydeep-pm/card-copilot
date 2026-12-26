import type { IngestionEvent } from '@/db/schema';
import type { ParserAdaptationPlanItem } from '@/remote/parsers/parserAdaptationWorkflow';
import {
  buildParserReviewDiagnosticsSnapshot,
  formatParserDiagnosticsExportText,
} from '@/analytics/parserReviewDiagnostics';

function makeEvent(
  id: number,
  patch: Partial<IngestionEvent> = {}
): IngestionEvent {
  const now = new Date('2026-02-27T10:00:00.000Z');
  return {
    id,
    userId: 101,
    source: 'gmail',
    sourceEventId: `evt-${id}`,
    parseStatus: 'ambiguous',
    merchantKey: 'swiggy',
    merchantLabel: 'Swiggy',
    channel: 'online',
    amount: 1000,
    currency: 'INR',
    eventTimestamp: now,
    rawPayload: {},
    parsedPayload: { eventKind: 'transaction', confidence: 0.44, reasons: ['merchant_alias_gap'] },
    parseNotes: 'merchant alias uncertain',
    parseError: null,
    metadata: {
      reviewHistory: [
        {
          at: now.toISOString(),
          action: 'edit',
          merchantLabel: 'Swiggy',
          merchantKey: 'swiggy',
          channel: 'online',
          notes: 'alias mismatch',
        },
      ],
    },
    createdAt: now,
    updatedAt: now,
    ...patch,
  };
}

function makePlanItem(id: string, patch: Partial<ParserAdaptationPlanItem> = {}): ParserAdaptationPlanItem {
  return {
    id,
    candidateKey: 'gmail|swiggy|transaction',
    merchantKey: 'swiggy',
    merchantLabel: 'Swiggy',
    source: 'gmail',
    eventKind: 'transaction',
    action: 'merchant_alias_expansion',
    priority: 'high',
    score: 8,
    confidence: 0.76,
    rationale: 'Repeated alias edits suggest alias expansion',
    sampleEventIds: [1, 2],
    patchTemplate: { type: 'merchant_alias_expansion' },
    ...patch,
  };
}

describe('buildParserReviewDiagnosticsSnapshot', () => {
  it('builds diagnostics packet and export payload from parser-review inputs', () => {
    const snapshot = buildParserReviewDiagnosticsSnapshot({
      userId: 101,
      events: [
        makeEvent(1, { parseStatus: 'ambiguous' }),
        makeEvent(2, { parseStatus: 'failed', parseError: 'ocr failed' }),
        makeEvent(3, { parseStatus: 'parsed', amount: 1200 }),
      ],
      adaptationPlan: [makePlanItem('gmail|swiggy|transaction|merchant_alias_expansion')],
      now: new Date('2026-02-27T10:00:00.000Z'),
    });

    expect(snapshot.packet.summary.totalEvents).toBe(3);
    expect(snapshot.packet.checks.quality).not.toBe('missing');
    expect(snapshot.packet.checks.replayPlan).not.toBe('missing');
    expect(snapshot.packet.checks.applyLoopGate).not.toBe('missing');
    expect(snapshot.exportPayload.userId).toBe(101);
    expect(Array.isArray(snapshot.exportPayload.topIssues)).toBe(true);
    expect(snapshot.exportPayload.activationExecutionAudit?.runs).toBe(1);
    expect(snapshot.exportPayload.activationExecutionAudit?.totalAttempted).toBeGreaterThanOrEqual(1);
  });
});

describe('formatParserDiagnosticsExportText', () => {
  it('renders deterministic export text with status/checks/issues', () => {
    const text = formatParserDiagnosticsExportText({
      generatedAt: '2026-02-27T10:00:00.000Z',
      userId: 101,
      status: 'warn',
      decision: 'review_first',
      checks: {
        quality: 'warn',
        replayPlan: 'warn',
        applyLoopGate: 'pass',
        adaptationTrend: 'pass',
        activationExecutionAudit: 'warn',
      },
      summary: {
        totalEvents: 12,
        reviewCoveragePct: 44.2,
        pendingReplayBatches: 2,
        topErrorFingerprint: 'ocr fail',
        latestHighPriorityAdaptations: 1,
      },
      activationExecutionAudit: {
        runs: 2,
        totalAttempted: 6,
        totalApplied: 3,
        totalDeferred: 2,
        totalRejected: 1,
        rejectionReasons: { hold: 1 },
        applicationRatePct: 50,
        issues: ['Activation application rate is low (50%).'],
        status: 'warn',
      },
      topIssues: ['[WARNING][quality] Parser ambiguity rate is elevated (25%).'],
      recommendedActions: ['Execute parser replay batches before promoting parser rules.'],
    });

    expect(text).toContain('Card Co-Pilot Parser Diagnostics');
    expect(text).toContain('Status: warn');
    expect(text).toContain('Decision: review_first');
    expect(text).toContain('Review coverage: 44.2%');
    expect(text).toContain('Activation execution audit: warn');
    expect(text).toContain('Activation execution audit:');
    expect(text).toContain('Application rate: 50%');
    expect(text).toContain('[WARNING][quality]');
    expect(text).toContain('Execute parser replay batches');
  });
});
