import {
  matchesRulePackPatterns,
  resolveSmsParserRulePack,
} from '@/remote/parsers/smsParserRuleRegistry';

describe('smsParserRuleRegistry', () => {
  it('resolves telecom sender pack for Airtel/Jio style senders', () => {
    expect(resolveSmsParserRulePack('AK-AIRINF')?.id).toBe('telecom_india');
    expect(resolveSmsParserRulePack('JD-620016-P')?.id).toBe('telecom_india');
  });

  it('resolves bank shortcode sender pack', () => {
    expect(resolveSmsParserRulePack('JM-HSBCIN-S')?.id).toBe('hsbc_india');
    expect(resolveSmsParserRulePack('AD-HDFCBK-S')?.id).toBe('hdfc_india');
  });

  it('resolves high-volume India bank sender packs', () => {
    expect(resolveSmsParserRulePack('AX-SBIINB-S')?.id).toBe('sbi_india');
    expect(resolveSmsParserRulePack('AD-ICICIT-S')?.id).toBe('icici_india');
    expect(resolveSmsParserRulePack('VM-AXISBK-S')?.id).toBe('axis_india');
  });

  it('returns null for unknown sender formats', () => {
    expect(resolveSmsParserRulePack('RANDOM-SENDER')).toBeNull();
  });

  it('matches promotional patterns for telecom nudges', () => {
    const pack = resolveSmsParserRulePack('AK-AIRINF');
    expect(pack).not.toBeNull();
    expect(
      matchesRulePackPatterns(
        "CONGRATULATIONS! You've unlocked flat Rs. 50 cashback on your airtel UPI transactions.",
        pack?.promoPatterns
      )
    ).toBe(true);
  });
});
