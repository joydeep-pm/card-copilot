import type { AnalyticsCoverageReport } from '@/analytics/events';
import type { AnalyticsSchemaAuditTrendReport } from '@/analytics/eventSchemaAuditTrend';

type GateCheckStatus = 'pass' | 'warn' | 'fail' | 'missing';

export interface InstrumentationReleaseGateReport {
  generatedAt: string;
  decision: 'ship' | 'ship_with_caution' | 'hold';
  status: 'pass' | 'warn' | 'fail';
  checks: {
    key: 'coverage' | 'schema_audit_trend';
    status: GateCheckStatus;
    summary: string;
  }[];
  issues: { source: 'coverage' | 'schema_audit_trend'; severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
}

export function buildInstrumentationReleaseGateReport(input: {
  coverage?: AnalyticsCoverageReport | null;
  schemaAuditTrend?: AnalyticsSchemaAuditTrendReport | null;
  now?: Date;
  criticalCoverageDomains?: string[];
}): InstrumentationReleaseGateReport {
  const now = input.now ?? new Date();
  const criticalCoverageDomains = input.criticalCoverageDomains ?? ['recommendation', 'runtime', 'consent'];
  const checks: InstrumentationReleaseGateReport['checks'] = [];
  const issues: InstrumentationReleaseGateReport['issues'] = [];
  const recommendedActions: string[] = [];

  if (!input.coverage) {
    checks.push({ key: 'coverage', status: 'missing', summary: 'No analytics coverage report provided.' });
    issues.push({ source: 'coverage', severity: 'warning', message: 'Coverage report missing for release gate.' });
  } else {
    const missingCritical = input.coverage.missingDomains.filter((d) => criticalCoverageDomains.includes(d));
    const status: GateCheckStatus =
      missingCritical.length > 0 ? 'fail' : input.coverage.missingDomains.length > 0 ? 'warn' : 'pass';
    checks.push({
      key: 'coverage',
      status,
      summary:
        status === 'pass'
          ? 'Coverage domains present.'
          : `Missing domains: ${input.coverage.missingDomains.join(', ') || 'none'}.`,
    });
    if (missingCritical.length > 0) {
      issues.push({
        source: 'coverage',
        severity: 'error',
        message: `Critical analytics domains missing: ${missingCritical.join(', ')}.`,
      });
      recommendedActions.push(`Restore instrumentation for critical domains: ${missingCritical.join(', ')}.`);
    } else if (input.coverage.missingDomains.length > 0) {
      issues.push({
        source: 'coverage',
        severity: 'warning',
        message: `Non-critical analytics domains missing: ${input.coverage.missingDomains.join(', ')}.`,
      });
    }
  }

  if (!input.schemaAuditTrend) {
    checks.push({ key: 'schema_audit_trend', status: 'missing', summary: 'No schema audit trend report provided.' });
    issues.push({ source: 'schema_audit_trend', severity: 'warning', message: 'Schema audit trend missing for release gate.' });
  } else {
    checks.push({
      key: 'schema_audit_trend',
      status: input.schemaAuditTrend.status,
      summary:
        input.schemaAuditTrend.issues.length === 0
          ? 'No schema regressions detected.'
          : `${input.schemaAuditTrend.issues.length} schema trend issue(s).`,
    });
    for (const issue of input.schemaAuditTrend.issues) {
      issues.push({
        source: 'schema_audit_trend',
        severity: issue.severity,
        message: issue.message,
      });
    }
    if (input.schemaAuditTrend.status !== 'pass') {
      recommendedActions.push('Fix analytics schema regressions before broad release rollout.');
    }
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warning');
  const hasMissing = checks.some((c) => c.status === 'missing');
  const decision = hasError ? 'hold' : hasWarn || hasMissing ? 'ship_with_caution' : 'ship';
  const status: InstrumentationReleaseGateReport['status'] =
    decision === 'hold' ? 'fail' : decision === 'ship_with_caution' ? 'warn' : 'pass';

  return {
    generatedAt: now.toISOString(),
    decision,
    status,
    checks,
    issues,
    recommendedActions: [...new Set(recommendedActions)],
  };
}

