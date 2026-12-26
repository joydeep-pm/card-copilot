import * as LocalAuthentication from 'expo-local-authentication';
import { getBiometricCapability, verifyBiometricAccess } from '@/security/biometricAuth';

jest.mock('expo-local-authentication', () => ({
  AuthenticationType: {
    FINGERPRINT: 1,
    FACIAL_RECOGNITION: 2,
    IRIS: 3,
  },
  hasHardwareAsync: jest.fn(),
  isEnrolledAsync: jest.fn(),
  supportedAuthenticationTypesAsync: jest.fn(),
  authenticateAsync: jest.fn(),
}));

const mockedAuth = LocalAuthentication as jest.Mocked<typeof LocalAuthentication>;

describe('security/biometricAuth', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('reports capability details', async () => {
    mockedAuth.hasHardwareAsync.mockResolvedValue(true);
    mockedAuth.isEnrolledAsync.mockResolvedValue(true);
    mockedAuth.supportedAuthenticationTypesAsync.mockResolvedValue([
      LocalAuthentication.AuthenticationType.FINGERPRINT,
    ]);

    const capability = await getBiometricCapability();
    expect(capability.available).toBe(true);
    expect(capability.supportedTypes).toEqual(['fingerprint']);
  });

  it('returns not_available when hardware is missing', async () => {
    mockedAuth.hasHardwareAsync.mockResolvedValue(false);
    mockedAuth.isEnrolledAsync.mockResolvedValue(false);
    mockedAuth.supportedAuthenticationTypesAsync.mockResolvedValue([]);

    const result = await verifyBiometricAccess();
    expect(result).toEqual({ success: false, reason: 'not_available' });
  });

  it('returns verified on successful authentication', async () => {
    mockedAuth.hasHardwareAsync.mockResolvedValue(true);
    mockedAuth.isEnrolledAsync.mockResolvedValue(true);
    mockedAuth.supportedAuthenticationTypesAsync.mockResolvedValue([]);
    mockedAuth.authenticateAsync.mockResolvedValue({ success: true });

    const result = await verifyBiometricAccess();
    expect(result).toEqual({ success: true, reason: 'verified' });
  });

  it('maps user cancellation to user_cancel reason', async () => {
    mockedAuth.hasHardwareAsync.mockResolvedValue(true);
    mockedAuth.isEnrolledAsync.mockResolvedValue(true);
    mockedAuth.supportedAuthenticationTypesAsync.mockResolvedValue([]);
    mockedAuth.authenticateAsync.mockResolvedValue({ success: false, error: 'user_cancel' });

    const result = await verifyBiometricAccess();
    expect(result).toEqual({ success: false, reason: 'user_cancel' });
  });
});
