import { parseSmsTransaction } from '@/remote/parsers/smsTransactionParser';

describe('smsTransactionParser', () => {
  it('parses high-confidence transaction SMS', () => {
    const result = parseSmsTransaction({
      body: 'INR 1,250 spent on your card at SWIGGY via UPI Ref 123',
      sender: 'HDFCBK',
    });

    expect(result.parseStatus).toBe('parsed');
    expect(result.eventKind).toBe('transaction');
    expect(result.amount).toBe(1250);
    expect(result.channel).toBe('upi');
    expect(result.merchantKey).toBe('swiggy');
  });

  it('marks statement SMS as ambiguous', () => {
    const result = parseSmsTransaction({
      body: 'Your monthly statement is ready. Total due INR 8,420. Pay by 25 Feb.',
      sender: 'ICICIB',
    });

    expect(result.parseStatus).toBe('ambiguous');
    expect(result.eventKind).toBe('statement');
  });

  it('fails when no transaction signals are found', () => {
    const result = parseSmsTransaction({
      body: 'Welcome to our rewards program. Stay tuned for updates.',
      sender: 'ALERTS',
    });

    expect(result.parseStatus).toBe('failed');
    expect(result.parseError).toBe('insufficient_transaction_signals');
  });

  it('rejects OTP/authentication SMS as failed parsing', () => {
    const result = parseSmsTransaction({
      body: 'OTP 801224 for login. Do not share this verification code.',
      sender: 'ICICIB',
    });

    expect(result.parseStatus).toBe('failed');
    expect(result.parseError).toBe('otp_noise');
    expect(result.reasons).toContain('otp_noise');
  });

  it('demotes out-of-bounds transaction amount to review', () => {
    const result = parseSmsTransaction({
      body: 'INR 2,250,000 spent on your card at SWIGGY via UPI Ref 1291',
      sender: 'HDFCBK',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.parseStatus).toBe('ambiguous');
    expect(result.parseError).toBe('amount_out_of_bounds');
    expect(result.confidence).toBeLessThanOrEqual(0.45);
  });

  it('demotes transaction with missing merchant to merchant_missing', () => {
    const result = parseSmsTransaction({
      body: 'INR 540 debited via UPI Ref 99110',
      sender: 'HDFCBK',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.amount).toBe(540);
    expect(result.merchantKey).toBeNull();
    expect(result.parseStatus).toBe('ambiguous');
    expect(result.parseError).toBe('merchant_missing');
  });

  it('fails transaction-like personal text without strong financial context', () => {
    const result = parseSmsTransaction({
      body: 'I paid Rahul INR 500 for dinner yesterday',
      sender: 'Rahul',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.amount).toBeNull();
    expect(result.parseStatus).toBe('failed');
    expect(result.parseError).toBe('non_financial_message');
    expect(result.reasons).toContain('weak_transaction_context');
    expect(result.reasons).toContain('non_financial_message');
  });

  it('keeps bank shortcode sender transaction as parsed when context is strong', () => {
    const result = parseSmsTransaction({
      body: 'INR 1,950 spent on your card at BIGBAZAAR via UPI Ref 998812.',
      sender: 'HDFCBK',
    });

    expect(result.parseStatus).toBe('parsed');
    expect(result.parseError).toBeNull();
    expect(result.eventKind).toBe('transaction');
  });

  it('keeps weak-context transaction-like SMS as review when sender is non-personal', () => {
    const result = parseSmsTransaction({
      body: 'INR 220 spent at CAFEHOUSE for order 1921.',
      sender: 'SHOP-ALRT',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.amount).toBe(220);
    expect(result.parseStatus).toBe('ambiguous');
    expect(result.parseError).toBe('weak_transaction_context');
  });

  it('suppresses date-like generic merchant fragments to avoid false merchant matches', () => {
    const result = parseSmsTransaction({
      body: 'INR 540 debited on 27-02-26. Your UPI Ref 99110 is successful.',
      sender: 'HDFCBK',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.amount).toBe(540);
    expect(result.merchantLabel).toBe('Unknown Merchant');
    expect(result.merchantKey).toBeNull();
    expect(result.parseStatus).toBe('ambiguous');
    expect(result.parseError).toBe('merchant_missing');
    expect(result.reasons).toContain('merchant_noise');
  });

  it('suppresses month-date merchant fragments extracted from transaction text', () => {
    const result = parseSmsTransaction({
      body: 'INR 890 spent on 28-Feb-26 with UPI Ref 112233 successful.',
      sender: 'HDFCBK',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.amount).toBe(890);
    expect(result.merchantLabel).toBe('Unknown Merchant');
    expect(result.parseStatus).toBe('ambiguous');
    expect(result.parseError).toBe('merchant_missing');
    expect(result.reasons).toContain('merchant_noise');
  });

  it('ignores gateway-like sender tokens as merchant labels', () => {
    const result = parseSmsTransaction({
      body: 'INR 540 spent via UPI Ref 99110 successful.',
      sender: 'AD ICICIT S',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.merchantLabel).toBe('Unknown Merchant');
    expect(result.merchantKey).toBeNull();
  });

  it('extracts transfer beneficiary merchant from trf-to pattern', () => {
    const result = parseSmsTransaction({
      body: 'Dear UPI user A/C X1111 debited by 80.00 on date 28Feb26 trf to Samplestore Refno 100000000001.',
      sender: 'JK-SBIUPI-S',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.merchantLabel.toLowerCase()).toContain('samplestore');
    expect(result.merchantLabel.toLowerCase()).not.toContain('date 28');
  });

  it('extracts payee merchant from to-merchant-on-date banking format', () => {
    const result = parseSmsTransaction({
      body: 'INR 400.00 is paid from HSBC account XXXXXX2222 to ASHA EXAMPLE on 01-Mar-26 with ref 100000000002.',
      sender: 'JM-HSBCIN-S',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.merchantLabel).toBe('ASHA EXAMPLE');
    expect(result.merchantKey).toBe('asha example');
  });

  it('extracts long payee names from HSBC to-merchant-on-date messages', () => {
    const result = parseSmsTransaction({
      body: 'INR 50000.20 is paid from HSBC account XXXXXX2222 to SAMPLE INVESTMENT ADVISORS PRIVATE LIMITED on 28-Feb-26 with ref 100000000003.',
      sender: 'JM-HSBCIN-S',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.parseStatus).toBe('parsed');
    expect(result.merchantLabel).toBe('SAMPLE INVESTMENT ADVISORS PRIVATE LIMITED');
    expect(result.merchantKey).toBe('sample investment advisors private limited');
  });

  it('parses punctuation-heavy merchant labels in card transaction text', () => {
    const result = parseSmsTransaction({
      body: 'Hi! Your txn of ₹750.50 at Github, Inc. + Us on your Scapia Federal Visa credit card was successful.',
      sender: 'VM-FEDSCP-S',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.parseStatus).toBe('parsed');
    expect(result.merchantLabel).toBe('Github Inc. Us');
    expect(result.merchantKey).toBe('github inc us');
  });

  it('extracts merchant names from UPI-id style merchant fragments', () => {
    const result = parseSmsTransaction({
      body: 'INR 275 spent on Kotak Credit Card x3333 on 27-FEB-2026 at UPI-100000000004-TESTSHOP. Avl limit INR 10000.00.',
      sender: 'JD-KOTAKB-S',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.parseStatus).toBe('parsed');
    expect(result.merchantLabel).toBe('TESTSHOP');
    expect(result.merchantKey).toBe('testshop');
  });

  it('rejects promotional recharge CTA messages as non-financial', () => {
    const result = parseSmsTransaction({
      body: 'Recharge now with Rs. 899 plan on Airtel Thanks App. Would you like to continue now?',
      sender: 'JX-620016-P',
    });

    expect(result.parseStatus).toBe('failed');
    expect(result.parseError).toBe('promotional_message');
    expect(result.amount).toBeNull();
    expect(result.merchantLabel).toBe('Unknown Merchant');
    expect(result.merchantKey).toBeNull();
  });

  it('rejects multilingual telecom plan-expiry promo nudges', () => {
    const result = parseSmsTransaction({
      body: 'ನಿಮ್ಮ Jio ಸಂಖ್ಯೆ 9000000000 ಪ್ಲಾನ್ ಶೀಘ್ರದಲ್ಲೇ ಮುಕ್ತಾಯಗೊಳ್ಳಲಿದೆ. Rs.899 ರೀಚಾರ್ಜ್ ಮಾಡಿ.',
      sender: 'JD-620016-P',
    });

    expect(result.parseStatus).toBe('failed');
    expect(result.parseError).toBe('promotional_message');
    expect(result.eventKind).toBe('promo');
  });

  it('rejects cashback unlock promo notifications', () => {
    const result = parseSmsTransaction({
      body: "CONGRATULATIONS! You've unlocked flat Rs. 50 cashback on your airtel UPI transactions.",
      sender: 'AK-AIRINF',
    });

    expect(result.parseStatus).toBe('failed');
    expect(result.parseError).toBe('promotional_message');
    expect(result.eventKind).toBe('promo');
  });

  it('classifies successful recharge confirmations as transaction signals', () => {
    const result = parseSmsTransaction({
      body: 'Recharge of INR 49.00 is successful for your Airtel Mobile.',
      sender: 'Airtel-S',
    });

    expect(result.parseStatus).toBe('parsed');
    expect(result.eventKind).toBe('transaction');
    expect(result.parseError).toBeNull();
    expect(result.amount).toBe(49);
  });

  it('keeps SBI INB transfer alerts in transaction flow', () => {
    const result = parseSmsTransaction({
      body: 'Dear Customer, Thx for INB txn of Rs.40000 frm A/c X1111 to Ravi Ref IT0SAMPLE1 on 03MAR26.',
      sender: 'AX-SBIINB-S',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.parseStatus).not.toBe('failed');
    expect(result.amount).toBe(40000);
  });

  it('marks HDFC statement due messages as non-transaction parse outcomes', () => {
    const result = parseSmsTransaction({
      body: 'HDFC Bank Credit Card XX4444 Statement: Total due: Rs.350.00 Min.due: Rs.200.00 Pay by 21-03-2026',
      sender: 'AD-HDFCBK-S',
    });

    expect(result.eventKind).toBe('statement');
    expect(result.parseStatus).not.toBe('parsed');
  });

  it('keeps ICICI statement-sent message out of parsed transactions', () => {
    const result = parseSmsTransaction({
      body: 'Your ICICI credit card statement sent. Total due INR 8,420. Minimum amount due INR 500.',
      sender: 'AD-ICICIT-S',
    });

    expect(result.eventKind).toBe('statement');
    expect(result.parseStatus).not.toBe('parsed');
  });

  it('suppresses cab-booking sentence fragments captured as merchant labels', () => {
    const result = parseSmsTransaction({
      body: 'INR 329 spent on your card for the Pune airport we have reserved a cab via app booking ref 44551.',
      sender: 'VA-GOIBIB-S',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.amount).toBe(329);
    expect(result.merchantLabel).toBe('Unknown Merchant');
    expect(result.parseError).toBe('merchant_missing');
    expect(result.reasons).toContain('merchant_noise');
  });

  it('suppresses referral-copy fragments captured as merchant labels', () => {
    const result = parseSmsTransaction({
      body: 'Refer Airtel Prepaid to your friends & family and save. INR 49 recharge successful via UPI ref 88221.',
      sender: 'Airtel-S',
    });

    expect(result.eventKind).toBe('transaction');
    expect(result.amount).toBe(49);
    expect(result.merchantLabel).toBe('Unknown Merchant');
    expect(result.parseError).toBe('merchant_missing');
    expect(result.reasons).toContain('merchant_noise');
  });

  it('suppresses avl-balance suffix fragments from transfer merchant extraction', () => {
    const result = parseSmsTransaction({
      body: 'Received Rs.600.00 in your Kotak Bank AC X5555 from Mr. TESTPERSON. Avl Balance: 12000.00.',
      sender: 'AX-KOTAKB-S',
    });

    expect(result.merchantLabel).toBe('Unknown Merchant');
    expect(result.merchantKey).toBeNull();
  });

  it('normalizes sender fallback merchant labels by dropping trailing channel suffix token', () => {
    const result = parseSmsTransaction({
      body: 'Recharge of INR 49.00 is successful for your Airtel Mobile.',
      sender: 'Airtel-S',
    });

    expect(result.merchantLabel).toBe('Airtel');
    expect(result.merchantKey).toBe('airtel');
  });

  // Regression cases with made-up messages
  describe('SMS precision cases', () => {
    it('HSBC ASHA EXAMPLE should parse with merchant', () => {
      const result = parseSmsTransaction({
        body: 'INR 400.00 is paid from HSBC account XXXXXX2222 to ASHA EXAMPLE on 01-Mar-26 with ref 100000000002. If this is not done ...',
        sender: 'JM-HSBCIN-S',
      });

      expect(result.parseStatus).toBe('parsed');
      expect(result.eventKind).toBe('transaction');
      expect(result.amount).toBe(400);
      expect(result.merchantLabel).toBe('ASHA EXAMPLE');
      expect(result.merchantKey).toBe('asha example');
      expect(result.parseError).toBeNull();
    });

    it('Scapia Github Inc + Us reversal should parse with merchant', () => {
      const result = parseSmsTransaction({
        body: 'Hi! Your txn for ₹750.50 at Github, Inc. + Us on your Scapia Federal Visa credit card has been reversed. Need help? Go t...',
        sender: 'VM-FEDSCP-S',
      });

      expect(result.parseStatus).toBe('parsed');
      expect(result.amount).toBe(750.50);
      expect(result.merchantLabel).toBe('Github Inc. Us');
      expect(result.merchantKey).toBe('github inc us');
      expect(result.parseError).toBeNull();
    });

    it('HSBC OpenAI LLC should parse with merchant', () => {
      const result = parseSmsTransaction({
        body: 'INR 1500.00 is paid from HSBC account XXXXXX2222 to OpenAI LLC on 01-Mar-26 with ref 100000000005. If this is not done b...',
        sender: 'AD-HSBCIN-S',
      });

      expect(result.parseStatus).toBe('parsed');
      expect(result.amount).toBe(1500);
      expect(result.merchantLabel).toBe('OpenAI LLC');
      expect(result.merchantKey).toBe('openai llc');
      expect(result.parseError).toBeNull();
    });

    it('Kotak UPI-TESTSHOP should parse with merchant', () => {
      const result = parseSmsTransaction({
        body: 'INR 275 spent on Kotak Credit Card x3333 on 27-FEB-2026 at UPI-100000000004-TESTSHOP. Avl limit INR 10000.00 Fraud? https:/...',
        sender: 'JD-KOTAKB-S',
      });

      expect(result.parseStatus).toBe('parsed');
      expect(result.amount).toBe(275);
      expect(result.merchantLabel).toBe('TESTSHOP');
      expect(result.merchantKey).toBe('testshop');
      expect(result.parseError).toBeNull();
    });

    it('HDFC airtel-prepaid.paytm UPI handle should extract merchant', () => {
      const result = parseSmsTransaction({
        body: 'Txn Rs.49.00 On HDFC Bank Card 4444 At airtel-prepaid.paytm@ptyb by UPI 100000000006 On 27-02 Not You? Call 18002586161/...',
        sender: 'AD-HDFCBK-S',
      });

      expect(result.eventKind).toBe('transaction');
      expect(result.amount).toBe(49);
      expect(result.merchantLabel).toBe('airtel-prepaid.paytm');
      expect(result.merchantKey).toBe('airtel prepaid paytm');
    });

    it('Jio promotional recharge should fail as non-financial', () => {
      const result = parseSmsTransaction({
        body: 'Recharge now Jio no. 9000000000 with Rs. 899 plan & enjoy Special benefits:Free Pro Google Gemini worth Rs.35100 + JioHo...',
        sender: 'JK-620016-P',
      });

      expect(result.parseStatus).toBe('failed');
      expect(result.parseError).toMatch(/non_financial|insufficient_transaction_signals|promo/);
      expect(result.amount).toBeNull();
    });

    it('Jio promotional recharge variant should fail', () => {
      const result = parseSmsTransaction({
        body: 'Recharge now Jio no. 9000000000 with Rs. 899 plan & enjoy Special benefits:Free Pro Google Gemini worth Rs.35100 + JioHo...',
        sender: 'JX-620016-P',
      });

      expect(result.parseStatus).toBe('failed');
      expect(result.parseError).toMatch(/non_financial|insufficient_transaction_signals|promo/);
      expect(result.amount).toBeNull();
    });
  });
});

describe('bank senders that mention a card', () => {
  it.each([
    ['statement', 'Your Axis Bank Credit Card statement for Dec is ready. Total due INR 12,500. Minimum due INR 625. Pay by 05-Jan.'],
    ['promo', 'Get a pre-approved Axis Bank Card with INR 5000 cashback at Amazon. Apply now!'],
    ['transaction', 'Spent INR 450 on Axis Bank Card XX1234 at SWIGGY on 24-12-26.'],
  ])('reads a %s message as such', (kind, body) => {
    expect(parseSmsTransaction({ sender: 'VM-AXISBK', body })).toMatchObject({ eventKind: kind });
  });
});
