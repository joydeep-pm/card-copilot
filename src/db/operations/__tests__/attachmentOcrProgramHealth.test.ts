import { getAttachmentOcrBacklogPlanForUser } from '@/db/operations/attachmentOcrBacklogPlan';
import { getAttachmentOcrProgramHealthForUser } from '@/db/operations/attachmentOcrProgramHealth';

jest.mock('@/db/operations/attachmentOcrBacklogPlan', () => ({
  getAttachmentOcrBacklogPlanForUser: jest.fn(),
}));

const mockedGetAttachmentOcrBacklogPlanForUser =
  getAttachmentOcrBacklogPlanForUser as jest.MockedFunction<
    typeof getAttachmentOcrBacklogPlanForUser
  >;

describe('db/operations/attachmentOcrProgramHealth', () => {
  beforeEach(() => {
    mockedGetAttachmentOcrBacklogPlanForUser.mockReset();
  });

  it('builds program health from backlog wrapper output', async () => {
    mockedGetAttachmentOcrBacklogPlanForUser.mockResolvedValue({
      scannedEvents: 10,
      extractedCandidates: 6,
      plan: {
        generatedAt: Date.parse('2026-02-28T20:00:00.000Z'),
        totals: {
          total: 6,
          queued: 6,
          skipped: 0,
          byDecision: {
            ocr_statement: 6,
            skip_non_statement: 0,
            skip_unsupported: 0,
          },
          byKind: {
            pdf: 5,
            image: 1,
            other: 0,
          },
        },
        queue: [
          {
            id: '1',
            source: 'gmail',
            decision: 'ocr_statement',
            attachmentKind: 'pdf',
            score: 12,
            queuePriority: 'high',
            queueRank: 1,
            ageMinutes: 10,
            reasons: ['pdf_attachment'],
            normalizedFilename: 'statement.pdf',
          },
        ] as any,
        batches: {
          immediate: ['1'],
          next: [],
          backlog: [],
        },
      },
    });

    const report = await getAttachmentOcrProgramHealthForUser(42, {
      now: new Date('2026-02-28T21:00:00.000Z'),
    });

    expect(mockedGetAttachmentOcrBacklogPlanForUser).toHaveBeenCalledWith(42, {
      now: new Date('2026-02-28T21:00:00.000Z'),
      eventLimit: undefined,
      maxImmediate: undefined,
      maxNext: undefined,
    });
    expect(report.scannedEvents).toBe(10);
    expect(report.extractedCandidates).toBe(6);
    expect(report.programHealth.status).toBe('pass');
    expect(report.programHealth.totals.queued).toBe(6);
  });
});
