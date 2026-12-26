import {
  buildNativeShareIntentRuntimeBridge,
  extractShareIntentTextFromPayload,
} from '@/ui/components/shareIntentRuntimeBridge';

describe('shareIntentRuntimeBridge', () => {
  it('extracts shared text from supported payload shapes', () => {
    expect(extractShareIntentTextFromPayload(' swiggy 1000 upi ')).toBe('swiggy 1000 upi');
    expect(extractShareIntentTextFromPayload({ sharedText: ' zepto 500 ' })).toBe('zepto 500');
    expect(extractShareIntentTextFromPayload({ text: 'amazon pay' })).toBe('amazon pay');
    expect(extractShareIntentTextFromPayload({ value: 'instamart' })).toBe('instamart');
    expect(extractShareIntentTextFromPayload({})).toBeNull();
  });

  it('builds a native bridge wrapper and consumes pending text', async () => {
    const bridge = buildNativeShareIntentRuntimeBridge({
      async consumePendingSharedText() {
        return { sharedText: 'swiggy 1200 online' };
      },
    });

    expect(bridge).not.toBeNull();
    await expect(bridge?.consumePendingText()).resolves.toBe('swiggy 1200 online');
  });

  it('returns null for invalid native bridge shape', () => {
    expect(buildNativeShareIntentRuntimeBridge({})).toBeNull();
    expect(buildNativeShareIntentRuntimeBridge(null)).toBeNull();
  });
});

