import {
  buildNativeSmsEventSourceProvider,
  buildSmsSourceFingerprint,
  dedupeNormalizedSmsEvents,
  getSmsEventSourceRuntimeInfo,
  loadSmsEventsForIngestion,
  normalizeSmsSourceEvent,
  requestSmsEventSourcePermission,
  setSmsEventSourceProvider,
} from '@/remote/connectors/smsEventSource';

describe('smsEventSource', () => {
  afterEach(() => {
    setSmsEventSourceProvider(null);
  });

  it('builds a native bridge provider from array payload', async () => {
    const provider = buildNativeSmsEventSourceProvider({
      async loadRecentEvents() {
        return [{ sender: 'HDFCBK', body: 'INR 500 spent' }];
      },
    });

    expect(provider).not.toBeNull();
    const events = await provider?.loadRecent(42);
    expect(events).toHaveLength(1);
    expect(events?.[0].sender).toBe('HDFCBK');
  });

  it('builds a native bridge provider from object payload.events', async () => {
    const provider = buildNativeSmsEventSourceProvider({
      async getRecentEvents() {
        return { events: [{ sender: 'ICICIB', body: 'INR 999 spent' }] };
      },
    });

    const events = await provider?.loadRecent(42);
    expect(events).toHaveLength(1);
    expect(events?.[0].sender).toBe('ICICIB');
  });

  it('prefers merging captured backlog events with inbox reads when native bridge supports both', async () => {
    const provider = buildNativeSmsEventSourceProvider({
      async consumeCapturedEvents() {
        return { events: [{ id: 'rx_1', sender: 'HDFCBK', body: 'INR 500 spent', receivedAtMs: 2_000 }] };
      },
      async loadRecentEvents() {
        return { events: [{ id: 'inbox_1', sender: 'ICICIB', body: 'INR 999 spent', receivedAtMs: 1_000 }] };
      },
    });

    const events = await provider?.loadRecent(42);
    expect(events).toHaveLength(2);
    expect(events?.map((event) => event.id)).toEqual(['rx_1', 'inbox_1']);
  });

  it('reports custom runtime provider info when override is present', () => {
    setSmsEventSourceProvider({
      async loadRecent() {
        return [];
      },
    });

    const info = getSmsEventSourceRuntimeInfo();
    expect(info.provider).toBe('custom');
    expect(info.available).toBe(true);
  });

  it('reports custom-managed permission flow when custom provider override is present', async () => {
    setSmsEventSourceProvider({
      async loadRecent() {
        return [];
      },
    });

    const result = await requestSmsEventSourcePermission();
    expect(result.provider).toBe('custom');
    expect(result.status).toBe('unavailable');
    expect(result.permissionGranted).toBe(false);
  });

  it('normalizes sms source events with fallback id and timestamp', () => {
    const normalized = normalizeSmsSourceEvent(
      { sender: 'HDFCBK', body: 'INR 500 spent at SWIGGY' },
      1,
      1_700_000_000_000
    );

    expect(normalized).not.toBeNull();
    expect(normalized?.id).toMatch(/^sms_/);
    expect(normalized?.sender).toBe('HDFCBK');
    expect(normalized?.receivedAtMs).toBe(1_700_000_000_000 - 60_000);
  });

  it('drops invalid source events during normalization', () => {
    expect(normalizeSmsSourceEvent({ sender: '', body: 'x' }, 0, Date.now())).toBeNull();
    expect(normalizeSmsSourceEvent({ sender: 'HDFCBK', body: '' }, 0, Date.now())).toBeNull();
  });

  it('dedupes normalized events by id and fingerprint', () => {
    const a = {
      id: '1',
      sender: 'HDFCBK',
      body: 'INR 500 spent',
      receivedAtMs: 1000,
    };
    const b = {
      id: '1',
      sender: 'HDFCBK',
      body: 'INR 500 spent',
      receivedAtMs: 900,
    };
    expect(dedupeNormalizedSmsEvents([a, b])).toHaveLength(1);
  });

  it('loads provider events, normalizes, sorts and dedupes', async () => {
    setSmsEventSourceProvider({
      async loadRecent() {
        return [
          { id: 'b', sender: 'ICICIB', body: 'INR 2000 spent', receivedAtMs: 1000 },
          { id: 'a', sender: 'HDFCBK', body: 'INR 1000 spent', receivedAtMs: 2000 },
          { id: 'b', sender: 'ICICIB', body: 'INR 2000 spent', receivedAtMs: 1000 },
        ];
      },
    });

    const events = await loadSmsEventsForIngestion(42, 5_000);
    expect(events.map((event) => event.id)).toEqual(['a', 'b']);
  });

  it('uses sample fallback when no provider is registered', async () => {
    const events = await loadSmsEventsForIngestion(42, 5_000);
    expect(events.length).toBeGreaterThan(0);
    expect(events[0].sender.length).toBeGreaterThan(0);
  });

  it('returns deterministic permission request result in fallback runtime', async () => {
    setSmsEventSourceProvider(null);
    const result = await requestSmsEventSourcePermission();
    expect(['unavailable', 'granted', 'denied', 'blocked', 'error']).toContain(result.status);
    expect(typeof result.permissionGranted).toBe('boolean');
  });

  it('builds stable fingerprints from sender/body', () => {
    const fp1 = buildSmsSourceFingerprint({ sender: 'hdfcbk', body: 'INR 1000   spent at swiggy' });
    const fp2 = buildSmsSourceFingerprint({ sender: 'HDFCBK', body: 'INR 1000 spent at swiggy' });
    expect(fp1).toBe(fp2);
  });
});
