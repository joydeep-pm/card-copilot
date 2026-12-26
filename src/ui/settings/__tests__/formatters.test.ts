import {
  humanizeConsentKey,
  formatAuditDate,
  dataRightsStatusLabel,
  consentControlStatusTone,
  consentControlStatusLabel,
  formatConsentLinkageReason,
  opsHealthTone,
  opsHealthLabel,
  complianceStatusTone,
  complianceStatusLabel,
} from '../formatters';

describe('humanizeConsentKey', () => {
  it('maps known consent keys to display labels', () => {
    expect(humanizeConsentKey('gmail_data_access_consent')).toBe('Gmail access');
    expect(humanizeConsentKey('sms_ingestion_mode')).toBe('SMS parsing');
    expect(humanizeConsentKey('user_data_delete')).toBe('Data deletion');
  });

  it('falls back to de-underscored text for unknown keys', () => {
    expect(humanizeConsentKey('some_new_consent_key')).toBe('some new consent key');
  });

  it('returns an empty string unchanged rather than throwing', () => {
    expect(humanizeConsentKey('')).toBe('');
  });
});

describe('formatAuditDate', () => {
  const NOW = new Date('2026-07-25T12:00:00.000Z').getTime();

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('reports sub-minute ages as "Just now"', () => {
    expect(formatAuditDate(NOW - 30_000)).toBe('Just now');
  });

  it('reports minutes for sub-hour ages', () => {
    expect(formatAuditDate(NOW - 5 * 60_000)).toBe('5m ago');
    expect(formatAuditDate(NOW - 59 * 60_000)).toBe('59m ago');
  });

  it('reports hours for sub-day ages', () => {
    expect(formatAuditDate(NOW - 3 * 3600_000)).toBe('3h ago');
    expect(formatAuditDate(NOW - 23 * 3600_000)).toBe('23h ago');
  });

  it('falls back to a locale date beyond 24h', () => {
    const result = formatAuditDate(NOW - 3 * 86400_000);
    expect(result).not.toMatch(/ago|Just now/);
    expect(result.length).toBeGreaterThan(0);
  });

  it('accepts Date, epoch number, and ISO string equivalently', () => {
    const fiveMinAgo = NOW - 5 * 60_000;
    expect(formatAuditDate(new Date(fiveMinAgo))).toBe('5m ago');
    expect(formatAuditDate(fiveMinAgo)).toBe('5m ago');
    expect(formatAuditDate(new Date(fiveMinAgo).toISOString())).toBe('5m ago');
  });

  it('returns an empty string for unparseable input instead of "NaN"', () => {
    expect(formatAuditDate('not a date')).toBe('');
    expect(formatAuditDate(Number.NaN)).toBe('');
  });
});

describe('dataRightsStatusLabel', () => {
  it('covers every action status', () => {
    expect(dataRightsStatusLabel('idle')).toBe('Idle');
    expect(dataRightsStatusLabel('running')).toBe('Running');
    expect(dataRightsStatusLabel('success')).toBe('Done');
    expect(dataRightsStatusLabel('failed')).toBe('Failed');
  });
});

describe('consentControlStatus mappers', () => {
  it('treats enabled as success and blocked as warning', () => {
    expect(consentControlStatusTone('enabled')).toBe('success');
    expect(consentControlStatusTone('blocked')).toBe('warning');
  });

  it('treats disabled and unsupported as neutral, not failure', () => {
    expect(consentControlStatusTone('disabled')).toBe('neutral');
    expect(consentControlStatusTone('unsupported')).toBe('neutral');
  });

  it('labels every status', () => {
    expect(consentControlStatusLabel('enabled')).toBe('Enabled');
    expect(consentControlStatusLabel('blocked')).toBe('Blocked');
    expect(consentControlStatusLabel('disabled')).toBe('Disabled');
    expect(consentControlStatusLabel('unsupported')).toBe('Unsupported');
  });
});

describe('formatConsentLinkageReason', () => {
  it('states there is no blocker when reason is absent', () => {
    expect(formatConsentLinkageReason(null)).toBe('No blocker detected');
    expect(formatConsentLinkageReason('')).toBe('No blocker detected');
  });

  it('de-underscores a real reason code', () => {
    expect(formatConsentLinkageReason('missing_gmail_scope')).toBe('missing gmail scope');
  });
});

describe('ops health and compliance mappers', () => {
  it('maps ops health status to tone', () => {
    expect(opsHealthTone('pass')).toBe('success');
    expect(opsHealthTone('warn')).toBe('warning');
    expect(opsHealthTone('fail')).toBe('warning');
  });

  it('distinguishes warn from fail in the label even though tone is shared', () => {
    expect(opsHealthLabel('pass')).toBe('Healthy');
    expect(opsHealthLabel('warn')).toBe('Needs attention');
    expect(opsHealthLabel('fail')).toBe('Action required');
  });

  it('maps compliance status to tone and label', () => {
    expect(complianceStatusTone('pass')).toBe('success');
    expect(complianceStatusTone('warn')).toBe('warning');
    expect(complianceStatusTone('fail')).toBe('warning');
    expect(complianceStatusTone('missing')).toBe('neutral');

    expect(complianceStatusLabel('pass')).toBe('Pass');
    expect(complianceStatusLabel('warn')).toBe('Warn');
    expect(complianceStatusLabel('fail')).toBe('Fail');
    expect(complianceStatusLabel('missing')).toBe('Missing');
  });
});
