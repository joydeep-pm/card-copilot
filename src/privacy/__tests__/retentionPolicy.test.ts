import { buildRetentionPurgePlan } from '@/privacy/retentionPolicy';

describe('privacy/retentionPolicy', () => {
  it('plans keep/redact/delete actions by dataset and age', () => {
    const now = new Date('2026-02-24T00:00:00.000Z');
    const plan = buildRetentionPurgePlan(
      [
        {
          id: 1,
          dataset: 'ingestion_events',
          createdAt: '2026-02-20T00:00:00.000Z',
          hasRawPayload: true,
        },
        {
          id: 2,
          dataset: 'ingestion_events',
          createdAt: '2025-12-01T00:00:00.000Z',
          hasRawPayload: true,
        },
        {
          id: 3,
          dataset: 'ingestion_events',
          createdAt: '2024-12-01T00:00:00.000Z',
          hasRawPayload: false,
        },
        {
          id: 4,
          dataset: 'consent_audit_events',
          createdAt: '2024-01-01T00:00:00.000Z',
          legalHold: true,
        },
      ],
      { now }
    );

    expect(plan.totals.total).toBe(4);
    expect(plan.totals.redact).toBe(1);
    expect(plan.totals.delete).toBe(1);
    expect(plan.byDataset.ingestion_events.delete).toBe(1);
    expect(plan.actions[0].action).toBe('delete');
    expect(plan.actions[0].id).toBe('3');
  });
});

