import {
  extractMerchantHintFromSharedText,
  parseMerchantSearchIntent,
  resolvePreferredChannel,
} from '@/ui/components/merchantSearchIntent';

describe('parseMerchantSearchIntent', () => {
  it('extracts merchant + amount + channel from free text', () => {
    const intent = parseMerchantSearchIntent('swiggy ₹1,250 upi');
    expect(intent.merchantQuery).toBe('swiggy');
    expect(intent.amount).toBe(1250);
    expect(intent.channel).toBe('upi');
  });

  it('extracts trailing numeric amount when currency symbol is absent', () => {
    const intent = parseMerchantSearchIntent('amazon 5000 online');
    expect(intent.merchantQuery).toBe('amazon');
    expect(intent.amount).toBe(5000);
    expect(intent.channel).toBe('online');
  });

  it('keeps merchant query when no amount/channel exists', () => {
    const intent = parseMerchantSearchIntent('crossword');
    expect(intent.merchantQuery).toBe('crossword');
    expect(intent.amount).toBeNull();
    expect(intent.channel).toBeNull();
  });

  it('parses shorthand amounts and multi-word channel hints', () => {
    const intent = parseMerchantSearchIntent('instamart 1.5k in app');
    expect(intent.merchantQuery).toBe('instamart');
    expect(intent.amount).toBe(1500);
    expect(intent.channel).toBe('app');
  });

  it('parses lakh shorthand from share-like text', () => {
    const intent = parseMerchantSearchIntent('amazon inr 2L website');
    expect(intent.merchantQuery).toBe('amazon');
    expect(intent.amount).toBe(200000);
    expect(intent.channel).toBe('online');
  });

  it('parses comparator-style amount phrases and trims query scaffolding', () => {
    const intent = parseMerchantSearchIntent('best card for swiggy below 1.2k on app');
    expect(intent.merchantQuery).toBe('swiggy');
    expect(intent.amount).toBe(1200);
    expect(intent.channel).toBe('app');
  });

  it('parses around/website/store hints while keeping merchant token intact', () => {
    const intent = parseMerchantSearchIntent('use card at dmart around ₹850 at store');
    expect(intent.merchantQuery).toBe('dmart');
    expect(intent.amount).toBe(850);
    expect(intent.channel).toBe('offline');
  });
});

describe('resolvePreferredChannel', () => {
  it('maps offline intent to pos when pos is supported', () => {
    const selected = resolvePreferredChannel('offline', ['online', 'pos', 'upi'], 'online');
    expect(selected).toBe('pos');
  });

  it('returns fallback when intent channel is unavailable', () => {
    const selected = resolvePreferredChannel('upi', ['app', 'offline'], 'app');
    expect(selected).toBe('app');
  });
});

describe('extractMerchantHintFromSharedText', () => {
  const merchants = [
    { id: 1, name: 'Amazon India', searchAliases: ['amazon', 'amzn'] },
    { id: 2, name: 'Swiggy', searchAliases: ['swiggy', 'swigy'] },
  ];

  it('extracts best merchant match from long shared text', () => {
    const hint = extractMerchantHintFromSharedText(
      'Your order from Amazon is now on the way. Track in app.',
      merchants
    );
    expect(hint?.merchantId).toBe(1);
    expect(hint?.merchantName).toBe('Amazon India');
  });

  it('returns null when no merchant mention is found', () => {
    const hint = extractMerchantHintFromSharedText('Your OTP is 123456', merchants);
    expect(hint).toBeNull();
  });
});
