import { buildRuntimeQaEvidenceCompletenessReport } from '@/qa/runtimeQaEvidenceCompleteness';

describe('qa/runtimeQaEvidenceCompleteness', () => {
  it('passes with complete evidence package', () => {
    const report = buildRuntimeQaEvidenceCompletenessReport({
      smokeReport: {
        appId: 'com.cardcopilot.app',
        deviceSerial: 'abc123',
        outDir: '/tmp/run',
        capturedAt: new Date().toISOString(),
        artifacts: ['01-home.png', '01-home-focus.txt'],
      },
      artifactHealth: {
        appId: 'com.cardcopilot.app',
        capturedAt: new Date().toISOString(),
        stepsCaptured: ['01-home'],
        focusedAppMismatches: [],
        runtimeErrorLines: [],
        missingExpectedArtifacts: [],
        issues: [],
        status: 'pass',
      },
      observabilityDigest: {
        generatedAt: Date.now(),
        observability: {} as never,
        runtimeQa: { status: 'pass', stepsCaptured: 1, focusDriftCount: 0, runtimeErrorLineCount: 0, missingArtifactCount: 0, issueCounts: { error: 0, warning: 0 } },
        combinedStatus: 'pass',
        recommendedActions: [],
      },
    });
    expect(report.status).toBe('pass');
  });

  it('fails when required step is missing and report is absent', () => {
    const report = buildRuntimeQaEvidenceCompletenessReport({
      artifactHealth: {
        appId: 'com.cardcopilot.app',
        capturedAt: new Date().toISOString(),
        stepsCaptured: [],
        focusedAppMismatches: [],
        runtimeErrorLines: [],
        missingExpectedArtifacts: ['01-home'],
        issues: [],
        status: 'warn',
      },
      requiredSteps: ['01-home'],
    });
    expect(report.status).toBe('fail');
    expect(report.recommendedActions.join(' ')).toContain('Generate runtime QA smoke report');
  });
});
