import { assessShareIntentText } from '@/ui/components/shareIntentPolicy';

const merchants = [
  { id: 1, name: 'Amazon India', searchAliases: ['amazon', 'amzn'] },
  { id: 2, name: 'Swiggy', searchAliases: ['swiggy', 'swigy'] },
  { id: 3, name: 'Instamart', searchAliases: ['instamart', 'insta mart'] },
];

describe('shareIntentPolicy', () => {
  it('returns high quality when a merchant alias match is found in shared text', () => {
    const result = assessShareIntentText('Your order from Amazon is now on the way. Track in app.', merchants);
    expect(result.quality).toBe('high');
    expect(result.merchantHint?.merchantId).toBe(1);
    expect(result.prefillQuery).toBe('Amazon India');
    expect(result.reasonCodes).toContain('merchant_alias_match');
  });

  it('returns medium quality when parser extracts merchant without alias hit', () => {
    const result = assessShareIntentText('pay zepto 1200 upi', merchants);
    expect(result.quality).toBe('medium');
    expect(result.prefillQuery).toBe('pay zepto');
    expect(result.reasonCodes).toContain('merchant_query_parsed');
    expect(result.reasonCodes).toContain('has_amount');
    expect(result.reasonCodes).toContain('has_channel');
  });

  it('rejects otp-like text with no merchant signal', () => {
    const result = assessShareIntentText('Your OTP is 314159. Do not share this code.', merchants);
    expect(result.quality).toBe('reject');
    expect(result.reasonCodes).toContain('otp_like_noise');
  });
});

