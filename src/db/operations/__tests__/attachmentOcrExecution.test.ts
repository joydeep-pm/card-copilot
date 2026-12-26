import { executeAttachmentOcrPipelineForUser } from '@/db/operations/attachmentOcrExecution';
import { getAttachmentOcrBacklogPlanForUser } from '@/db/operations/attachmentOcrBacklogPlan';
import { getGmailAccessToken } from '@/auth/google';
import { downloadGmailAttachment } from '@/remote/connectors/gmailAttachmentDownload';

jest.mock('@/db/operations/attachmentOcrBacklogPlan', () => ({
  getAttachmentOcrBacklogPlanForUser: jest.fn(),
}));

jest.mock('@/auth/google', () => ({
  getGmailAccessToken: jest.fn(),
}));

jest.mock('@/remote/connectors/gmailAttachmentDownload', () => ({
  downloadGmailAttachment: jest.fn(),
}));

const mockedBacklog = getAttachmentOcrBacklogPlanForUser as jest.MockedFunction<typeof getAttachmentOcrBacklogPlanForUser>;
const mockedToken = getGmailAccessToken as jest.MockedFunction<typeof getGmailAccessToken>;
const mockedDownload = downloadGmailAttachment as jest.MockedFunction<typeof downloadGmailAttachment>;

function seedBacklog() {
  mockedBacklog.mockResolvedValue({
    scannedEvents: 10,
    extractedCandidates: 2,
    plan: {
      generatedAt: Date.parse('2026-02-28T10:00:00.000Z'),
      totals: {
        total: 2,
        queued: 2,
        skipped: 0,
        byDecision: { ocr_statement: 2, skip_non_statement: 0, skip_unsupported: 0 },
        byKind: { pdf: 2, image: 0, other: 0 },
      },
      queue: [
        {
          id: 'msg-1:att-1',
          source: 'gmail',
          decision: 'ocr_statement',
          attachmentKind: 'pdf',
          score: 11,
          queuePriority: 'high',
          queueRank: 1,
          ageMinutes: 3,
          reasons: ['statement_keyword'],
          normalizedFilename: 'statement-1.pdf',
        },
        {
          id: 'msg-2:att-2',
          source: 'gmail',
          decision: 'ocr_statement',
          attachmentKind: 'pdf',
          score: 9,
          queuePriority: 'medium',
          queueRank: 2,
          ageMinutes: 10,
          reasons: ['statement_keyword'],
          normalizedFilename: 'statement-2.pdf',
        },
      ],
      batches: {
        immediate: ['msg-1:att-1'],
        next: ['msg-2:att-2'],
        backlog: [],
      },
    },
  } as any);
}

describe('db/operations/attachmentOcrExecution', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    seedBacklog();
  });

  it('returns unconfigured-worker report when worker adapter is missing', async () => {
    const result = await executeAttachmentOcrPipelineForUser(42, { batch: 'immediate' });

    expect(result.scannedEvents).toBe(10);
    expect(result.extractedCandidates).toBe(2);
    expect(result.execution.status).toBe('warn');
    expect(result.execution.issues[0]).toContain('not configured');
  });

  it('executes immediate OCR batch with default Gmail downloader + worker adapter', async () => {
    mockedToken.mockResolvedValue('token-xyz');
    mockedDownload.mockResolvedValue({
      messageId: 'msg-1',
      attachmentId: 'att-1',
      encoding: 'base64url',
      data: 'YWJjMTIz',
      sizeBytes: 512,
    });

    const result = await executeAttachmentOcrPipelineForUser(42, {
      batch: 'immediate',
      runOcrWorker: async ({ target }) => ({
        status: 'processed',
        extractedTextPreview: `parsed:${target.normalizedFilename}`,
        confidence: 0.91,
      }),
    });

    expect(mockedToken).toHaveBeenCalledTimes(1);
    expect(mockedDownload).toHaveBeenCalledWith('token-xyz', 'msg-1', 'att-1');
    expect(result.execution.status).toBe('pass');
    expect(result.execution.totals.processed).toBe(1);
    expect(result.execution.records[0].extractedTextPreview).toContain('parsed:statement-1.pdf');
  });

  it('caches Gmail token across multiple downloads in batch', async () => {
    const backlogWithTwo = {
      scannedEvents: 10,
      extractedCandidates: 2,
      plan: {
        generatedAt: Date.parse('2026-02-28T10:00:00.000Z'),
        totals: {
          total: 2,
          queued: 2,
          skipped: 0,
          byDecision: { ocr_statement: 2, skip_non_statement: 0, skip_unsupported: 0 },
          byKind: { pdf: 2, image: 0, other: 0 },
        },
        queue: [
          {
            id: 'msg-1:att-1',
            source: 'gmail',
            decision: 'ocr_statement',
            attachmentKind: 'pdf',
            score: 11,
            queuePriority: 'high',
            queueRank: 1,
            ageMinutes: 3,
            reasons: ['statement_keyword'],
            normalizedFilename: 'statement-1.pdf',
          },
          {
            id: 'msg-2:att-2',
            source: 'gmail',
            decision: 'ocr_statement',
            attachmentKind: 'pdf',
            score: 9,
            queuePriority: 'medium',
            queueRank: 2,
            ageMinutes: 10,
            reasons: ['statement_keyword'],
            normalizedFilename: 'statement-2.pdf',
          },
        ],
        batches: {
          immediate: ['msg-1:att-1', 'msg-2:att-2'],
          next: [],
          backlog: [],
        },
      },
    } as any;

    mockedBacklog.mockResolvedValue(backlogWithTwo);
    mockedToken.mockResolvedValue('token-cached');
    mockedDownload.mockResolvedValue({
      messageId: 'msg',
      attachmentId: 'att',
      encoding: 'base64url',
      data: 'data',
      sizeBytes: 10,
    });

    await executeAttachmentOcrPipelineForUser(42, {
      batch: 'immediate',
      runOcrWorker: async () => ({ status: 'processed' }),
    });

    expect(mockedToken).toHaveBeenCalledTimes(1);
    expect(mockedDownload).toHaveBeenCalledTimes(2);
  });

  it('propagates download errors as failed records', async () => {
    mockedToken.mockResolvedValue('token-xyz');
    mockedDownload.mockRejectedValue(new Error('attachment_not_found'));

    const result = await executeAttachmentOcrPipelineForUser(42, {
      batch: 'immediate',
      runOcrWorker: async () => ({ status: 'processed' }),
    });

    expect(result.execution.totals.failed).toBe(1);
    expect(result.execution.records[0].status).toBe('failed');
    expect(result.execution.records[0].reason).toContain('attachment_not_found');
  });

  it('propagates missing token as failed records', async () => {
    mockedToken.mockResolvedValue(null);

    const result = await executeAttachmentOcrPipelineForUser(42, {
      batch: 'immediate',
      runOcrWorker: async () => ({ status: 'processed' }),
    });

    expect(result.execution.totals.failed).toBe(1);
    expect(result.execution.records[0].reason).toContain('gmail_token_unavailable');
  });

  it('allows custom download adapter override', async () => {
    const customDownload = jest.fn().mockResolvedValue({
      encoding: 'base64url',
      data: 'custom',
      sizeBytes: 10,
    });

    await executeAttachmentOcrPipelineForUser(42, {
      batch: 'immediate',
      downloadAttachment: customDownload,
      runOcrWorker: async () => ({ status: 'processed' }),
    });

    expect(customDownload).toHaveBeenCalled();
    expect(mockedToken).not.toHaveBeenCalled();
    expect(mockedDownload).not.toHaveBeenCalled();
  });

  it('respects batch and limit parameters', async () => {
    const backlogWithNext = {
      scannedEvents: 10,
      extractedCandidates: 1,
      plan: {
        generatedAt: Date.parse('2026-02-28T10:00:00.000Z'),
        totals: {
          total: 1,
          queued: 1,
          skipped: 0,
          byDecision: { ocr_statement: 1, skip_non_statement: 0, skip_unsupported: 0 },
          byKind: { pdf: 1, image: 0, other: 0 },
        },
        queue: [
          {
            id: 'msg-2:att-2',
            source: 'gmail',
            decision: 'ocr_statement',
            attachmentKind: 'pdf',
            score: 9,
            queuePriority: 'medium',
            queueRank: 1,
            ageMinutes: 10,
            reasons: ['statement_keyword'],
            normalizedFilename: 'statement-2.pdf',
          },
        ],
        batches: {
          immediate: [],
          next: ['msg-2:att-2'],
          backlog: [],
        },
      },
    } as any;

    mockedBacklog.mockResolvedValue(backlogWithNext);
    mockedToken.mockResolvedValue('token');
    mockedDownload.mockResolvedValue({
      messageId: 'msg-2',
      attachmentId: 'att-2',
      encoding: 'base64url',
      data: 'data',
      sizeBytes: 10,
    });

    const result = await executeAttachmentOcrPipelineForUser(42, {
      batch: 'next',
      limit: 1,
      runOcrWorker: async () => ({ status: 'processed' }),
    });

    expect(result.execution.batch).toBe('next');
    expect(result.execution.totals.targets).toBe(1);
  });
});
