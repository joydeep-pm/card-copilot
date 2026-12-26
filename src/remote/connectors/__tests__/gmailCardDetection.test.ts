import {
  detectCardCandidatesFromGmailMessage,
  normalizeIssuerHint,
  resolveConfidenceBand,
} from '@/remote/connectors/gmailCardDetection';

describe('remote/connectors/gmailCardDetection', () => {
  it('extracts issuer + last4 for statement-like emails', () => {
    const result = detectCardCandidatesFromGmailMessage({
      sourceEventId: 'msg-1',
      subject: 'Your HDFC Bank - Tata Neu Infinity HDFC Bank Credit Card Statement - March-2026',
      snippet: 'Card XX4444 payment due date is 12 Mar.',
      from: 'alerts@hdfcbank.net',
    });

    expect(result.invalidCandidates).toHaveLength(0);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      sourceEventId: 'msg-1',
      issuerHint: 'HDFC',
      last4Digits: '4444',
      productHint: 'Tata Neu Infinity',
    });
    expect(result.candidates[0].confidence).toBeGreaterThan(0.5);
  });

  it('creates variant-only candidate when product hint exists but last4 is unavailable', () => {
    const result = detectCardCandidatesFromGmailMessage({
      sourceEventId: 'msg-product-only',
      subject: 'Your Axis Bank Atlas Credit Card ending XX11 - January 2026',
      snippet: 'Please find enclosed your credit card statement',
      from: 'alerts@axisbank.com',
    });

    expect(result.invalidCandidates).toHaveLength(0);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      issuerHint: 'Axis',
      productHint: 'Atlas',
      last4Digits: null,
    });
    expect(result.candidates[0].reasonCodes).toContain('variant_hint_without_last4');
  });

  it('marks issuer-only detections as invalid', () => {
    const result = detectCardCandidatesFromGmailMessage({
      sourceEventId: 'msg-2',
      subject: 'ICICI credit card statement available',
      snippet: 'View your bill now',
      from: 'statements@icicibank.com',
    });

    expect(result.candidates).toHaveLength(0);
    expect(result.invalidCandidates).toHaveLength(1);
    expect(result.invalidCandidates[0].issuerHint).toBe('ICICI');
    expect(result.invalidCandidates[0].reasonCodes).toContain('last4_missing');
  });

  it('skips candidates when conflicting issuer hints are present', () => {
    const result = detectCardCandidatesFromGmailMessage({
      sourceEventId: 'msg-3',
      subject: 'HDFC and Axis card transaction alert',
      snippet: 'Card XX8877 has been used',
      from: 'alerts@bankmail.com',
    });

    expect(result.candidates).toHaveLength(0);
    expect(result.invalidCandidates).toHaveLength(1);
    expect(result.invalidCandidates[0].reasonCodes).toContain('conflicting_issuer_hints');
  });

  it('supports multiple card candidates from one message when issuer is single', () => {
    const result = detectCardCandidatesFromGmailMessage({
      sourceEventId: 'msg-4',
      subject: 'SBI card statement',
      snippet: 'Cards XX1234 and ending 9988 are due this week',
      from: 'alerts@sbicard.com',
    });

    expect(result.invalidCandidates).toHaveLength(0);
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates.map((candidate) => candidate.last4Digits)).toEqual(['1234', '9988']);
  });

  it('treats non-card text as parse miss even with numeric patterns', () => {
    const result = detectCardCandidatesFromGmailMessage({
      sourceEventId: 'msg-5',
      subject: 'Federal bank account alert',
      snippet: 'Your account ending 1122 got salary credit',
      from: 'alerts@federalbank.co.in',
    });

    expect(result.candidates).toHaveLength(0);
    expect(result.invalidCandidates).toHaveLength(1);
    expect(result.invalidCandidates[0].reasonCodes).toContain('card_context_missing');
  });

  it('normalizes issuer hints and confidence bands', () => {
    expect(normalizeIssuerHint('HDFC Bank')).toBe('hdfcbank');
    expect(resolveConfidenceBand(0.9)).toBe('high');
    expect(resolveConfidenceBand(0.65)).toBe('medium');
    expect(resolveConfidenceBand(0.2)).toBe('low');
  });
});
