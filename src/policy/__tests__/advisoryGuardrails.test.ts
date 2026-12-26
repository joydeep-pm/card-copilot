import { assessInboundUrlForAdvisoryMode } from '@/policy/advisoryGuardrails';

describe('assessInboundUrlForAdvisoryMode', () => {
  it('blocks UPI scheme urls', () => {
    const result = assessInboundUrlForAdvisoryMode('upi://pay?pa=test@upi&am=100');
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('transaction_initiation_scheme');
    expect(result.normalizedScheme).toBe('upi');
  });

  it('allows app and web share links', () => {
    expect(assessInboundUrlForAdvisoryMode('cardcopilot://share?q=Swiggy').allowed).toBe(true);
    expect(assessInboundUrlForAdvisoryMode('https://example.com/share?q=Swiggy').allowed).toBe(true);
  });

  it('blocks unsupported custom schemes', () => {
    const result = assessInboundUrlForAdvisoryMode('mybank://open-offer');
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('unsupported_deep_link');
    expect(result.normalizedScheme).toBe('mybank');
  });
});

