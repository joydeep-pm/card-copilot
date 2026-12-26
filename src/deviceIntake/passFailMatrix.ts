/**
 * Device-intake ICO pass/fail matrix.
 * Produces a per-ICO-item verdict table consumed by the runtime QA packet
 * and the promotion evidence generator.
 */

import type { DeviceIntakeRuntimeCapabilitySummary } from '@/analytics/deviceIntakeLaneRuntimeBundle';
import type { DeviceIntakeReleaseGateReport } from '@/analytics/deviceIntakeReleaseGate';
import type { RuntimeQaArtifactHealth } from '@/qa/runtimeQaArtifacts';

export type PassFailVerdict = 'pass' | 'fail' | 'warn' | 'skip';

export interface PassFailMatrixRow {
  id: string;
  label: string;
  verdict: PassFailVerdict;
  reason: string;
}

export interface DeviceIntakePassFailMatrix {
  generatedAt: string;
  rows: PassFailMatrixRow[];
  summary: {
    pass: number;
    fail: number;
    warn: number;
    skip: number;
    total: number;
  };
  overallVerdict: PassFailVerdict;
}

export function buildDeviceIntakePassFailMatrix(input: {
  runtimeDiagnostics?: DeviceIntakeRuntimeCapabilitySummary | null;
  releaseGate?: DeviceIntakeReleaseGateReport | null;
  artifactHealth?: RuntimeQaArtifactHealth | null;
  now?: Date;
}): DeviceIntakePassFailMatrix {
  const now = input.now ?? new Date();
  const diag = input.runtimeDiagnostics;
  const rows: PassFailMatrixRow[] = [];

  // ICO-13: Voice Query
  {
    const provider = diag?.providers.voiceQuery;
    const perm = diag?.permissionRequests.voiceQuery;
    const caps = diag?.capabilityDetails.voiceQuery;
    let verdict: PassFailVerdict = 'skip';
    let reason = 'No runtime diagnostics available.';
    if (provider) {
      if (!provider.available) {
        verdict = 'fail';
        reason = `Voice provider '${provider.provider}' is not available.`;
      } else if (perm?.granted === false && perm?.supported === false) {
        verdict = 'fail';
        reason = 'Microphone permission denied and no request path available.';
      } else if (perm?.granted === false) {
        verdict = 'warn';
        reason = 'Microphone permission not yet granted; request path available via ' + (perm?.mechanism ?? 'unknown') + '.';
      } else if (caps?.recognizerAvailable === false) {
        verdict = 'fail';
        reason = 'Speech recognizer not available on device.';
      } else {
        verdict = 'pass';
        reason = `Voice query ready: provider=${provider.provider}, recognizer=${caps?.recognizerAvailable ? 'yes' : 'unknown'}.`;
      }
    }
    rows.push({ id: 'ICO-13', label: 'Voice Query Runtime', verdict, reason });
  }

  // ICO-14: Share Intent
  {
    const provider = diag?.providers.shareIntent;
    const caps = diag?.capabilityDetails.shareIntent;
    let verdict: PassFailVerdict = 'skip';
    let reason = 'No runtime diagnostics available.';
    if (provider) {
      if (!provider.available) {
        verdict = 'fail';
        reason = `Share intent provider '${provider.provider}' is not available.`;
      } else {
        const missingCaps: string[] = [];
        if (!caps?.supportsSendMultiple) missingCaps.push('SEND_MULTIPLE');
        if (!caps?.supportsProcessText) missingCaps.push('PROCESS_TEXT');
        if (!caps?.supportsClipData) missingCaps.push('ClipData');
        if (missingCaps.length > 0) {
          verdict = 'warn';
          reason = `Share intent available but missing: ${missingCaps.join(', ')}.`;
        } else {
          verdict = 'pass';
          reason = 'Share intent fully capable: SEND, SEND_MULTIPLE, PROCESS_TEXT, ClipData.';
        }
      }
    }
    rows.push({ id: 'ICO-14', label: 'Share Intent Runtime', verdict, reason });
  }

  // ICO-15: Location Suggestions
  {
    const provider = diag?.providers.locationSuggestions;
    const perm = diag?.permissionRequests.locationSuggestions;
    const caps = diag?.capabilityDetails.locationSuggestions;
    let verdict: PassFailVerdict = 'skip';
    let reason = 'No runtime diagnostics available.';
    if (provider) {
      if (!provider.available) {
        verdict = 'fail';
        reason = `Location provider '${provider.provider}' is not available.`;
      } else if (perm?.granted === false && perm?.supported === false) {
        verdict = 'fail';
        reason = 'Location permission denied and no request path available.';
      } else if (perm?.granted === false) {
        verdict = 'warn';
        reason = 'Location permission not yet granted; request path available via ' + (perm?.mechanism ?? 'unknown') + '.';
      } else {
        const providers = [
          caps?.gpsProviderEnabled && 'GPS',
          caps?.networkProviderEnabled && 'Network',
          caps?.passiveProviderEnabled && 'Passive',
        ].filter(Boolean);
        verdict = 'pass';
        reason = `Location ready: providers=[${providers.join(',')}], manager=${caps?.locationManagerAvailable ? 'yes' : 'no'}.`;
      }
    }
    rows.push({ id: 'ICO-15', label: 'Location Suggestions Runtime', verdict, reason });
  }

  // ICO-17: SMS Ingestion
  {
    const provider = diag?.providers.smsEventSource;
    const perm = diag?.permissionRequests.smsEventSource;
    const caps = diag?.capabilityDetails.smsEventSource;
    let verdict: PassFailVerdict = 'skip';
    let reason = 'No runtime diagnostics available.';
    if (provider) {
      if (!provider.available) {
        verdict = 'fail';
        reason = `SMS provider '${provider.provider}' is not available.`;
      } else if (perm?.granted === false && perm?.supported === false) {
        verdict = 'fail';
        reason = 'SMS permission denied and no request path available.';
      } else if (!caps?.receiverRegistered) {
        verdict = 'warn';
        reason = 'SMS native bridge detected but broadcast receiver not registered on device.';
      } else if (perm?.granted === false) {
        verdict = 'warn';
        reason = 'SMS permission not yet granted; request path available.';
      } else {
        verdict = 'pass';
        reason = `SMS ingestion ready: receiver=${caps?.receiverRegistered ? 'registered' : 'no'}, backlog=${caps?.capturedBacklogCount ?? 0}.`;
      }
    }
    rows.push({ id: 'ICO-17', label: 'SMS Ingestion Runtime', verdict, reason });
  }

  // ICO-18: SMS Mode Tiering
  {
    const provider = diag?.providers.smsEventSource;
    const caps = diag?.capabilityDetails.smsEventSource;
    let verdict: PassFailVerdict = 'skip';
    let reason = 'No runtime diagnostics available.';
    if (provider) {
      if (!provider.available) {
        verdict = 'fail';
        reason = 'SMS provider unavailable; mode tiering cannot function.';
      } else if (!caps?.nativeBridgeDetected) {
        verdict = 'warn';
        reason = 'SMS native bridge not detected; mode tiering will fall back to manual.';
      } else {
        verdict = 'pass';
        reason = 'SMS mode tiering ready: native bridge detected, receiver capture supported.';
      }
    }
    rows.push({ id: 'ICO-18', label: 'SMS Mode Tiering', verdict, reason });
  }

  // ICO-36: QA Automation
  {
    const ah = input.artifactHealth;
    let verdict: PassFailVerdict = 'skip';
    let reason = 'No artifact health report available.';
    if (ah) {
      if (ah.status === 'pass') {
        verdict = 'pass';
        reason = `QA automation: ${ah.stepsCaptured.length} steps captured, no issues.`;
      } else if (ah.status === 'warn') {
        verdict = 'warn';
        reason = `QA automation: ${ah.stepsCaptured.length} steps captured, ${ah.issues.length} warning(s).`;
      } else {
        verdict = 'fail';
        reason = `QA automation: ${ah.issues.filter((i) => i.severity === 'error').length} error(s), ${ah.runtimeErrorLines.length} runtime error lines.`;
      }
    }
    rows.push({ id: 'ICO-36', label: 'QA Automation Pipeline', verdict, reason });
  }

  const summary = {
    pass: rows.filter((r) => r.verdict === 'pass').length,
    fail: rows.filter((r) => r.verdict === 'fail').length,
    warn: rows.filter((r) => r.verdict === 'warn').length,
    skip: rows.filter((r) => r.verdict === 'skip').length,
    total: rows.length,
  };

  const overallVerdict: PassFailVerdict =
    summary.fail > 0 ? 'fail' : summary.warn > 0 ? 'warn' : summary.skip === summary.total ? 'skip' : 'pass';

  return { generatedAt: now.toISOString(), rows, summary, overallVerdict };
}
