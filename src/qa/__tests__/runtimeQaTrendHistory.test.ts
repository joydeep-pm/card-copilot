import {
  emptyWindow,
  appendSnapshot,
  buildRuntimeQaTrendReport,
  buildObservabilityTrendReport,
  buildSecurityPostureHistoryTrendReport,
  buildTrendRegressionMarkdown,
  runtimeQaSnapshotFromGateReport,
  observabilitySnapshotFromDigest,
  securityPostureSnapshotFromScorecard,
  type RuntimeQaTrendSnapshot,
  type ObservabilityTrendSnapshot,
  type SecurityPostureTrendSnapshotEntry,
} from '@/qa/runtimeQaTrendHistory';
import type { RuntimeQaCiGateReport } from '@/qa/runtimeQaCiGate';
import type { RuntimeQaObservabilityDigest } from '@/analytics/runtimeQaObservability';
import type { SecurityPostureScorecard } from '@/security/posture';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mkGateReport(overrides: Partial<RuntimeQaCiGateReport>): RuntimeQaCiGateReport {
  return {
    generatedAt: '2026-03-01T00:00:00.000Z',
    status: 'pass',
    exitCode: 0,
    blockers: [],
    warnings: [],
    summary: 'Runtime QA CI gate passed.',
    ...overrides,
  };
}

function mkRuntimeQaSnapshot(overrides: Partial<RuntimeQaTrendSnapshot>): RuntimeQaTrendSnapshot {
  return {
    timestamp: '2026-03-01T00:00:00.000Z',
    status: 'pass',
    exitCode: 0,
    blockerCount: 0,
    warningCount: 0,
    blockers: [],
    warnings: [],
    ...overrides,
  };
}

function mkObsSnapshot(overrides: Partial<ObservabilityTrendSnapshot>): ObservabilityTrendSnapshot {
  return {
    timestamp: '2026-03-01T00:00:00.000Z',
    combinedStatus: 'pass',
    stepsCaptured: 5,
    runtimeErrorLineCount: 0,
    issueCounts: { error: 0, warning: 0 },
    ...overrides,
  };
}

function mkPostureSnapshot(overrides: Partial<SecurityPostureTrendSnapshotEntry>): SecurityPostureTrendSnapshotEntry {
  return {
    timestamp: '2026-03-01T00:00:00.000Z',
    score: 90,
    status: 'healthy',
    findingsCount: 0,
    criticalCount: 0,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Window management
// ---------------------------------------------------------------------------

describe('qa/runtimeQaTrendHistory — window', () => {
  it('creates an empty window with default max', () => {
    const w = emptyWindow<RuntimeQaTrendSnapshot>();
    expect(w.maxSnapshots).toBe(10);
    expect(w.snapshots).toHaveLength(0);
  });

  it('creates an empty window with custom max', () => {
    const w = emptyWindow<RuntimeQaTrendSnapshot>(5);
    expect(w.maxSnapshots).toBe(5);
  });

  it('appends a snapshot within bounds', () => {
    let w = emptyWindow<RuntimeQaTrendSnapshot>(3);
    w = appendSnapshot(w, mkRuntimeQaSnapshot({ timestamp: 't1' }));
    w = appendSnapshot(w, mkRuntimeQaSnapshot({ timestamp: 't2' }));
    expect(w.snapshots).toHaveLength(2);
  });

  it('trims oldest snapshots when exceeding max', () => {
    let w = emptyWindow<RuntimeQaTrendSnapshot>(2);
    w = appendSnapshot(w, mkRuntimeQaSnapshot({ timestamp: 't1' }));
    w = appendSnapshot(w, mkRuntimeQaSnapshot({ timestamp: 't2' }));
    w = appendSnapshot(w, mkRuntimeQaSnapshot({ timestamp: 't3' }));
    expect(w.snapshots).toHaveLength(2);
    expect(w.snapshots[0].timestamp).toBe('t2');
    expect(w.snapshots[1].timestamp).toBe('t3');
  });
});

// ---------------------------------------------------------------------------
// Snapshot builders
// ---------------------------------------------------------------------------

describe('qa/runtimeQaTrendHistory — snapshot builders', () => {
  it('builds runtime QA snapshot from gate report', () => {
    const report = mkGateReport({
      status: 'warn',
      exitCode: 0,
      blockers: [],
      warnings: ['artifact_health_warn'],
    });
    const snap = runtimeQaSnapshotFromGateReport(report);
    expect(snap.status).toBe('warn');
    expect(snap.warningCount).toBe(1);
    expect(snap.blockerCount).toBe(0);
  });

  it('builds observability snapshot from digest', () => {
    const digest: RuntimeQaObservabilityDigest = {
      generatedAt: Date.now(),
      observability: {} as any,
      runtimeQa: {
        status: 'warn',
        stepsCaptured: 3,
        focusDriftCount: 1,
        runtimeErrorLineCount: 2,
        missingArtifactCount: 0,
        issueCounts: { error: 1, warning: 1 },
      },
      combinedStatus: 'warn',
      recommendedActions: [],
    };
    const snap = observabilitySnapshotFromDigest(digest);
    expect(snap.combinedStatus).toBe('warn');
    expect(snap.runtimeErrorLineCount).toBe(2);
    expect(snap.issueCounts.error).toBe(1);
  });

  it('builds security posture snapshot from scorecard', () => {
    const scorecard: SecurityPostureScorecard = {
      generatedAt: '2026-03-01T00:00:00.000Z',
      score: 72,
      status: 'needs_attention',
      findings: [
        { key: 'a', severity: 'critical', title: 'a', rationale: 'a', remediation: 'a' },
        { key: 'b', severity: 'warning', title: 'b', rationale: 'b', remediation: 'b' },
      ],
    };
    const snap = securityPostureSnapshotFromScorecard(scorecard);
    expect(snap.score).toBe(72);
    expect(snap.criticalCount).toBe(1);
    expect(snap.findingsCount).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Runtime QA trend report
// ---------------------------------------------------------------------------

describe('qa/runtimeQaTrendHistory — runtime QA trend', () => {
  it('returns empty baseline for no snapshots', () => {
    const report = buildRuntimeQaTrendReport(emptyWindow<RuntimeQaTrendSnapshot>());
    expect(report.snapshots).toBe(0);
    expect(report.blockerDelta).toBeNull();
    expect(report.status).toBe('pass');
  });

  it('returns clean report for single snapshot (pass)', () => {
    const w = appendSnapshot(emptyWindow<RuntimeQaTrendSnapshot>(), mkRuntimeQaSnapshot({ status: 'pass' }));
    const report = buildRuntimeQaTrendReport(w);
    expect(report.snapshots).toBe(1);
    expect(report.blockerDelta).toBe(0);
    expect(report.issues).toHaveLength(0);
    expect(report.status).toBe('pass');
  });

  it('detects gate status regression from pass to fail', () => {
    let w = emptyWindow<RuntimeQaTrendSnapshot>();
    w = appendSnapshot(w, mkRuntimeQaSnapshot({ timestamp: 't1', status: 'pass', blockers: [] }));
    w = appendSnapshot(w, mkRuntimeQaSnapshot({
      timestamp: 't2',
      status: 'fail',
      exitCode: 1,
      blockerCount: 2,
      blockers: ['artifact_health_failed', 'runtime_qa_evidence_failed'],
    }));
    const report = buildRuntimeQaTrendReport(w);
    expect(report.status).toBe('fail');
    expect(report.newBlockers).toEqual(['artifact_health_failed', 'runtime_qa_evidence_failed']);
    expect(report.issues.map((i) => i.key)).toEqual(
      expect.arrayContaining(['gate_status_regression', 'new_blockers'])
    );
  });

  it('detects blocker count increase', () => {
    let w = emptyWindow<RuntimeQaTrendSnapshot>();
    w = appendSnapshot(w, mkRuntimeQaSnapshot({
      timestamp: 't1', status: 'fail', blockerCount: 1, blockers: ['a'],
    }));
    w = appendSnapshot(w, mkRuntimeQaSnapshot({
      timestamp: 't2', status: 'fail', blockerCount: 4, blockers: ['a', 'b', 'c', 'd'],
    }));
    const report = buildRuntimeQaTrendReport(w);
    expect(report.blockerDelta).toBe(3);
    expect(report.issues.some((i) => i.key === 'blocker_increase' && i.severity === 'error')).toBe(true);
  });

  it('does not flag regression when status improves', () => {
    let w = emptyWindow<RuntimeQaTrendSnapshot>();
    w = appendSnapshot(w, mkRuntimeQaSnapshot({ timestamp: 't1', status: 'fail', blockerCount: 2 }));
    w = appendSnapshot(w, mkRuntimeQaSnapshot({ timestamp: 't2', status: 'pass', blockerCount: 0 }));
    const report = buildRuntimeQaTrendReport(w);
    expect(report.issues.filter((i) => i.key === 'gate_status_regression')).toHaveLength(0);
    expect(report.status).toBe('pass');
  });
});

// ---------------------------------------------------------------------------
// Observability trend report
// ---------------------------------------------------------------------------

describe('qa/runtimeQaTrendHistory — observability trend', () => {
  it('returns empty baseline for no snapshots', () => {
    const report = buildObservabilityTrendReport(emptyWindow<ObservabilityTrendSnapshot>());
    expect(report.snapshots).toBe(0);
    expect(report.status).toBe('pass');
  });

  it('returns clean report for single passing snapshot', () => {
    const w = appendSnapshot(emptyWindow<ObservabilityTrendSnapshot>(), mkObsSnapshot({ combinedStatus: 'pass' }));
    const report = buildObservabilityTrendReport(w);
    expect(report.snapshots).toBe(1);
    expect(report.issues).toHaveLength(0);
  });

  it('detects observability status regression', () => {
    let w = emptyWindow<ObservabilityTrendSnapshot>();
    w = appendSnapshot(w, mkObsSnapshot({ timestamp: 't1', combinedStatus: 'pass', runtimeErrorLineCount: 0 }));
    w = appendSnapshot(w, mkObsSnapshot({ timestamp: 't2', combinedStatus: 'fail', runtimeErrorLineCount: 6 }));
    const report = buildObservabilityTrendReport(w);
    expect(report.status).toBe('fail');
    expect(report.issues.map((i) => i.key)).toEqual(
      expect.arrayContaining(['observability_status_regression', 'runtime_error_increase'])
    );
  });

  it('detects error issue count increase', () => {
    let w = emptyWindow<ObservabilityTrendSnapshot>();
    w = appendSnapshot(w, mkObsSnapshot({ timestamp: 't1', issueCounts: { error: 0, warning: 1 } }));
    w = appendSnapshot(w, mkObsSnapshot({ timestamp: 't2', issueCounts: { error: 2, warning: 1 } }));
    const report = buildObservabilityTrendReport(w);
    expect(report.errorCountDelta).toBe(2);
    expect(report.issues.some((i) => i.key === 'error_issue_increase')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Security posture trend report
// ---------------------------------------------------------------------------

describe('qa/runtimeQaTrendHistory — security posture trend', () => {
  it('returns empty baseline for no snapshots', () => {
    const report = buildSecurityPostureHistoryTrendReport(emptyWindow<SecurityPostureTrendSnapshotEntry>());
    expect(report.snapshots).toBe(0);
    expect(report.status).toBe('pass');
  });

  it('returns clean report for single healthy snapshot', () => {
    const w = appendSnapshot(emptyWindow<SecurityPostureTrendSnapshotEntry>(), mkPostureSnapshot({ score: 90, status: 'healthy' }));
    const report = buildSecurityPostureHistoryTrendReport(w);
    expect(report.snapshots).toBe(1);
    expect(report.issues).toHaveLength(0);
  });

  it('detects score regression', () => {
    let w = emptyWindow<SecurityPostureTrendSnapshotEntry>();
    w = appendSnapshot(w, mkPostureSnapshot({ timestamp: 't1', score: 90, status: 'healthy', criticalCount: 0 }));
    w = appendSnapshot(w, mkPostureSnapshot({ timestamp: 't2', score: 55, status: 'critical', criticalCount: 2 }));
    const report = buildSecurityPostureHistoryTrendReport(w);
    expect(report.status).toBe('fail');
    expect(report.scoreDelta).toBe(-35);
    expect(report.criticalDelta).toBe(2);
    expect(report.issues.map((i) => i.key)).toEqual(
      expect.arrayContaining(['posture_score_regression', 'critical_findings_increase', 'posture_status_regression'])
    );
  });

  it('does not flag when score improves', () => {
    let w = emptyWindow<SecurityPostureTrendSnapshotEntry>();
    w = appendSnapshot(w, mkPostureSnapshot({ timestamp: 't1', score: 60, status: 'needs_attention' }));
    w = appendSnapshot(w, mkPostureSnapshot({ timestamp: 't2', score: 92, status: 'healthy' }));
    const report = buildSecurityPostureHistoryTrendReport(w);
    expect(report.issues).toHaveLength(0);
    expect(report.status).toBe('pass');
  });
});

// ---------------------------------------------------------------------------
// Markdown summary
// ---------------------------------------------------------------------------

describe('qa/runtimeQaTrendHistory — markdown summary', () => {
  it('renders markdown with no regressions', () => {
    const md = buildTrendRegressionMarkdown({
      runtimeQa: buildRuntimeQaTrendReport(emptyWindow<RuntimeQaTrendSnapshot>()),
      observability: buildObservabilityTrendReport(emptyWindow<ObservabilityTrendSnapshot>()),
      securityPosture: buildSecurityPostureHistoryTrendReport(emptyWindow<SecurityPostureTrendSnapshotEntry>()),
      generatedAt: '2026-03-01T00:00:00.000Z',
    });
    expect(md).toContain('# Runtime QA Trend Summary');
    expect(md).toContain('No regressions detected.');
  });

  it('renders markdown with regressions', () => {
    let rw = emptyWindow<RuntimeQaTrendSnapshot>();
    rw = appendSnapshot(rw, mkRuntimeQaSnapshot({ timestamp: 't1', status: 'pass' }));
    rw = appendSnapshot(rw, mkRuntimeQaSnapshot({
      timestamp: 't2', status: 'fail', blockerCount: 1, blockers: ['new_blocker'],
    }));
    const md = buildTrendRegressionMarkdown({
      runtimeQa: buildRuntimeQaTrendReport(rw),
      observability: buildObservabilityTrendReport(emptyWindow<ObservabilityTrendSnapshot>()),
      securityPosture: buildSecurityPostureHistoryTrendReport(emptyWindow<SecurityPostureTrendSnapshotEntry>()),
      generatedAt: '2026-03-01T00:00:00.000Z',
    });
    expect(md).toContain('[ERROR]');
    expect(md).toContain('CI gate status regressed');
  });
});
