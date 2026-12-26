import { buildDeviceIntakePassFailMatrix } from '../passFailMatrix';
import type { DeviceIntakeRuntimeCapabilitySummary } from '@/analytics/deviceIntakeLaneRuntimeBundle';
import type { RuntimeQaArtifactHealth } from '@/qa/runtimeQaArtifacts';

function makeDiagnostics(overrides?: Partial<DeviceIntakeRuntimeCapabilitySummary>): DeviceIntakeRuntimeCapabilitySummary {
  return {
    generatedAt: '2026-02-27T00:00:00Z',
    providers: {
      voiceQuery: { provider: 'native_android', available: true },
      shareIntent: { provider: 'native_android', available: true },
      locationSuggestions: { provider: 'native_android', available: true },
      smsEventSource: { provider: 'native_android', available: true },
    },
    permissionRequests: {
      voiceQuery: { supported: true, mechanism: 'native_bridge', granted: true },
      locationSuggestions: { supported: true, mechanism: 'native_bridge', granted: true },
      smsEventSource: { supported: true, mechanism: 'native_bridge', granted: true },
    },
    capabilityGaps: {
      permissionRequestGapCount: 0, runtimeGapCount: 0,
      shareCaptureGapCount: 0, voiceCaptureGapCount: 0,
      locationProviderGapCount: 0, smsCaptureGapCount: 0,
    },
    capabilityDetails: {
      shareIntent: { supportsSendMultiple: true, supportsProcessText: true, supportsClipData: true, supportsSubjectFallback: true },
      voiceQuery: { recognizerAvailable: true, recognizerIntentAvailable: true, supportsRecognizerAvailabilityCheck: true },
      locationSuggestions: { locationManagerAvailable: true, gpsProviderEnabled: true, networkProviderEnabled: true, passiveProviderEnabled: true, supportsProviderStatusCheck: true },
      smsEventSource: { nativeBridgeDetected: true, receiverCaptureSupported: true, receiverRegistered: true, capturedBacklogCount: 0 },
    },
    ...overrides,
  };
}

function makeArtifactHealth(status: 'pass' | 'warn' | 'fail' = 'pass'): RuntimeQaArtifactHealth {
  return {
    appId: 'com.cardcopilot.app',
    capturedAt: '2026-02-27T00:00:00Z',
    stepsCaptured: ['01-home', '02-search', '03-cards'],
    focusedAppMismatches: [],
    runtimeErrorLines: status === 'fail' ? ['FATAL EXCEPTION: main'] : [],
    missingExpectedArtifacts: [],
    issues: status === 'fail' ? [{ key: 'runtime_errors_present', severity: 'error', message: 'Errors detected.' }] : [],
    status,
  };
}

describe('buildDeviceIntakePassFailMatrix', () => {
  it('returns all-pass when diagnostics are fully healthy', () => {
    const matrix = buildDeviceIntakePassFailMatrix({
      runtimeDiagnostics: makeDiagnostics(),
      artifactHealth: makeArtifactHealth('pass'),
    });
    expect(matrix.overallVerdict).toBe('pass');
    expect(matrix.summary.pass).toBe(6);
    expect(matrix.summary.fail).toBe(0);
  });

  it('returns skip when no diagnostics provided', () => {
    const matrix = buildDeviceIntakePassFailMatrix({});
    expect(matrix.overallVerdict).toBe('skip');
    expect(matrix.summary.skip).toBe(6);
  });

  it('warns on voice permission denied with available request path', () => {
    const diag = makeDiagnostics();
    diag.permissionRequests.voiceQuery.granted = false;
    const matrix = buildDeviceIntakePassFailMatrix({ runtimeDiagnostics: diag });
    const voice = matrix.rows.find((r) => r.id === 'ICO-13')!;
    expect(voice.verdict).toBe('warn');
    expect(voice.reason).toContain('not yet granted');
  });

  it('fails when voice provider unavailable', () => {
    const diag = makeDiagnostics();
    diag.providers.voiceQuery.available = false;
    const matrix = buildDeviceIntakePassFailMatrix({ runtimeDiagnostics: diag });
    const voice = matrix.rows.find((r) => r.id === 'ICO-13')!;
    expect(voice.verdict).toBe('fail');
  });

  it('warns on share intent missing capabilities', () => {
    const diag = makeDiagnostics();
    diag.capabilityDetails.shareIntent.supportsProcessText = false;
    const matrix = buildDeviceIntakePassFailMatrix({ runtimeDiagnostics: diag });
    const share = matrix.rows.find((r) => r.id === 'ICO-14')!;
    expect(share.verdict).toBe('warn');
    expect(share.reason).toContain('PROCESS_TEXT');
  });

  it('fails QA automation when artifact health has errors', () => {
    const matrix = buildDeviceIntakePassFailMatrix({
      runtimeDiagnostics: makeDiagnostics(),
      artifactHealth: makeArtifactHealth('fail'),
    });
    const qa = matrix.rows.find((r) => r.id === 'ICO-36')!;
    expect(qa.verdict).toBe('fail');
    expect(matrix.overallVerdict).toBe('fail');
  });

  it('warns SMS when receiver not registered', () => {
    const diag = makeDiagnostics();
    diag.capabilityDetails.smsEventSource.receiverRegistered = false;
    const matrix = buildDeviceIntakePassFailMatrix({ runtimeDiagnostics: diag });
    const sms = matrix.rows.find((r) => r.id === 'ICO-17')!;
    expect(sms.verdict).toBe('warn');
    expect(sms.reason).toContain('not registered');
  });
});
