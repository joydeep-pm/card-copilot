/**
 * Device-intake runtime QA packet.
 * Assembles all evidence artifacts into a single operator-ready packet
 * for ICO-13/14/15/17/18/36 closure review.
 */

import type { DeviceIntakeLaneRuntimeBundle } from '@/analytics/deviceIntakeLaneRuntimeBundle';
import type { RuntimeQaArtifactHealth, RuntimeQaSmokeReport } from '@/qa/runtimeQaArtifacts';
import type { DeviceIntakeRuntimeSnapshot } from '@/analytics/deviceIntakeRuntimeSnapshot';
import { buildDeviceIntakePromotionEvidence, type DeviceIntakePromotionEvidence } from './promotionEvidence';
import { buildDeviceIntakePassFailMatrix, type DeviceIntakePassFailMatrix } from './passFailMatrix';

export interface DeviceIntakeRuntimeQaPacket {
  generatedAt: string;
  packetVersion: 1;
  device: {
    serial: string;
    appId: string;
    capturedAt: string;
  };
  smokeArtifactCount: number;
  artifactHealth: RuntimeQaArtifactHealth | null;
  runtimeSnapshot: DeviceIntakeRuntimeSnapshot | null;
  passFailMatrix: DeviceIntakePassFailMatrix;
  promotionEvidence: DeviceIntakePromotionEvidence;
  releaseGateStatus: string;
  qaEvidenceStatus: string;
  markdown: string;
}

function buildPacketMarkdown(packet: Omit<DeviceIntakeRuntimeQaPacket, 'markdown'>): string {
  const lines: string[] = [];
  lines.push('# Device Intake Runtime QA Packet');
  lines.push('');
  lines.push(`Generated: ${packet.generatedAt}`);
  lines.push(`Device: ${packet.device.serial} (${packet.device.appId})`);
  lines.push(`Captured: ${packet.device.capturedAt}`);
  lines.push('');

  lines.push('## Pass/Fail Matrix');
  lines.push('');
  lines.push('| ICO | Item | Verdict | Reason |');
  lines.push('|-----|------|---------|--------|');
  for (const row of packet.passFailMatrix.rows) {
    const badge = row.verdict === 'pass' ? 'PASS' : row.verdict === 'fail' ? 'FAIL' : row.verdict === 'warn' ? 'WARN' : 'SKIP';
    lines.push(`| ${row.id} | ${row.label} | ${badge} | ${row.reason} |`);
  }
  lines.push('');
  const s = packet.passFailMatrix.summary;
  lines.push(`**Summary**: ${s.pass} pass, ${s.fail} fail, ${s.warn} warn, ${s.skip} skip / ${s.total} total`);
  lines.push(`**Overall**: ${packet.passFailMatrix.overallVerdict.toUpperCase()}`);
  lines.push('');

  lines.push('## Promotion Evidence');
  lines.push('');
  lines.push(`- Promotion ready: ${packet.promotionEvidence.promotionReady ? 'YES' : 'NO'}`);
  lines.push(`- Promotable: ${packet.promotionEvidence.promotableIds.join(', ') || '(none)'}`);
  lines.push(`- Blocked: ${packet.promotionEvidence.blockedIds.join(', ') || '(none)'}`);
  lines.push(`- Release gate: ${packet.releaseGateStatus}`);
  lines.push(`- QA evidence: ${packet.qaEvidenceStatus}`);
  lines.push(`- Recommendation: ${packet.promotionEvidence.recommendation}`);
  lines.push('');

  lines.push('## Runtime Capabilities');
  lines.push('');
  if (packet.runtimeSnapshot) {
    const snap = packet.runtimeSnapshot;
    const bridges = [
      ['Voice Query', snap.voiceQuery],
      ['Share Intent', snap.shareIntent],
      ['Location', snap.locationSuggestions],
      ['SMS', snap.smsEventSource],
    ] as const;
    for (const [label, info] of bridges) {
      lines.push(`- **${label}**: provider=${info.provider}, available=${info.available}`);
    }
  } else {
    lines.push('- No runtime snapshot available.');
  }
  lines.push('');

  lines.push('## Artifact Health');
  lines.push('');
  if (packet.artifactHealth) {
    lines.push(`- Status: ${packet.artifactHealth.status}`);
    lines.push(`- Steps: ${packet.artifactHealth.stepsCaptured.join(', ')}`);
    lines.push(`- Issues: ${packet.artifactHealth.issues.length}`);
    lines.push(`- Runtime errors: ${packet.artifactHealth.runtimeErrorLines.length}`);
  } else {
    lines.push('- No artifact health available.');
  }

  return lines.join('\n');
}

export function buildDeviceIntakeRuntimeQaPacket(input: {
  smokeReport?: RuntimeQaSmokeReport | null;
  artifactHealth?: RuntimeQaArtifactHealth | null;
  runtimeSnapshot?: DeviceIntakeRuntimeSnapshot | null;
  runtimeBundle?: DeviceIntakeLaneRuntimeBundle | null;
  now?: Date;
}): DeviceIntakeRuntimeQaPacket {
  const now = input.now ?? new Date();

  const passFailMatrix = buildDeviceIntakePassFailMatrix({
    runtimeDiagnostics: input.runtimeBundle?.runtimeCapabilitySummary,
    releaseGate: input.runtimeBundle?.releaseGate,
    artifactHealth: input.artifactHealth,
    now,
  });

  const promotionEvidence = buildDeviceIntakePromotionEvidence({
    runtimeBundle: input.runtimeBundle,
    artifactHealth: input.artifactHealth,
    now,
  });

  const packetDraft = {
    generatedAt: now.toISOString(),
    packetVersion: 1 as const,
    device: {
      serial: input.smokeReport?.deviceSerial ?? 'unknown',
      appId: input.smokeReport?.appId ?? 'com.cardcopilot.app',
      capturedAt: input.smokeReport?.capturedAt ?? now.toISOString(),
    },
    smokeArtifactCount: input.smokeReport?.artifacts.length ?? 0,
    artifactHealth: input.artifactHealth ?? null,
    runtimeSnapshot: input.runtimeSnapshot ?? null,
    passFailMatrix,
    promotionEvidence,
    releaseGateStatus: input.runtimeBundle?.releaseGate.status ?? 'missing',
    qaEvidenceStatus: input.runtimeBundle?.runtimeQaEvidence.status ?? 'missing',
  };

  return {
    ...packetDraft,
    markdown: buildPacketMarkdown(packetDraft),
  };
}
