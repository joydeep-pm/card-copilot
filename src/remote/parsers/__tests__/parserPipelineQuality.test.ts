import { buildParserPipelineQualityReport } from '@/remote/parsers/parserPipelineQuality';
import type { ParserAdaptationSignalEvent } from '@/remote/parsers/parserAdaptationSignals';

function event(id: number, overrides: Partial<ParserAdaptationSignalEvent> = {}): ParserAdaptationSignalEvent {
  return {
    id,
    source: 'gmail',
    parseStatus: 'parsed',
    merchantLabel: 'Swiggy',
    merchantKey: 'swiggy',
    parsedPayload: { eventKind: 'transaction' },
    metadata: null,
    parseNotes: null,
    ...overrides,
  };
}

describe('remote/parsers/parserPipelineQuality', () => {
  it('builds a healthy report for mostly parsed events', () => {
    const report = buildParserPipelineQualityReport([
      event(1),
      event(2),
      event(3, { source: 'sms', merchantLabel: 'Zepto', merchantKey: 'zepto' }),
      event(4, { parseStatus: 'ambiguous', parseNotes: 'merchant uncertain' }),
    ]);

    expect(report.totalEvents).toBe(4);
    expect(report.metrics.parseSuccessPct).toBe(75);
    expect(report.status).toBe('warn');
    expect(report.issues.map((x) => x.key)).toContain('high_ambiguity_rate');
    expect(report.sources.gmail.total).toBe(3);
    expect(report.sources.sms.total).toBe(1);
  });

  it('flags parser quality issues and surfaces adaptation candidates', () => {
    const noisy: ParserAdaptationSignalEvent[] = [
      event(1, { parseStatus: 'failed', parseError: 'amount_missing', metadata: { reviewLastAction: 'reject' } }),
      event(2, { parseStatus: 'failed', parseError: 'amount_missing', metadata: { reviewLastAction: 'reject' } }),
      event(3, { parseStatus: 'ambiguous', parseNotes: 'merchant alias uncertain', metadata: { reviewLastAction: 'edit' } }),
      event(4, { parseStatus: 'ambiguous', parseNotes: 'merchant alias uncertain', metadata: { reviewLastAction: 'edit' } }),
      event(5, { parseStatus: 'parsed', metadata: { reviewLastAction: 'accept' } }),
      event(6, { parseStatus: 'parsed' }),
      event(7, { parseStatus: 'parsed' }),
      event(8, { parseStatus: 'parsed' }),
      event(9, { parseStatus: 'parsed' }),
      event(10, { parseStatus: 'parsed' }),
    ];

    const report = buildParserPipelineQualityReport(noisy);
    expect(report.status).toBe('fail');
    expect(report.issues.map((x) => x.key)).toEqual(
      expect.arrayContaining(['high_failure_rate', 'high_ambiguity_rate'])
    );
    expect(report.errorFingerprints[0]).toEqual({ fingerprint: 'amount_missing', count: 2 });
    expect(report.topAdaptationCandidates.length).toBeGreaterThan(0);
  });
});
