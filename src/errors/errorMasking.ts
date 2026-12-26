import type { IngestionConnectorIssue } from '@/remote/connectors/types';

const DEFAULT_MASKED_MESSAGE = 'Something went wrong. Please try again.';

function normalizeErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message.toLowerCase();
  return String(error ?? '').toLowerCase();
}

export function maskErrorForUser(error: unknown, fallback: string = DEFAULT_MASKED_MESSAGE): string {
  const message = normalizeErrorMessage(error);

  if (!message) return fallback;
  if (message.includes('security_enforcement_blocked')) {
    return 'This action is blocked by current security controls.';
  }
  if (message.includes('gmail_api_timeout') || message.includes('gmail_watch_timeout')) {
    return 'Gmail took too long to respond. Please try again.';
  }
  if (message.includes('network request failed') || message.includes('failed to fetch')) {
    return 'No internet connection. Check your network and try again.';
  }
  if (message.includes('token_unavailable') || message.includes('gmail_api_error_401')) {
    return 'Your Gmail session expired. Reconnect Gmail and try again.';
  }
  if (message.includes('gmail_api_error_403')) {
    return 'Gmail access was denied. Reconnect and confirm Gmail permissions.';
  }
  if (message.includes('access_denied') || message.includes('scope_denied')) {
    return 'Gmail permission was denied. Please allow access and retry.';
  }
  if (message.includes('developer_error') || message.includes('invalid_audience') || message.includes('12500')) {
    return 'Google OAuth is misconfigured for this build. Use a build with valid Google credentials.';
  }
  if (message.includes('play_services_not_available')) {
    return 'Google Play services are unavailable. Update services and try again.';
  }
  if (message.includes('unique constraint failed')) {
    return 'This item already exists.';
  }
  if (message.includes('not found')) {
    return 'The requested item was not found.';
  }
  if (message.includes('rate_limited') || message.includes('too many attempts')) {
    return 'Too many attempts. Please wait a moment before trying again.';
  }
  return fallback;
}

export function maskIngestionIssueForUser(
  issue: IngestionConnectorIssue | undefined,
  detail?: string
): string {
  switch (issue) {
    case 'consent_required':
      return 'Turn on data access in Settings, then try again.';
    case 'connector_disconnected':
      return 'Connect Gmail first, then run sync again.';
    case 'google_auth_not_configured':
      return 'Google sign-in is not configured in this app build.';
    case 'google_session_missing':
      return 'Sign in with Google again to continue.';
    case 'scope_denied':
      return 'Gmail permission was denied. Please allow access and retry.';
    case 'token_unavailable':
      return 'Your Gmail session expired. Reconnect and try again.';
    case 'permission_required':
      return 'Required permission is missing. Grant permission and retry.';
    case 'mode_manual':
      return 'This action is unavailable while parsing mode is set to manual.';
    case 'rate_limited':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'security_enforcement_blocked':
      if ((detail ?? '').toLowerCase().includes('google oauth is not configured')) {
        return 'Google OAuth is not configured in this build. Set Google client IDs and restart the app.';
      }
      if ((detail ?? '').toLowerCase().includes('service-role secret appears client-side')) {
        return 'A server-side key is present in client runtime config. Remove service-role keys from app env and rebuild.';
      }
      return 'Security posture checks blocked this action. Resolve required actions first.';
    case 'api_error':
      return maskErrorForUser(detail ?? '', 'Gmail could not be reached right now. Please retry.');
    case 'unknown_error':
      return maskErrorForUser(detail ?? '', DEFAULT_MASKED_MESSAGE);
    default:
      return DEFAULT_MASKED_MESSAGE;
  }
}

export function maskConnectorErrorLabel(raw: string, prefix: string): string {
  const normalized = raw.trim();
  if (!normalized) return '';
  const masked = maskErrorForUser(normalized, 'Action failed. Please retry.');
  return `${prefix}: ${masked}`;
}
