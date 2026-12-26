import {
  maskConnectorErrorLabel,
  maskErrorForUser,
  maskIngestionIssueForUser,
} from '@/errors/errorMasking';

describe('errors/errorMasking', () => {
  it('maps known Gmail timeout and token errors to safe messages', () => {
    expect(maskErrorForUser(new Error('gmail_api_timeout'))).toContain('too long');
    expect(maskErrorForUser(new Error('token_unavailable'))).toContain('session expired');
  });

  it('maps OAuth consent denial and client config failures', () => {
    expect(maskErrorForUser(new Error('access_denied'))).toContain('permission was denied');
    expect(maskErrorForUser(new Error('DEVELOPER_ERROR'))).toContain('misconfigured');
  });

  it('maps ingestion skipped reasons to stable user-facing messages', () => {
    expect(maskIngestionIssueForUser('connector_disconnected')).toContain('Connect Gmail first');
    expect(maskIngestionIssueForUser('rate_limited')).toContain('Too many attempts');
    expect(maskIngestionIssueForUser('security_enforcement_blocked', 'Google OAuth is not configured.')).toContain(
      'Google OAuth is not configured in this build'
    );
  });

  it('builds connector labels without exposing raw internals', () => {
    const label = maskConnectorErrorLabel('gmail_api_error_403:forbidden scope', 'Last connector error');
    expect(label).toBe('Last connector error: Gmail access was denied. Reconnect and confirm Gmail permissions.');
  });
});
