export type GmailFilterPolicy =
  | 'transactions_only'
  | 'transactions_and_statements'
  | 'transactions_statements_and_promos';

const GMAIL_POLICY_QUERY_BASE: Record<GmailFilterPolicy, string> = {
  transactions_only:
    'newer_than:14d (debited OR spent OR transaction OR purchase OR charged OR credited) (INR OR Rs OR ₹ OR amount)',
  transactions_and_statements:
    'newer_than:14d ((debited OR spent OR transaction OR purchase OR charged OR credited) OR (statement OR bill OR due OR outstanding)) (INR OR Rs OR ₹ OR amount)',
  transactions_statements_and_promos:
    'newer_than:14d ((debited OR spent OR transaction OR purchase OR charged OR credited) OR (statement OR bill OR due OR outstanding) OR (offer OR cashback OR bonus OR discount OR welcome benefit)) (INR OR Rs OR ₹ OR amount)',
};

const GMAIL_POLICY_SENDER_HINTS: Record<GmailFilterPolicy, string[]> = {
  transactions_only: [
    'hdfcbank',
    'icicibank',
    'axisbank',
    'sbicard',
    'kotak',
    'yesbank',
    'indusind',
    'americanexpress',
  ],
  transactions_and_statements: [
    'hdfcbank',
    'icicibank',
    'axisbank',
    'sbicard',
    'kotak',
    'yesbank',
    'indusind',
    'americanexpress',
    'billdesk',
  ],
  transactions_statements_and_promos: [
    'hdfcbank',
    'icicibank',
    'axisbank',
    'sbicard',
    'kotak',
    'yesbank',
    'indusind',
    'americanexpress',
    'billdesk',
    'swiggy',
    'zomato',
    'amazon',
    'flipkart',
  ],
};

const GMAIL_CURSOR_BACKOFF_SECONDS = 120;

export function resolveFilterPolicy(raw: string): GmailFilterPolicy {
  if (raw === 'transactions_only') return raw;
  if (raw === 'transactions_and_statements') return raw;
  if (raw === 'transactions_statements_and_promos') return raw;
  return 'transactions_only';
}

function buildSenderHintClause(policy: GmailFilterPolicy): string {
  const hints = GMAIL_POLICY_SENDER_HINTS[policy] ?? [];
  if (!hints.length) return '';
  return `(${hints.map((hint) => `from:${hint}`).join(' OR ')})`;
}

export function buildGmailQuery(policy: GmailFilterPolicy, syncCursorSeconds: number | null): string {
  const senderHintClause = buildSenderHintClause(policy);
  const baseQuery = senderHintClause
    ? `${GMAIL_POLICY_QUERY_BASE[policy]} ${senderHintClause}`
    : GMAIL_POLICY_QUERY_BASE[policy];
  if (!syncCursorSeconds) return baseQuery;
  const backoffCursor = Math.max(0, syncCursorSeconds - GMAIL_CURSOR_BACKOFF_SECONDS);
  return `${baseQuery} after:${backoffCursor}`;
}
