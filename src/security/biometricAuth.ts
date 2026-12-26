import * as LocalAuthentication from 'expo-local-authentication';

export const BIOMETRIC_LOCK_PREF_KEY = 'security_biometric_lock_enabled' as const;

export interface BiometricCapability {
  hasHardware: boolean;
  isEnrolled: boolean;
  available: boolean;
  supportedTypes: string[];
}

export interface BiometricVerificationResult {
  success: boolean;
  reason:
    | 'verified'
    | 'not_available'
    | 'not_enrolled'
    | 'user_cancel'
    | 'authentication_failed'
    | 'unknown_error';
}

function toTypeLabel(type: LocalAuthentication.AuthenticationType): string {
  if (type === LocalAuthentication.AuthenticationType.FINGERPRINT) return 'fingerprint';
  if (type === LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION) return 'face';
  if (type === LocalAuthentication.AuthenticationType.IRIS) return 'iris';
  return 'unknown';
}

export async function getBiometricCapability(): Promise<BiometricCapability> {
  const [hasHardware, isEnrolled, supportedTypes] = await Promise.all([
    LocalAuthentication.hasHardwareAsync(),
    LocalAuthentication.isEnrolledAsync(),
    LocalAuthentication.supportedAuthenticationTypesAsync(),
  ]);

  return {
    hasHardware,
    isEnrolled,
    available: hasHardware && isEnrolled,
    supportedTypes: supportedTypes.map(toTypeLabel),
  };
}

export async function verifyBiometricAccess(options?: {
  promptMessage?: string;
  cancelLabel?: string;
}): Promise<BiometricVerificationResult> {
  const capability = await getBiometricCapability();
  if (!capability.hasHardware) {
    return { success: false, reason: 'not_available' };
  }
  if (!capability.isEnrolled) {
    return { success: false, reason: 'not_enrolled' };
  }

  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: options?.promptMessage ?? 'Verify to continue',
      cancelLabel: options?.cancelLabel ?? 'Cancel',
      disableDeviceFallback: false,
      requireConfirmation: true,
      biometricsSecurityLevel: 'strong',
    });

    if (result.success) {
      return { success: true, reason: 'verified' };
    }

    if (result.error === 'user_cancel' || result.error === 'system_cancel' || result.error === 'app_cancel') {
      return { success: false, reason: 'user_cancel' };
    }

    if (result.error === 'authentication_failed' || result.error === 'lockout') {
      return { success: false, reason: 'authentication_failed' };
    }

    return { success: false, reason: 'unknown_error' };
  } catch {
    return { success: false, reason: 'unknown_error' };
  }
}
