export type ConsentControlStatus = 'enabled' | 'disabled' | 'blocked' | 'unsupported';

export interface ConsentControlResolution {
  status: ConsentControlStatus;
  purposeBound: boolean;
  revocable: boolean;
  effective: boolean;
  reason: string | null;
}

export interface ConsentCenterStatus {
  gmailDataAccess: ConsentControlResolution;
  smsIngestion: ConsentControlResolution & {
    mode: 'manual' | 'verified' | 'auto';
    permissionState: 'granted' | 'required' | 'unsupported';
  };
}

export interface ResolveConsentCenterStatusInput {
  gmail: {
    consentGranted: boolean;
    connectorConnected: boolean;
    issue?: string;
  };
  sms: {
    mode: 'manual' | 'verified' | 'auto';
    permissionState: 'granted' | 'required' | 'unsupported';
    connectorConnected: boolean;
  };
}

export function resolveConsentCenterStatus(
  input: ResolveConsentCenterStatusInput
): ConsentCenterStatus {
  const gmailEffective = input.gmail.consentGranted && input.gmail.connectorConnected;
  const gmailStatus: ConsentControlResolution = input.gmail.consentGranted
    ? {
        status: input.gmail.connectorConnected ? 'enabled' : 'blocked',
        purposeBound: true,
        revocable: true,
        effective: gmailEffective,
        reason: input.gmail.connectorConnected ? null : input.gmail.issue ?? 'connector_not_connected',
      }
    : {
        status: 'disabled',
        purposeBound: true,
        revocable: true,
        effective: false,
        reason: 'consent_off',
      };

  const smsConsentGranted = input.sms.mode !== 'manual';
  const smsBlocked = smsConsentGranted && input.sms.permissionState === 'required';
  const smsUnsupported = input.sms.permissionState === 'unsupported';
  const smsEffective = smsConsentGranted && input.sms.connectorConnected && !smsBlocked && !smsUnsupported;

  const smsBase: ConsentCenterStatus['smsIngestion'] = {
    status: smsUnsupported
      ? 'unsupported'
      : smsConsentGranted
        ? smsBlocked
          ? 'blocked'
          : 'enabled'
        : 'disabled',
    purposeBound: true,
    revocable: true,
    effective: smsEffective,
    reason: smsUnsupported
      ? 'platform_unsupported'
      : !smsConsentGranted
        ? 'mode_manual'
        : smsBlocked
          ? 'permission_required'
          : input.sms.connectorConnected
            ? null
            : 'connector_not_connected',
    mode: input.sms.mode,
    permissionState: input.sms.permissionState,
  };

  return {
    gmailDataAccess: gmailStatus,
    smsIngestion: smsBase,
  };
}

export async function getConsentCenterStatus(userId: number): Promise<ConsentCenterStatus> {
  const [{ getUserPreference }, connectors] = await Promise.all([
    import('@/db/operations/preferences'),
    import('@/remote/connectors'),
  ]);
  const [gmailConsentRaw, smsModeRaw, gmailStatus, smsStatus, smsPermissionState] = await Promise.all([
    getUserPreference(userId, 'gmail_data_access_consent', 'false'),
    getUserPreference(userId, 'sms_ingestion_mode', 'manual'),
    connectors.gmailIngestionConnector.getStatus(userId),
    connectors.smsIngestionConnector.getStatus(userId),
    connectors.getSmsPermissionState(),
  ]);

  const smsMode = smsModeRaw === 'verified' || smsModeRaw === 'auto' ? smsModeRaw : 'manual';

  return resolveConsentCenterStatus({
    gmail: {
      consentGranted: gmailConsentRaw === 'true',
      connectorConnected: gmailStatus.connected,
      issue: gmailStatus.issue,
    },
    sms: {
      mode: smsMode,
      permissionState: smsPermissionState,
      connectorConnected: smsStatus.connected,
    },
  });
}
