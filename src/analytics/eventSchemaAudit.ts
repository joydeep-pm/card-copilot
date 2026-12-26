import type { AnalyticsEvent } from '@/analytics/events';

export interface AnalyticsSchemaAuditIssue {
  eventName: string;
  severity: 'warning' | 'error';
  missingKeys: string[];
  count: number;
}

export interface AnalyticsSchemaAuditReport {
  totalEvents: number;
  checkedEvents: number;
  issues: AnalyticsSchemaAuditIssue[];
  issueCount: number;
  status: 'pass' | 'warn' | 'fail';
}

const REQUIRED_EVENT_KEYS: Partial<Record<AnalyticsEvent['name'], string[]>> = {
  recommendation_requested: ['userId'],
  recommendation_loaded: ['userId'],
  recommendation_merchant_selected: ['userId', 'merchantId'],
  share_intake_applied: ['userId', 'source', 'merchantId'],
  share_intake_no_match: ['userId', 'source'],
  voice_entry_applied: ['userId', 'length'],
  location_suggestions_loaded: ['userId', 'count'],
  ingestion_sync_failed: ['provider'],
  runtime_error: ['context', 'errorCategory', 'errorSeverity', 'errorFingerprint'],
};

function isPresent(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  return true;
}

export function buildAnalyticsEventSchemaAuditReport(
  events: AnalyticsEvent[]
): AnalyticsSchemaAuditReport {
  const issueMap = new Map<string, AnalyticsSchemaAuditIssue>();
  let checkedEvents = 0;

  for (const event of events) {
    const requiredKeys = REQUIRED_EVENT_KEYS[event.name];
    if (!requiredKeys || requiredKeys.length === 0) continue;
    checkedEvents += 1;
    const missingKeys = requiredKeys.filter((key) => !isPresent(event.payload[key]));
    if (missingKeys.length === 0) continue;

    const issueKey = `${event.name}::${missingKeys.sort().join(',')}`;
    const existing = issueMap.get(issueKey);
    if (existing) {
      existing.count += 1;
      continue;
    }
    issueMap.set(issueKey, {
      eventName: event.name,
      severity: event.name === 'runtime_error' ? 'error' : 'warning',
      missingKeys,
      count: 1,
    });
  }

  const issues = [...issueMap.values()].sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'error' ? -1 : 1;
    if (b.count !== a.count) return b.count - a.count;
    return a.eventName.localeCompare(b.eventName);
  });

  return {
    totalEvents: events.length,
    checkedEvents,
    issues,
    issueCount: issues.reduce((sum, issue) => sum + issue.count, 0),
    status: issues.some((issue) => issue.severity === 'error')
      ? 'fail'
      : issues.length > 0
        ? 'warn'
        : 'pass',
  };
}

