import { downloadGmailAttachment } from '@/remote/connectors/gmailAttachmentDownload';

describe('remote/connectors/gmailAttachmentDownload', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('downloads attachment payload from Gmail attachment API', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ data: 'YWJjMTIz', size: 1234 }),
    } as any);

    const result = await downloadGmailAttachment('token-1', 'msg-123', 'att-456');

    expect(result).toEqual({
      messageId: 'msg-123',
      attachmentId: 'att-456',
      encoding: 'base64url',
      data: 'YWJjMTIz',
      sizeBytes: 1234,
    });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('throws a typed error for non-2xx responses', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 403,
      text: async () => 'insufficient permissions',
    } as any);

    await expect(downloadGmailAttachment('token-1', 'msg-123', 'att-456')).rejects.toThrow(
      'gmail_attachment_download_403'
    );
  });

  it('maps request aborts to gmail_attachment_download_timeout', async () => {
    const abortError = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
    global.fetch = jest.fn().mockRejectedValue(abortError);

    await expect(downloadGmailAttachment('token-1', 'msg-123', 'att-456')).rejects.toThrow(
      'gmail_attachment_download_timeout'
    );
  });
});
