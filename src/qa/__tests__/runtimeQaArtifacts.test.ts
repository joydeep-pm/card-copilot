import { buildRuntimeQaArtifactHealth } from '@/qa/runtimeQaArtifacts';

describe('qa/runtimeQaArtifacts', () => {
  it('passes healthy report with focused app and no runtime errors', () => {
    const health = buildRuntimeQaArtifactHealth({
      report: {
        appId: 'com.cardcopilot.app',
        deviceSerial: 'abc',
        outDir: '/tmp/x',
        capturedAt: '2026-02-24T18:00:00Z',
        artifacts: ['01-home.png', '01-home-focus.txt', 'report.json'],
      },
      focusFiles: {
        '01-home-focus.txt': 'mCurrentFocus=Window{123 u0 com.cardcopilot.app/.MainActivity}',
      },
      logcatErrorsText: '',
    });

    expect(health.status).toBe('pass');
    expect(health.stepsCaptured).toContain('01-home');
    expect(health.issues).toHaveLength(0);
  });

  it('detects focus drift and runtime errors', () => {
    const health = buildRuntimeQaArtifactHealth({
      report: {
        appId: 'com.cardcopilot.app',
        deviceSerial: 'abc',
        outDir: '/tmp/x',
        capturedAt: '2026-02-24T18:00:00Z',
        artifacts: ['01-home.png', '01-home-focus.txt', 'logcat-errors.txt', 'report.json'],
      },
      focusFiles: {
        '01-home-focus.txt': 'mCurrentFocus=Window{123 u0 com.android.launcher3/.Launcher}',
      },
      logcatErrorsText: 'ReactNativeJS: ERROR Something bad\nAndroidRuntime: FATAL EXCEPTION',
    });

    expect(health.status).toBe('fail');
    expect(health.focusedAppMismatches[0]).toContain('com.android.launcher3');
    expect(health.runtimeErrorLines.length).toBeGreaterThan(0);
    expect(health.issues.map((i) => i.key)).toContain('focus_drift');
    expect(health.issues.map((i) => i.key)).toContain('runtime_errors_present');
  });
});

