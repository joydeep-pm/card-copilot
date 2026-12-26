import {
  getConfiguredGmailWatchTopic,
  normalizeGmailWatchResponse,
  registerGmailPushWatch,
  shouldRefreshGmailWatch,
} from '@/remote/connectors/gmailWatch';

describe('gmailWatch', () => {
  const originalFetch = global.fetch;
  const originalTopic = process.env.EXPO_PUBLIC_GMAIL_PUBSUB_TOPIC;

  afterEach(() => {
    global.fetch = originalFetch;
    if (typeof originalTopic === 'string') {
      process.env.EXPO_PUBLIC_GMAIL_PUBSUB_TOPIC = originalTopic;
    } else {
      delete process.env.EXPO_PUBLIC_GMAIL_PUBSUB_TOPIC;
    }
    jest.restoreAllMocks();
  });

  it('reads configured Pub/Sub topic from env', () => {
    process.env.EXPO_PUBLIC_GMAIL_PUBSUB_TOPIC = 'projects/test/topics/gmail-sync';
    expect(getConfiguredGmailWatchTopic()).toBe('projects/test/topics/gmail-sync');
  });

  it('returns null for missing or blank topic config', () => {
    delete process.env.EXPO_PUBLIC_GMAIL_PUBSUB_TOPIC;
    expect(getConfiguredGmailWatchTopic()).toBeNull();
    process.env.EXPO_PUBLIC_GMAIL_PUBSUB_TOPIC = '   ';
    expect(getConfiguredGmailWatchTopic()).toBeNull();
  });

  it('refreshes watch when expiration is missing or near expiry', () => {
    expect(shouldRefreshGmailWatch(null, { nowMs: 1000 })).toBe(true);
    expect(shouldRefreshGmailWatch(1500, { nowMs: 1000, refreshBufferMs: 600 })).toBe(true);
    expect(shouldRefreshGmailWatch(5000, { nowMs: 1000, refreshBufferMs: 600 })).toBe(false);
  });

  it('normalizes watch API response payload', () => {
    const normalized = normalizeGmailWatchResponse(
      {
        historyId: '123456',
        expiration: '1730000000000',
      },
      'projects/test/topics/gmail-sync'
    );
    expect(normalized.historyId).toBe('123456');
    expect(normalized.expirationMs).toBe(1730000000000);
    expect(normalized.topicName).toBe('projects/test/topics/gmail-sync');
  });

  it('registers Gmail watch via watch API and returns normalized response', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ historyId: '9001', expiration: '1730000000000' }),
    } as Response);

    const result = await registerGmailPushWatch('token123', 'projects/test/topics/gmail-sync');
    expect(result.historyId).toBe('9001');
    expect(result.expirationMs).toBe(1730000000000);

    expect(global.fetch).toHaveBeenCalledWith(
      'https://gmail.googleapis.com/gmail/v1/users/me/watch',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer token123',
        }),
      })
    );
  });

  it('throws a structured error when watch API call fails', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 403,
      text: async () => 'forbidden',
    } as Response);

    await expect(
      registerGmailPushWatch('token123', 'projects/test/topics/gmail-sync')
    ).rejects.toThrow('gmail_watch_error_403');
  });

  // Delivery-path validation: fallback behavior

  it('throws gmail_watch_topic_missing when topic name is empty', async () => {
    global.fetch = jest.fn();

    await expect(
      registerGmailPushWatch('token123', '')
    ).rejects.toThrow('gmail_watch_topic_missing');

    await expect(
      registerGmailPushWatch('token123', '   ')
    ).rejects.toThrow('gmail_watch_topic_missing');

    // fetch should not be called if topic validation fails early
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('handles 404 watch registration error (invalid/missing PubSub topic)', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      text: async () => JSON.stringify({ error: { message: 'Topic not found' } }),
    } as Response);

    await expect(
      registerGmailPushWatch('token123', 'projects/test/topics/nonexistent')
    ).rejects.toThrow('gmail_watch_error_404');
  });

  it('handles 400 watch registration error (malformed topic name)', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      text: async () => JSON.stringify({ error: { message: 'Invalid topic name format' } }),
    } as Response);

    await expect(
      registerGmailPushWatch('token123', 'invalid-topic-format')
    ).rejects.toThrow('gmail_watch_error_400');
  });

  it('handles network errors during watch registration', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('Network request failed'));

    await expect(
      registerGmailPushWatch('token123', 'projects/test/topics/gmail-sync')
    ).rejects.toThrow('Network request failed');
  });

  it('maps request aborts to gmail_watch_timeout', async () => {
    const abortError = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
    global.fetch = jest.fn().mockRejectedValue(abortError);

    await expect(
      registerGmailPushWatch('token123', 'projects/test/topics/gmail-sync')
    ).rejects.toThrow('gmail_watch_timeout');
  });

  it('normalizes watch response with missing optional fields', () => {
    const minimal = normalizeGmailWatchResponse(
      {},
      'projects/test/topics/gmail-sync'
    );
    expect(minimal.historyId).toBeNull();
    expect(minimal.expirationMs).toBeNull();
    expect(minimal.topicName).toBe('projects/test/topics/gmail-sync');
  });

  it('normalizes watch response with invalid expiration types', () => {
    const result = normalizeGmailWatchResponse(
      {
        historyId: '123',
        expiration: 'invalid',
      },
      'projects/test/topics/gmail-sync'
    );
    expect(result.expirationMs).toBeNull();
  });

  it('handles non-JSON response from watch API gracefully', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => 'not-json',
    } as Response);

    const result = await registerGmailPushWatch('token123', 'projects/test/topics/gmail-sync');
    expect(result.topicName).toBe('projects/test/topics/gmail-sync');
    expect(result.historyId).toBeNull();
    expect(result.expirationMs).toBeNull();
  });
});
