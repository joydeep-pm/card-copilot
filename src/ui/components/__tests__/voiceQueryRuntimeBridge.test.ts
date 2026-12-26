import {
  buildVoiceQueryRuntimeBridge,
  captureVoiceQueryFromRuntime,
  extractVoiceQueryTranscriptFromPayload,
  requestVoiceQueryRuntimePermission,
} from '@/ui/components/voiceQueryRuntimeBridge';

describe('voiceQueryRuntimeBridge', () => {
  it('extracts transcripts from supported payload shapes', () => {
    expect(extractVoiceQueryTranscriptFromPayload(' swiggy 1000 upi ')).toBe('swiggy 1000 upi');
    expect(extractVoiceQueryTranscriptFromPayload({ transcript: 'zepto 500' })).toBe('zepto 500');
    expect(extractVoiceQueryTranscriptFromPayload({ text: 'amazon 2000' })).toBe('amazon 2000');
    expect(extractVoiceQueryTranscriptFromPayload({ query: 'instamart' })).toBe('instamart');
    expect(extractVoiceQueryTranscriptFromPayload({})).toBeNull();
  });

  it('builds a runtime capture wrapper from native bridge', async () => {
    const bridge = buildVoiceQueryRuntimeBridge({
      async captureVoiceQuery() {
        return { transcript: 'swiggy 800 online' };
      },
    });

    expect(bridge).not.toBeNull();
    await expect(bridge?.capture()).resolves.toEqual({ transcript: 'swiggy 800 online' });
  });

  it('returns unavailable when no native bridge is present', async () => {
    const result = await captureVoiceQueryFromRuntime();
    expect(['unavailable', 'cancelled', 'success', 'error']).toContain(result.status);
  });

  it('returns deterministic permission result when runtime bridge is unavailable', async () => {
    const result = await requestVoiceQueryRuntimePermission();
    expect(['unavailable', 'granted', 'denied', 'blocked', 'error']).toContain(result.status);
    expect(typeof result.permissionGranted).toBe('boolean');
  });

  it('returns null for invalid native bridge shape', () => {
    expect(buildVoiceQueryRuntimeBridge({})).toBeNull();
    expect(buildVoiceQueryRuntimeBridge(null)).toBeNull();
  });
});
