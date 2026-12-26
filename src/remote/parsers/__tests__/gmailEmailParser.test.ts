import { parseGmailEmail } from '@/remote/parsers/gmailEmailParser';

describe('gmailEmailParser', () => {
  it('parses high-confidence transaction emails', () => {
    const result = parseGmailEmail({
      subject: 'INR 1,299 spent on Swiggy using your credit card',
      snippet: 'Your card has been debited at Swiggy for Rs 1,299 on 21 Feb.',
      from: 'alerts@hdfcbank.com',
    });

    expect(result.parseStatus).toBe('parsed');
    expect(result.eventKind).toBe('transaction');
    expect(result.amount).toBe(1299);
    expect(result.merchantKey).toBe('swiggy');
    expect(result.channel).toBe('any');
    expect(result.confidence).toBeGreaterThanOrEqual(0.65);
  });

  it('marks statement mails as ambiguous for manual review', () => {
    const result = parseGmailEmail({
      subject: 'Your monthly statement is ready',
      snippet: 'Total due INR 12,480. Minimum due INR 620. Pay before due date.',
      from: 'statement@bank.example',
    });

    expect(result.parseStatus).toBe('ambiguous');
    expect(result.eventKind).toBe('statement');
    expect(result.amount).toBe(12480);
  });

  it('marks promo mails as ambiguous and excludes from scoring by default', () => {
    const result = parseGmailEmail({
      subject: 'Limited period cashback offer',
      snippet: 'Get up to 15% cashback this weekend on partner merchants.',
      from: 'offers@issuer.example',
    });

    expect(result.parseStatus).toBe('ambiguous');
    expect(result.eventKind).toBe('promo');
    expect(result.amount).toBeNull();
  });

  it('returns failed when insufficient signals are present', () => {
    const result = parseGmailEmail({
      subject: 'Welcome to our newsletter',
      snippet: 'Thanks for subscribing to updates and news.',
      from: 'news@example.com',
    });

    expect(result.parseStatus).toBe('failed');
    expect(result.eventKind).toBe('unknown');
    expect(result.parseError).toBe('insufficient_transaction_signals');
  });

  it('infers merchant from from-header local part and upi channel', () => {
    const result = parseGmailEmail({
      subject: 'UPI transaction successful',
      snippet: 'Rs 540 paid via UPI to order.',
      from: 'instamart-notify@service.example',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.channel).toBe('upi');
    expect(result.merchantLabel.toLowerCase()).toContain('instamart');
  });

  it('rejects OTP/authentication noise as failed parsing', () => {
    const result = parseGmailEmail({
      subject: 'OTP 620331 for login verification',
      snippet: 'Do not share this one time password with anyone.',
      from: 'security@bank.example',
    });

    expect(result.parseStatus).toBe('failed');
    expect(result.parseError).toBe('otp_noise');
    expect(result.reasons).toContain('otp_noise');
  });

  it('demotes out-of-bounds transaction amounts to ambiguous review', () => {
    const result = parseGmailEmail({
      subject: 'INR 2,500,000 spent on your card at SWIGGY',
      snippet: 'Transaction alert: debited Rs 2,500,000 via card.',
      from: 'alerts@bank.example',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.parseStatus).toBe('ambiguous');
    expect(result.parseError).toBe('amount_out_of_bounds');
    expect(result.confidence).toBeLessThanOrEqual(0.45);
  });

  it('demotes transaction parses with missing merchant to review', () => {
    const result = parseGmailEmail({
      subject: 'INR 850 spent using your credit card',
      snippet: 'Transaction successful. Ref 11098.',
      from: 'alerts@bank.example',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.amount).toBe(850);
    expect(result.merchantKey).toBeNull();
    expect(result.parseStatus).toBe('ambiguous');
    expect(result.parseError).toBe('merchant_missing');
  });

  it('suppresses date-like/generic merchant fragments into unknown merchant', () => {
    const result = parseGmailEmail({
      subject: 'UPI transaction successful',
      snippet: 'INR 540 debited on 25-02-26. Your UPI Ref 99871 is successful.',
      from: 'alerts@bank.example',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.amount).toBe(540);
    expect(result.merchantLabel).toBe('Unknown Merchant');
    expect(result.merchantKey).toBeNull();
    expect(result.parseStatus).toBe('ambiguous');
    expect(result.parseError).toBe('merchant_missing');
    expect(result.reasons).toContain('merchant_noise');
  });

  it('suppresses month-date merchant fragments into unknown merchant', () => {
    const result = parseGmailEmail({
      subject: 'UPI transaction successful',
      snippet: 'INR 620 spent on 28-Feb-26 with UPI Ref 77119.',
      from: 'alerts@bank.example',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.amount).toBe(620);
    expect(result.merchantLabel).toBe('Unknown Merchant');
    expect(result.parseStatus).toBe('ambiguous');
    expect(result.parseError).toBe('merchant_missing');
    expect(result.reasons).toContain('merchant_noise');
  });

  it('demotes promo parses with outlier amount extraction to review', () => {
    const result = parseGmailEmail({
      subject: 'Credit Card xx4444 Important Update: A Higher Loan Offer Is Now Live @ 0.9% p.m',
      snippet: 'Eligible amount INR 500000 for selected customers. Limited period offer.',
      from: 'HDFC Bank <information@hdfcbank.net>',
    });

    expect(result.eventKind).toBe('promo');
    expect(result.parseStatus).toBe('ambiguous');
    expect(result.parseError).toBe('amount_out_of_bounds');
    expect(result.amount).toBeNull();
    expect(result.merchantLabel).toBe('Unknown Merchant');
    expect(result.confidence).toBeLessThanOrEqual(0.45);
  });

  it('extracts merchant from bank alert templates when merchant appears after amount', () => {
    const result = parseGmailEmail({
      subject: 'Kotak Bank Credit Card Transaction Alert',
      snippet: 'A transaction of INR 250 has been done on your Kotak Bank Credit Card at OPENAI LLC on 01-03-2026.',
      from: 'creditcardalerts@kotak.com',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.amount).toBe(250);
    expect(result.merchantKey).toBeTruthy();
    expect(result.merchantKey?.toLowerCase()).toContain('openai');
    expect(result.merchantLabel.toLowerCase()).toContain('openai');
    expect(result.parseStatus).toBe('parsed');
  });

  it('fails personal transaction-like emails without strong financial context', () => {
    const result = parseGmailEmail({
      subject: 'INR 650 spent at Pizza Place yesterday',
      snippet: 'Paid INR 650 for dinner and movie night plans.',
      from: 'friend@example.com',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.amount).toBeNull();
    expect(result.parseStatus).toBe('failed');
    expect(result.parseError).toBe('non_financial_message');
    expect(result.reasons).toContain('weak_transaction_context');
    expect(result.reasons).toContain('non_financial_message');
  });

  it('keeps weak-context merchant emails as ambiguous when sender is not personal', () => {
    const result = parseGmailEmail({
      subject: 'INR 799 spent at CAFEHOUSE',
      snippet: 'Paid INR 799 for order confirmation.',
      from: 'billing@merchant-updates.example',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.amount).toBe(799);
    expect(result.parseStatus).toBe('ambiguous');
    expect(result.parseError).toBe('weak_transaction_context');
  });

  it('normalizes merchant labels with amount-prefix noise', () => {
    const result = parseGmailEmail({
      subject: 'Card charged INR 791',
      snippet: 'INR 791 charged via card for online purchase.',
      from: 'amount.amazon.in@mailer.example',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.parseStatus).toBe('parsed');
    expect(result.merchantLabel.toLowerCase()).toContain('amazon');
    expect(result.merchantLabel.toLowerCase().startsWith('amount')).toBe(false);
    expect(result.merchantKey?.startsWith('amount')).toBe(false);
  });
});
