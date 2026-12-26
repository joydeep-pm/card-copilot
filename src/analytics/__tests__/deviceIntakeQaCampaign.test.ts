import { buildDeviceIntakeQaCampaign } from '@/analytics/deviceIntakeQaCampaign';

describe('buildDeviceIntakeQaCampaign', () => {
  it('adds flow-specific evidence requirements for required device flows', () => {
    const report = buildDeviceIntakeQaCampaign({
      qaPlan: {
        priority: 'high',
        flows: [
          { key: 'sms', required: true, reason: 'sms' },
          { key: 'share', required: true, reason: 'share' },
          { key: 'voice', required: false, reason: 'voice' },
          { key: 'location', required: true, reason: 'location' },
        ],
        requiredArtifacts: ['runtime-smoke-report.json'],
        actionItems: ['Run QA'],
        generatedAt: '',
      },
      gate: {
        decision: 'ship_limited',
        status: 'warn',
        checks: { deviceIntakeProgram: 'warn', runtimeQaEvidence: 'warn', runtimeQaReleaseGate: 'warn' },
        issues: [],
        recommendedActions: ['Review warnings'],
        generatedAt: '',
      },
    } as any);
    expect(report.requiredFlows.length).toBe(3);
    expect(report.evidenceChecklist).toContain('sms-mode-matrix:manual,verified,auto');
    expect(report.evidenceChecklist).toContain('share-targets:messages,email/browser');
  });

  it('adds permission capability diagnostics when device-intake program reports gaps', () => {
    const report = buildDeviceIntakeQaCampaign({
      qaPlan: {
        priority: 'high',
        flows: [{ key: 'sms', required: true, reason: 'sms auto' }],
        requiredArtifacts: [],
        actionItems: [],
        generatedAt: '',
      },
      gate: {
        decision: 'hold',
        status: 'fail',
        checks: { deviceIntakeProgram: 'fail', runtimeQaEvidence: 'warn', runtimeQaReleaseGate: 'warn' },
        issues: [],
        recommendedActions: [],
        generatedAt: '',
      },
      deviceIntakeProgram: {
        generatedAt: '',
        status: 'fail',
        decision: 'hold',
        checks: { voiceQuery: 'pass', shareIntent: 'pass', locationSuggestions: 'pass', smsIngestion: 'fail' },
        runtimeBridges: { voiceQuery: 'pass', shareIntent: 'pass', locationSuggestions: 'pass', smsEventSource: 'pass' },
        permissionRequestSupport: {
          voiceQuery: 'pass',
          locationSuggestions: 'pass',
          smsEventSource: 'warn',
          gapCount: 1,
        },
        smsCaptureSupport: {
          receiverCaptureSupported: 'pass',
          receiverRegistered: 'warn',
          backlogHealthy: 'warn',
          gapCount: 2,
        },
        shareCaptureSupport: {
          sendMultiple: 'warn',
          processText: 'pass',
          clipData: 'pass',
          subjectFallback: 'warn',
          gapCount: 2,
        },
        voiceCaptureSupport: {
          recognizerAvailable: 'warn',
          recognizerIntentAvailable: 'warn',
          supportsRecognizerAvailabilityCheck: 'pass',
          gapCount: 2,
        },
        locationProviderSupport: {
          locationManagerAvailable: 'pass',
          gpsProviderEnabled: 'warn',
          networkProviderEnabled: 'warn',
          passiveProviderEnabled: 'warn',
          supportsProviderStatusCheck: 'pass',
          gapCount: 1,
        },
        issues: [],
        recommendedActions: [],
      },
    } as any);

    expect(report.blockers).toContain('Permission request capability gaps detected (1).');
    expect(report.blockers).toContain('SMS runtime capture capability gaps detected (2).');
    expect(report.blockers).toContain('Share-intent native capture capability gaps detected (2).');
    expect(report.blockers).toContain('Voice runtime capability gaps detected (2).');
    expect(report.blockers).toContain('Location runtime capability gaps detected (1).');
    expect(report.evidenceChecklist).toContain('permission-request-capability-matrix');
    expect(report.evidenceChecklist).toContain('sms-capture-capability-matrix');
    expect(report.evidenceChecklist).toContain('share-capture-capability-matrix');
    expect(report.evidenceChecklist).toContain('voice-capture-capability-matrix');
    expect(report.evidenceChecklist).toContain('location-provider-capability-matrix');
    expect(report.actionItems.some((item) => item.includes('permission request capability gaps'))).toBe(true);
    expect(report.actionItems.some((item) => item.includes('SMS runtime capture capability gaps'))).toBe(true);
    expect(report.actionItems.some((item) => item.includes('share-intent native capture capability gaps'))).toBe(true);
    expect(report.actionItems.some((item) => item.includes('voice runtime capability gaps'))).toBe(true);
    expect(report.actionItems.some((item) => item.includes('location runtime capability gaps'))).toBe(true);
  });
});
