export type IngestionProvider = 'gmail' | 'sms';
export type IngestionConnectorMode = 'oauth' | 'local' | 'unavailable';
export type IngestionConnectorIssue =
  | 'google_auth_not_configured'
  | 'google_session_missing'
  | 'scope_denied'
  | 'token_unavailable'
  | 'rate_limited'
  | 'consent_required'
  | 'permission_required'
  | 'mode_manual'
  | 'connector_disconnected'
  | 'api_error'
  | 'security_enforcement_blocked'
  | 'unknown_error';

export interface IngestionConnectorStatus {
  provider: IngestionProvider;
  mode: IngestionConnectorMode;
  consentGranted: boolean;
  connected: boolean;
  lastSyncAt: number | null;
  issue?: IngestionConnectorIssue;
  detail?: string;
}

export interface IngestionConnectResult {
  connected: boolean;
  reason?: IngestionConnectorIssue;
  detail?: string;
}

export interface IngestionRunResult {
  created: number;
  scanned?: number;
  duplicates?: number;
  ambiguous?: number;
  failed?: number;
  detectedCardsCreated?: number;
  detectedCardsSkippedDuplicate?: number;
  detectedCardsInvalid?: number;
  skippedReason?: IngestionConnectorIssue;
  detail?: string;
}

export interface IngestionConnector {
  provider: IngestionProvider;
  getStatus(userId: number): Promise<IngestionConnectorStatus>;
  connect(userId: number): Promise<IngestionConnectResult>;
  setConnected(userId: number, connected: boolean): Promise<void>;
  disconnect(userId: number): Promise<void>;
  ingestRecent(userId: number): Promise<IngestionRunResult>;
}
