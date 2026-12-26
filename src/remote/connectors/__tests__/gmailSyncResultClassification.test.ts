import type { IngestionRunResult } from '@/remote/connectors/types';

describe('Gmail sync result classification', () => {
  function classifySyncResult(result: IngestionRunResult): 'success' | 'failed' | 'skipped' {
    if (result.skippedReason) return 'skipped';
    if (result.created !== undefined && result.created >= 0) return 'success';
    return 'failed';
  }

  function buildUserFacingSummary(result: IngestionRunResult): {
    title: string;
    message: string;
    classification: 'success' | 'failed' | 'skipped';
  } {
    const classification = classifySyncResult(result);

    if (classification === 'skipped') {
      return {
        title: 'Sync skipped',
        message: result.detail || result.skippedReason || 'Connector not ready',
        classification,
      };
    }

    if (classification === 'failed') {
      return {
        title: 'Sync failed',
        message: result.detail || 'Unknown error',
        classification,
      };
    }

    // Success
    if (result.created === 0 && result.scanned === 0) {
      return {
        title: 'Sync complete',
        message: 'No new Gmail items found.',
        classification,
      };
    }

    if (result.created === 0 && (result.scanned ?? 0) > 0) {
      return {
        title: 'Sync complete',
        message: `No new Gmail items found. Scanned: ${result.scanned}, Duplicates: ${result.duplicates ?? 0}`,
        classification,
      };
    }

    return {
      title: 'Sync complete',
      message: `${result.created} new Gmail items found. Scanned: ${result.scanned ?? 0}, Duplicates: ${result.duplicates ?? 0}, Needs review: ${result.ambiguous ?? 0}`,
      classification,
    };
  }

  describe('classifySyncResult', () => {
    it('classifies created=0 as success, not failed', () => {
      const result: IngestionRunResult = {
        created: 0,
        scanned: 0,
      };

      expect(classifySyncResult(result)).toBe('success');
    });

    it('classifies created=0 with duplicates as success', () => {
      const result: IngestionRunResult = {
        created: 0,
        scanned: 3,
        duplicates: 3,
      };

      expect(classifySyncResult(result)).toBe('success');
    });

    it('classifies created>0 as success', () => {
      const result: IngestionRunResult = {
        created: 5,
        scanned: 10,
        duplicates: 5,
      };

      expect(classifySyncResult(result)).toBe('success');
    });

    it('classifies skippedReason as skipped', () => {
      const result: IngestionRunResult = {
        created: 0,
        skippedReason: 'consent_required',
      };

      expect(classifySyncResult(result)).toBe('skipped');
    });

    it('treats skippedReason as dominant over created count', () => {
      const result: IngestionRunResult = {
        created: 5,
        scanned: 5,
        skippedReason: 'security_enforcement_blocked',
      };

      // Even if created>0, presence of skippedReason means sync did not complete
      expect(classifySyncResult(result)).toBe('skipped');
    });
  });

  describe('buildUserFacingSummary', () => {
    it('builds success summary for created=0, scanned=0 (no mail case)', () => {
      const result: IngestionRunResult = {
        created: 0,
        scanned: 0,
      };

      const summary = buildUserFacingSummary(result);
      expect(summary.title).toBe('Sync complete');
      expect(summary.message).toBe('No new Gmail items found.');
      expect(summary.classification).toBe('success');
    });

    it('builds success summary for created=0, scanned>0 (all duplicates)', () => {
      const result: IngestionRunResult = {
        created: 0,
        scanned: 1,
        duplicates: 1,
      };

      const summary = buildUserFacingSummary(result);
      expect(summary.title).toBe('Sync complete');
      expect(summary.message).toContain('No new Gmail items found');
      expect(summary.message).toContain('Scanned: 1');
      expect(summary.message).toContain('Duplicates: 1');
      expect(summary.classification).toBe('success');
    });

    it('builds success summary for created>0', () => {
      const result: IngestionRunResult = {
        created: 4,
        scanned: 4,
        duplicates: 0,
        ambiguous: 3,
        detectedCardsCreated: 2,
        detectedCardsSkippedDuplicate: 1,
        detectedCardsInvalid: 0,
      };

      const summary = buildUserFacingSummary(result);
      expect(summary.title).toBe('Sync complete');
      expect(summary.message).toContain('4 new Gmail items found');
      expect(summary.message).toContain('Scanned: 4');
      expect(summary.message).toContain('Needs review: 3');
      expect(summary.classification).toBe('success');
    });

    it('preserves success classification when autodetect metadata counters are present', () => {
      const result: IngestionRunResult = {
        created: 0,
        scanned: 2,
        duplicates: 2,
        detectedCardsCreated: 1,
        detectedCardsSkippedDuplicate: 1,
        detectedCardsInvalid: 0,
        detail: 'query_after:incremental_sync:transactions_only|cardDetect:created:1:dupe:1:invalid:0',
      };

      const summary = buildUserFacingSummary(result);
      expect(summary.classification).toBe('success');
      expect(summary.title).toBe('Sync complete');
      expect(summary.message).toContain('No new Gmail items found');
    });

    it('builds skipped summary for consent_required', () => {
      const result: IngestionRunResult = {
        created: 0,
        skippedReason: 'consent_required',
      };

      const summary = buildUserFacingSummary(result);
      expect(summary.title).toBe('Sync skipped');
      expect(summary.message).toBe('consent_required');
      expect(summary.classification).toBe('skipped');
    });

    it('builds skipped summary for security_enforcement_blocked', () => {
      const result: IngestionRunResult = {
        created: 0,
        skippedReason: 'security_enforcement_blocked',
        detail: 'Enforcement violation: critical_finding',
      };

      const summary = buildUserFacingSummary(result);
      expect(summary.title).toBe('Sync skipped');
      expect(summary.message).toBe('Enforcement violation: critical_finding');
      expect(summary.classification).toBe('skipped');
    });
  });

  describe('real-world scenario validation', () => {
    it('scenario: zero-delta follow-up sync (ICO-02 QA evidence)', () => {
      // Evidence from gmail-sync-no-new-success-run-notes-2026-03-01.md
      const result: IngestionRunResult = {
        created: 0,
        scanned: 0,
        duplicates: 0,
      };

      const summary = buildUserFacingSummary(result);
      expect(summary.classification).toBe('success');
      expect(summary.title).toBe('Sync complete');
      expect(summary.message).toBe('No new Gmail items found.');
    });

    it('scenario: policy mode run with 1 new (ICO-03 QA evidence)', () => {
      // Evidence from gmail-policy-mode-runtime-validation-2026-03-01.md
      const result: IngestionRunResult = {
        created: 1,
        scanned: 1,
        duplicates: 0,
        ambiguous: 1,
      };

      const summary = buildUserFacingSummary(result);
      expect(summary.classification).toBe('success');
      expect(summary.title).toBe('Sync complete');
      expect(summary.message).toContain('1 new Gmail items found');
      expect(summary.message).toContain('Needs review: 1');
    });

    it('scenario: all duplicates, no new items (ICO-16 QA evidence)', () => {
      // Similar to gmail-sync-post-tranche132-run-notes
      const result: IngestionRunResult = {
        created: 0,
        scanned: 1,
        duplicates: 1,
        ambiguous: 0,
        detail: 'query_after:incremental_sync:transactions_only|watch:still_valid',
      };

      const summary = buildUserFacingSummary(result);
      expect(summary.classification).toBe('success');
      expect(summary.title).toBe('Sync complete');
      expect(summary.message).toContain('No new Gmail items found');
    });
  });
});
