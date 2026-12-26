import { getAttachmentOcrBacklogPlanForUser } from '@/db/operations/attachmentOcrBacklogPlan';
import { listIngestionEvents } from '@/db/operations/ingestionEvents';

jest.mock('@/db/operations/ingestionEvents', () => ({
  listIngestionEvents: jest.fn(),
}));

const mockedListIngestionEvents = listIngestionEvents as jest.MockedFunction<
  typeof listIngestionEvents
>;
type IngestionRow = Awaited<ReturnType<typeof listIngestionEvents>>[number];

describe('db/operations/attachmentOcrBacklogPlan', () => {
  beforeEach(() => {
    mockedListIngestionEvents.mockReset();
  });

  it('builds OCR backlog plan from metadata attachment candidates', async () => {
    mockedListIngestionEvents.mockResolvedValue([
      {
        id: 1,
        userId: 42,
        source: 'gmail',
        sourceEventId: 'msg-1',
        parseStatus: 'ambiguous',
        merchantKey: null,
        merchantLabel: null,
        channel: 'any',
        amount: null,
        currency: 'INR',
        eventTimestamp: new Date('2026-02-28T11:00:00.000Z'),
        rawPayload: {
          subject: 'Your monthly statement',
          from: 'alerts@example.com',
        },
        parsedPayload: null,
        parseNotes: null,
        parseError: null,
        metadata: {
          attachments: {
            topCandidates: [
              {
                attachmentId: 'a-1',
                filename: 'hdfc_statement_feb.pdf',
                mimeType: 'application/pdf',
                sizeBytes: 120_000,
              },
              {
                attachmentId: 'a-2',
                filename: 'offer.png',
                mimeType: 'image/png',
                sizeBytes: 32_000,
              },
            ],
          },
        },
        createdAt: new Date('2026-02-28T11:00:00.000Z'),
        updatedAt: new Date('2026-02-28T11:00:00.000Z'),
      } as IngestionRow,
    ]);

    const result = await getAttachmentOcrBacklogPlanForUser(42, {
      now: new Date('2026-02-28T12:00:00.000Z'),
    });

    expect(mockedListIngestionEvents).toHaveBeenCalledWith(42, {
      source: 'gmail',
      limit: 250,
    });
    expect(result.scannedEvents).toBe(1);
    expect(result.extractedCandidates).toBe(2);
    expect(result.plan.totals.total).toBe(2);
    expect(result.plan.totals.byDecision.ocr_statement).toBe(1);
    expect(result.plan.queue[0].id).toContain('msg-1');
  });

  it('ignores malformed metadata rows and dedupes duplicate attachment ids', async () => {
    mockedListIngestionEvents.mockResolvedValue([
      {
        id: 2,
        userId: 42,
        source: 'gmail',
        sourceEventId: 'msg-2',
        parseStatus: 'parsed',
        merchantKey: null,
        merchantLabel: null,
        channel: 'any',
        amount: null,
        currency: 'INR',
        eventTimestamp: new Date('2026-02-28T11:10:00.000Z'),
        rawPayload: {},
        parsedPayload: null,
        parseNotes: null,
        parseError: null,
        metadata: { attachments: { topCandidates: [{ attachmentId: 'same', filename: 'statement.pdf', mimeType: 'application/pdf' }] } },
        createdAt: new Date('2026-02-28T11:10:00.000Z'),
        updatedAt: new Date('2026-02-28T11:10:00.000Z'),
      } as IngestionRow,
      {
        id: 3,
        userId: 42,
        source: 'gmail',
        sourceEventId: 'msg-2',
        parseStatus: 'parsed',
        merchantKey: null,
        merchantLabel: null,
        channel: 'any',
        amount: null,
        currency: 'INR',
        eventTimestamp: new Date('2026-02-28T11:20:00.000Z'),
        rawPayload: {},
        parsedPayload: null,
        parseNotes: null,
        parseError: null,
        metadata: { attachments: { topCandidates: [{ attachmentId: 'same', filename: 'statement.pdf', mimeType: 'application/pdf' }] } },
        createdAt: new Date('2026-02-28T11:20:00.000Z'),
        updatedAt: new Date('2026-02-28T11:20:00.000Z'),
      } as IngestionRow,
      {
        id: 4,
        userId: 42,
        source: 'gmail',
        sourceEventId: 'msg-3',
        parseStatus: 'parsed',
        merchantKey: null,
        merchantLabel: null,
        channel: 'any',
        amount: null,
        currency: 'INR',
        eventTimestamp: null,
        rawPayload: {},
        parsedPayload: null,
        parseNotes: null,
        parseError: null,
        metadata: { attachments: { topCandidates: 'invalid' } },
        createdAt: new Date('2026-02-28T11:20:00.000Z'),
        updatedAt: new Date('2026-02-28T11:20:00.000Z'),
      } as IngestionRow,
    ]);

    const result = await getAttachmentOcrBacklogPlanForUser(42, { eventLimit: 20 });

    expect(mockedListIngestionEvents).toHaveBeenCalledWith(42, {
      source: 'gmail',
      limit: 20,
    });
    expect(result.scannedEvents).toBe(3);
    expect(result.extractedCandidates).toBe(1);
    expect(result.plan.totals.total).toBe(1);
  });
});
