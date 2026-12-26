import { buildSmsIngestionOpsHealthReport } from '@/remote/connectors/smsIngestionOpsHealth';
import type { IngestionConnectorStatus, IngestionRunResult } from '@/remote/connectors/types';

function status(overrides?: Partial<IngestionConnectorStatus>): IngestionConnectorStatus {
  return {
    provider: 'sms',
    mode: 'local',
    consentGranted: true,
    connected: true,
    lastSyncAt: Date.now(),
    ...overrides,
  };
}

function run(overrides?: Partial<IngestionRunResult>): IngestionRunResult {
  return {
    created: 3,
    scanned: 5,
    duplicates: 1,
    ambiguous: 1,
    failed: 0,
    detail: 'sms_mode:auto',
    ...overrides,
  };
}

describe('remote/connectors/smsIngestionOpsHealth', () => {
  it('returns pass for healthy auto sms ingestion', () => {
    const report = buildSmsIngestionOpsHealthReport({ connectorStatus: status(), latestRun: run() });
    expect(report.status).toBe('pass');
    expect(report.decision).toBe('run');
    expect(report.mode).toBe('auto');
  });

  it('blocks when permission is required', () => {
    const report = buildSmsIngestionOpsHealthReport({
      connectorStatus: status({ connected: false, issue: 'permission_required', consentGranted: true }),
      latestRun: run({ skippedReason: 'permission_required', detail: 'sms_mode:verified' }),
    });
    expect(report.status).toBe('fail');
    expect(report.decision).toBe('blocked');
    expect(report.permissionIssue).toBe(true);
  });
});

