export type RuntimeErrorCategory =
  | 'auth'
  | 'permission'
  | 'provider_api'
  | 'network'
  | 'database'
  | 'parsing'
  | 'ui_render'
  | 'validation'
  | 'unknown';

export type RuntimeErrorSeverity = 'warning' | 'error' | 'critical';

export interface RuntimeErrorClassification {
  category: RuntimeErrorCategory;
  severity: RuntimeErrorSeverity;
  fingerprint: string;
}

function normalizeText(value: string) {
  return value.trim().toLowerCase();
}

function compactErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return String(error ?? 'unknown_error');
}

function buildFingerprint(context: string, message: string, category: RuntimeErrorCategory) {
  const normalized = `${category}|${normalizeText(context)}|${normalizeText(message)}`;
  return normalized.slice(0, 180);
}

export function classifyRuntimeError(
  context: string,
  error: unknown
): RuntimeErrorClassification {
  const rawMessage = compactErrorMessage(error);
  const message = normalizeText(rawMessage);
  const normalizedContext = normalizeText(context);

  let category: RuntimeErrorCategory = 'unknown';
  let severity: RuntimeErrorSeverity = 'error';

  if (
    message.includes('scope') ||
    message.includes('oauth') ||
    normalizedContext.includes('google_sign_in') ||
    normalizedContext.includes('gmail_scope_connect') ||
    normalizedContext.includes('restore_session')
  ) {
    category = 'auth';
  } else if (
    message.includes('permission') ||
    message.includes('denied') ||
    normalizedContext.includes('sms_permission')
  ) {
    category = 'permission';
    severity = 'warning';
  } else if (
    message.includes('gmail_api_error') ||
    message.includes('api_error') ||
    normalizedContext.includes('ingest_recent')
  ) {
    category = 'provider_api';
  } else if (
    message.includes('network') ||
    message.includes('timeout') ||
    message.includes('failed to fetch')
  ) {
    category = 'network';
  } else if (
    message.includes('sqlite') ||
    message.includes('database') ||
    message.includes('drizzle') ||
    normalizedContext.includes('initialize_database')
  ) {
    category = 'database';
    severity = 'critical';
  } else if (
    message.includes('parse') ||
    message.includes('invalid json') ||
    message.includes('unexpected token')
  ) {
    category = 'parsing';
    severity = 'warning';
  } else if (
    normalizedContext.includes('error_boundary') ||
    normalizedContext.includes('render') ||
    message.includes('cannot read property') ||
    message.includes('undefined is not an object')
  ) {
    category = 'ui_render';
  } else if (
    message.includes('invalid') ||
    message.includes('required') ||
    message.includes('must be')
  ) {
    category = 'validation';
    severity = 'warning';
  }

  if (message.includes('crash') || message.includes('fatal')) {
    severity = 'critical';
  }

  return {
    category,
    severity,
    fingerprint: buildFingerprint(context, rawMessage, category),
  };
}

