import { resolveConsentCenterStatus } from '@/privacy/consentCenterStatus';

describe('resolveConsentCenterStatus', () => {
  it('marks gmail as blocked when consent is on but connector not connected', () => {
    const status = resolveConsentCenterStatus({
      gmail: { consentGranted: true, connectorConnected: false, issue: 'token_unavailable' },
      sms: { mode: 'manual', permissionState: 'granted', connectorConnected: false },
    });

    expect(status.gmailDataAccess.status).toBe('blocked');
    expect(status.gmailDataAccess.reason).toBe('token_unavailable');
    expect(status.gmailDataAccess.effective).toBe(false);
  });

  it('marks sms as blocked when mode is enabled but permission is required', () => {
    const status = resolveConsentCenterStatus({
      gmail: { consentGranted: false, connectorConnected: false },
      sms: { mode: 'auto', permissionState: 'required', connectorConnected: false },
    });

    expect(status.smsIngestion.status).toBe('blocked');
    expect(status.smsIngestion.reason).toBe('permission_required');
    expect(status.smsIngestion.effective).toBe(false);
  });

  it('marks sms unsupported on non-android capability states', () => {
    const status = resolveConsentCenterStatus({
      gmail: { consentGranted: false, connectorConnected: false },
      sms: { mode: 'verified', permissionState: 'unsupported', connectorConnected: false },
    });

    expect(status.smsIngestion.status).toBe('unsupported');
    expect(status.smsIngestion.reason).toBe('platform_unsupported');
  });
});

