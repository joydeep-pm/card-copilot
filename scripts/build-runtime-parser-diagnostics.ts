/**
 * Builds a combined runtime + parser diagnostics packet for ICO operator reporting.
 *
 * Usage:
 *   npx tsx scripts/build-runtime-parser-diagnostics.ts
 *
 * Optional env:
 *   OUT_DIR=/tmp/cardcopilot-runtime-qa
 *   NOW_ISO=2026-02-28T00:00:00.000Z
 */

import fs from 'node:fs';
import path from 'node:path';
import { buildParserDiagnosticsPacket } from '../src/analytics/parserDiagnosticsPacket';
import type { DeviceIntakeLaneRuntimeBundle } from '../src/analytics/deviceIntakeLaneRuntimeBundle';
import type { ParserOpsReleaseGateReport } from '../src/remote/parsers/parserOpsReleaseGate';
import type { ParserPipelineQualityReport } from '../src/remote/parsers/parserPipelineQuality';
import type { ParserReplayBatchPlan } from '../src/remote/parsers/parserReplayBatches';
import type { RuleVerificationApplyLoopGateReport } from '../src/remote/parsers/ruleVerificationApplyLoopGate';
import type { ParserAdaptationWorkflowTrendReport } from '../src/remote/parsers/parserAdaptationWorkflowTrend';

const OUT_DIR = process.env.OUT_DIR || '/tmp/cardcopilot-runtime-qa';
const VALIDATION_DIR = path.join(OUT_DIR, 'validation');
const NOW_ISO = process.env.NOW_ISO || '2026-02-28T00:00:00.000Z';

function loadJsonIfExists<T>(filePath: string): T | null {
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw) as T;
}

function writeJson(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  console.log(`Wrote: ${filePath}`);
}

function writeText(filePath: string, value: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, value, 'utf8');
  console.log(`Wrote: ${filePath}`);
}

function buildSyntheticParserInputs(now: Date): {
  quality: ParserPipelineQualityReport;
  replayPlan: ParserReplayBatchPlan;
  applyLoopGate: RuleVerificationApplyLoopGateReport;
  adaptationTrend: ParserAdaptationWorkflowTrendReport;
} {
  return {
    quality: {
      totalEvents: 24,
      sources: {
        gmail: { total: 16, parsed: 12, ambiguous: 3, failed: 1 },
        sms: { total: 8, parsed: 5, ambiguous: 2, failed: 1 },
      },
      statuses: { parsed: 17, ambiguous: 5, failed: 2 },
      review: {
        reviewedEvents: 8,
        reviewCoveragePct: 33.3,
        accepted: 5,
        edited: 2,
        rejected: 1,
        rejectionRatePct: 12.5,
      },
      errorFingerprints: [{ fingerprint: 'merchant mismatch', count: 4 }],
      topAdaptationCandidates: [
        {
          key: 'swiggy:gmail:txn',
          merchantLabel: 'Swiggy',
          source: 'gmail',
          eventKind: 'transaction',
          suggestedWorkflowAction: 'improve_parser',
          score: 0.73,
        },
      ],
      metrics: {
        parseSuccessPct: 70.8,
        ambiguityRatePct: 20.8,
        failureRatePct: 8.3,
      },
      issues: [
        {
          key: 'high_ambiguity_rate',
          severity: 'warning',
          message: 'Parser ambiguity rate is elevated (20.8%).',
        },
      ],
      status: 'warn',
    },
    replayPlan: {
      status: 'ready',
      batches: [
        {
          bucket: 'hot_errors',
          priority: 100,
          title: 'Replay top error fingerprint',
          recommendedSampleSize: 20,
          rationale: 'Most frequent parse fingerprint: merchant mismatch.',
        },
      ],
      notes: [],
    },
    applyLoopGate: {
      generatedAt: now.toISOString(),
      status: 'warn',
      decision: 'review_first',
      checks: {
        inboxSummary: 'pass',
        activationPlan: 'warn',
      },
      issues: [
        {
          source: 'activation_plan',
          severity: 'warning',
          message: 'Low-confidence adaptation items deferred; review parser confidence thresholds.',
        },
      ],
      recommendedActions: ['Add human review for low-confidence adaptation items before promotion.'],
    },
    adaptationTrend: {
      snapshots: 2,
      baselineTimestamp: now.getTime() - 86_400_000,
      latestTimestamp: now.getTime(),
      baselineTotal: 8,
      latestTotal: 10,
      baselineHighPriority: 1,
      latestHighPriority: 3,
      highPriorityDelta: 2,
      baselineObserveOnlySharePct: 12.5,
      latestObserveOnlySharePct: 30,
      observeOnlyShareDeltaPct: 17.5,
      baselineAvgConfidence: 0.71,
      latestAvgConfidence: 0.67,
      avgConfidenceDelta: -0.04,
      issues: [],
      status: 'pass',
    },
  };
}

function buildParserOpsGateFromDiagnostics(now: Date, diagnostics: ReturnType<typeof buildParserDiagnosticsPacket>): ParserOpsReleaseGateReport {
  const status: ParserOpsReleaseGateReport['status'] =
    diagnostics.status === 'fail' ? 'fail' : diagnostics.status === 'pass' ? 'pass' : 'warn';
  const decision: ParserOpsReleaseGateReport['decision'] =
    status === 'fail' ? 'hold' : status === 'pass' ? 'advance' : 'advance_with_caution';

  const checks: ParserOpsReleaseGateReport['checks'] = {
    qualityTrend: diagnostics.checks.quality,
    replayExecution: diagnostics.checks.replayPlan,
    adaptationTrend: diagnostics.checks.adaptationTrend,
    activationExecutionAudit: diagnostics.checks.activationExecutionAudit,
  };

  const issues: ParserOpsReleaseGateReport['issues'] = diagnostics.issues.map((issue) => {
    if (issue.source === 'adaptation_trend') {
      return { source: 'adaptation_trend', severity: issue.severity, message: issue.message };
    }
    if (issue.source === 'replay') {
      return { source: 'replay_execution', severity: issue.severity, message: issue.message };
    }
    if (issue.source === 'activation_execution_audit') {
      return { source: 'activation_execution_audit', severity: issue.severity, message: issue.message };
    }
    return { source: 'quality_trend', severity: issue.severity, message: issue.message };
  });

  return {
    generatedAt: now.toISOString(),
    status,
    decision,
    checks,
    issues,
    recommendedActions: diagnostics.recommendedActions,
  };
}

async function main(): Promise<void> {
  const now = new Date(NOW_ISO);
  const runtimeBundlePath = path.join(VALIDATION_DIR, 'runtime-bundle.json');
  const qualityPath = path.join(VALIDATION_DIR, 'parser-pipeline-quality.json');
  const replayPath = path.join(VALIDATION_DIR, 'parser-replay-plan.json');
  const applyLoopPath = path.join(VALIDATION_DIR, 'parser-apply-loop-gate.json');
  const trendPath = path.join(VALIDATION_DIR, 'parser-adaptation-trend.json');

  const runtimeBundle = loadJsonIfExists<DeviceIntakeLaneRuntimeBundle>(runtimeBundlePath);
  const quality = loadJsonIfExists<ParserPipelineQualityReport>(qualityPath);
  const replayPlan = loadJsonIfExists<ParserReplayBatchPlan>(replayPath);
  const applyLoopGate = loadJsonIfExists<RuleVerificationApplyLoopGateReport>(applyLoopPath);
  const adaptationTrend = loadJsonIfExists<ParserAdaptationWorkflowTrendReport>(trendPath);
  const synthetic = buildSyntheticParserInputs(now);

  const parserDiagnostics = buildParserDiagnosticsPacket({
    quality: quality ?? synthetic.quality,
    replayPlan: replayPlan ?? synthetic.replayPlan,
    applyLoopGate: applyLoopGate ?? synthetic.applyLoopGate,
    adaptationTrend: adaptationTrend ?? synthetic.adaptationTrend,
    now,
  });
  const parserOpsGate = buildParserOpsGateFromDiagnostics(now, parserDiagnostics);

  writeJson(path.join(VALIDATION_DIR, 'parser-diagnostics-packet.json'), parserDiagnostics);
  writeJson(path.join(VALIDATION_DIR, 'runtime-parser-diagnostics.json'), {
    generatedAt: now,
    parserDiagnostics,
    parserOpsGate,
    deviceIntakeReleaseGate: runtimeBundle?.releaseGate,
  });

  console.log('\n=== Runtime + Parser Diagnostics Summary ===');
  console.log(`Generated at: ${now}`);
  console.log(`Parser diagnostics: ${parserDiagnostics.status} (${parserDiagnostics.decision})`);
  console.log(
    `Parser checks: quality=${parserDiagnostics.checks.quality}, replay=${parserDiagnostics.checks.replayPlan}, apply=${parserDiagnostics.checks.applyLoopGate}, trend=${parserDiagnostics.checks.adaptationTrend}`,
  );
  console.log(`Parser ops gate: ${parserOpsGate.status}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
