import { buildAttachmentOcrBacklogPlan } from '@/remote/parsers/attachmentOcrBacklog';

describe('remote/parsers/attachmentOcrBacklog', () => {
  it('queues likely statements and batches them by priority', () => {
    const now = new Date('2026-02-24T20:00:00.000Z');
    const plan = buildAttachmentOcrBacklogPlan(
      [
        {
          id: 'a1',
          source: 'gmail',
          filename: 'statement_feb.pdf',
          mimeType: 'application/pdf',
          subject: 'Your monthly statement',
          from: 'cards@bank.com',
          sizeBytes: 300_000,
          receivedAt: '2026-02-24T19:30:00.000Z',
        },
        {
          id: 'a2',
          source: 'gmail',
          filename: 'promo-banner.png',
          mimeType: 'image/png',
          subject: 'Offer inside',
          from: 'offers@shop.com',
          sizeBytes: 40_000,
          receivedAt: '2026-02-24T18:00:00.000Z',
        },
        {
          id: 'a3',
          source: 'gmail',
          filename: 'card_statement_jan.pdf',
          mimeType: 'application/pdf',
          subject: 'Outstanding & statement',
          from: 'creditcard@bank.com',
          sizeBytes: 500_000,
          receivedAt: '2026-02-23T10:00:00.000Z',
        },
      ],
      { now, maxImmediate: 1, maxNext: 1 }
    );

    expect(plan.totals.total).toBe(3);
    expect(plan.totals.byDecision.ocr_statement).toBe(2);
    expect(plan.queue.map((x) => x.id)).toEqual(['a1', 'a3']);
    expect(plan.batches.immediate).toEqual(['a1']);
    expect(plan.batches.next).toEqual(['a3']);
    expect(plan.batches.backlog).toEqual([]);
  });
});

