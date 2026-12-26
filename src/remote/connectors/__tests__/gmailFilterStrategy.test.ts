import {
  buildGmailQuery,
  resolveFilterPolicy,
  type GmailFilterPolicy,
} from '@/remote/connectors/gmailFilterStrategy';

describe('gmailFilterStrategy', () => {
  it('falls back invalid policy values to transactions_only', () => {
    expect(resolveFilterPolicy('invalid')).toBe('transactions_only');
  });

  it('preserves valid policy values', () => {
    const policies: GmailFilterPolicy[] = [
      'transactions_only',
      'transactions_and_statements',
      'transactions_statements_and_promos',
    ];
    for (const policy of policies) {
      expect(resolveFilterPolicy(policy)).toBe(policy);
    }
  });

  it('adds sender hint clauses per filter policy', () => {
    const transactionsOnly = buildGmailQuery('transactions_only', null);
    expect(transactionsOnly).toContain('from:hdfcbank');
    expect(transactionsOnly).not.toContain('from:swiggy');

    const promoPolicy = buildGmailQuery('transactions_statements_and_promos', null);
    expect(promoPolicy).toContain('from:swiggy');
    expect(promoPolicy).toContain('from:amazon');
  });

  it('applies cursor backoff when sync cursor exists', () => {
    const query = buildGmailQuery('transactions_only', 1000);
    expect(query).toContain('after:880');
  });
});
