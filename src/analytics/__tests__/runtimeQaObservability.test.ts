import type { AnalyticsEvent } from '@/analytics/events';
import { buildRuntimeQaObservabilityDigestFromArtifacts } from '@/analytics/runtimeQaObservability';

function event(name: AnalyticsEvent['name'], timestamp: number, payload: Record<string, unknown> = {}): AnalyticsEvent {
  return { name, timestamp, payload };
}

describe('analytics/runtimeQaObservability', () => {
  it('combines runtime QA artifact health with observability digest', () => {
    const digest = buildRuntimeQaObservabilityDigestFromArtifacts({
      now: new Date('2026-02-24T13:00:00.000Z'),
      events: [
        event('consent_viewed', Date.parse('2026-02-24T12:45:00.000Z')),
        event('recommendation_requested', Date.parse('2026-02-24T12:50:00.000Z')),
      ],
      runtimeQaArtifacts: {
        report: {
          appId: 'com.cardcopilot.app',
          deviceSerial: 'SERIAL',
          outDir: '/tmp/runtime-qa',
          capturedAt: '2026-02-24T12:55:00.000Z',
          artifacts: ['01-home.png', '01-home.focus.txt', '01-home.ui.xml'],
        },
        focusFiles: {
          '01-home.focus.txt': 'mCurrentFocus=Window{123 u0 com.cardcopilot.app/com.cardcopilot.app.MainActivity}',
        },
        logcatErrorsText: '',
      },
    });

    expect(digest.combinedStatus).toBe('pass');
    expect(digest.runtimeQa.stepsCaptured).toBe(1);
    expect(digest.runtimeQa.issueCounts.error).toBe(0);
    expect(digest.observability.coverage.coveredDomains).toContain('consent');
    expect(digest.observability.coverage.coveredDomains).toContain('recommendation');
  });

  it('surfaces focus drift and runtime errors as actionable failures', () => {
    const digest = buildRuntimeQaObservabilityDigestFromArtifacts({
      events: [
        event('runtime_error', Date.parse('2026-02-24T12:59:00.000Z'), {
          context: 'settings_render',
          errorCategory: 'ui_render',
          errorSeverity: 'error',
          errorFingerprint: 'fp-1',
        }),
      ],
      runtimeQaArtifacts: {
        report: {
          appId: 'com.cardcopilot.app',
          deviceSerial: 'SERIAL',
          outDir: '/tmp/runtime-qa',
          capturedAt: '2026-02-24T13:00:00.000Z',
          artifacts: ['01-home.png'],
        },
        focusFiles: {
          '01-home.focus.txt': 'mCurrentFocus=Window{123 u0 com.android.launcher/com.android.launcher2.Launcher}',
        },
        logcatErrorsText: 'E AndroidRuntime: FATAL EXCEPTION: main',
      },
    });

    expect(digest.combinedStatus).toBe('fail');
    expect(digest.runtimeQa.focusDriftCount).toBe(1);
    expect(digest.runtimeQa.runtimeErrorLineCount).toBe(1);
    expect(digest.recommendedActions.join(' | ')).toMatch(/Stabilize app focus/);
    expect(digest.recommendedActions.join(' | ')).toMatch(/Inspect runtime error log lines/);
  });
});

