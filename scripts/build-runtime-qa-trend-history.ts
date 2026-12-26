/**
 * Ingests previous OUT_DIR/validation artifacts into bounded trend-history
 * windows and writes:
 *   - runtime-qa-trend.json
 *   - observability-trend.json
 *   - security-posture-trend.json
 *   - runtime-qa-trend-summary.md
 *
 * Usage:
 *   npx tsx scripts/build-runtime-qa-trend-history.ts
 *
 * Env:
 *   OUT_DIR          — root output dir (default: /tmp/cardcopilot-runtime-qa)
 *   TREND_MAX_RUNS   — max snapshots to keep (default: 10)
 */

import fs from 'node:fs';
import path from 'node:path';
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
  type TrendHistoryWindow,
  type RuntimeQaTrendSnapshot,
  type ObservabilityTrendSnapshot,
  type SecurityPostureTrendSnapshotEntry,
} from '../src/qa/runtimeQaTrendHistory';
import type { RuntimeQaCiGateReport } from '../src/qa/runtimeQaCiGate';
import type { RuntimeQaObservabilityDigest } from '../src/analytics/runtimeQaObservability';
import type { SecurityPostureScorecard } from '../src/security/posture';

const OUT_DIR = process.env.OUT_DIR || '/tmp/cardcopilot-runtime-qa';
const TREND_MAX_RUNS = Number(process.env.TREND_MAX_RUNS) || 10;
const VALIDATION_DIR = path.join(OUT_DIR, 'validation');

// ---------------------------------------------------------------------------
// File helpers
// ---------------------------------------------------------------------------

function readJsonSafe<T>(filePath: string): T | null {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson(filePath: string, data: unknown): void {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n');
}

// ---------------------------------------------------------------------------
// Load or init history windows
// ---------------------------------------------------------------------------

function loadWindow<T>(filePath: string, maxSnapshots: number): TrendHistoryWindow<T> {
  const existing = readJsonSafe<TrendHistoryWindow<T>>(filePath);
  if (existing && Array.isArray(existing.snapshots)) {
    return { maxSnapshots, snapshots: existing.snapshots.slice(-(maxSnapshots - 1)) };
  }
  return emptyWindow<T>(maxSnapshots);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  fs.mkdirSync(VALIDATION_DIR, { recursive: true });

  const rqTrendPath = path.join(VALIDATION_DIR, 'runtime-qa-trend.json');
  const obsTrendPath = path.join(VALIDATION_DIR, 'observability-trend.json');
  const secTrendPath = path.join(VALIDATION_DIR, 'security-posture-trend.json');
  const mdPath = path.join(VALIDATION_DIR, 'runtime-qa-trend-summary.md');

  // Load existing history windows
  let rqWindow = loadWindow<RuntimeQaTrendSnapshot>(rqTrendPath, TREND_MAX_RUNS);
  let obsWindow = loadWindow<ObservabilityTrendSnapshot>(obsTrendPath, TREND_MAX_RUNS);
  let secWindow = loadWindow<SecurityPostureTrendSnapshotEntry>(secTrendPath, TREND_MAX_RUNS);

  // Ingest latest artifacts (if present)
  const gateReport = readJsonSafe<RuntimeQaCiGateReport>(
    path.join(VALIDATION_DIR, 'runtime-qa-ci-gate.json'),
  );
  if (gateReport) {
    rqWindow = appendSnapshot(rqWindow, runtimeQaSnapshotFromGateReport(gateReport));
    console.log(`Ingested runtime-qa-ci-gate.json (status: ${gateReport.status})`);
  } else {
    console.log('No runtime-qa-ci-gate.json found — skipping runtime QA snapshot.');
  }

  // Observability digest may live in different files depending on pipeline variant
  const obsDigest =
    readJsonSafe<RuntimeQaObservabilityDigest>(path.join(VALIDATION_DIR, 'observability-digest.json')) ??
    readJsonSafe<RuntimeQaObservabilityDigest>(path.join(VALIDATION_DIR, 'runtime-qa-observability-digest.json'));
  if (obsDigest) {
    obsWindow = appendSnapshot(obsWindow, observabilitySnapshotFromDigest(obsDigest));
    console.log(`Ingested observability digest (status: ${obsDigest.combinedStatus})`);
  } else {
    console.log('No observability digest found — skipping observability snapshot.');
  }

  const scorecard =
    readJsonSafe<SecurityPostureScorecard>(path.join(VALIDATION_DIR, 'security-posture-scorecard.json')) ??
    readJsonSafe<SecurityPostureScorecard>(path.join(VALIDATION_DIR, 'security-posture.json'));
  if (scorecard) {
    secWindow = appendSnapshot(secWindow, securityPostureSnapshotFromScorecard(scorecard));
    console.log(`Ingested security posture scorecard (score: ${scorecard.score})`);
  } else {
    console.log('No security posture scorecard found — skipping security posture snapshot.');
  }

  // Persist updated windows
  writeJson(rqTrendPath, rqWindow);
  writeJson(obsTrendPath, obsWindow);
  writeJson(secTrendPath, secWindow);
  console.log(`Wrote trend history (max ${TREND_MAX_RUNS} runs) to ${VALIDATION_DIR}/`);

  // Build trend reports and markdown summary
  const rqReport = buildRuntimeQaTrendReport(rqWindow);
  const obsReport = buildObservabilityTrendReport(obsWindow);
  const secReport = buildSecurityPostureHistoryTrendReport(secWindow);

  const md = buildTrendRegressionMarkdown({
    runtimeQa: rqReport,
    observability: obsReport,
    securityPosture: secReport,
  });
  fs.writeFileSync(mdPath, md);
  console.log(`Wrote: ${mdPath}`);

  // Print summary
  const allIssues = [...rqReport.issues, ...obsReport.issues, ...secReport.issues];
  if (allIssues.length === 0) {
    console.log('Trend summary: no regressions detected.');
  } else {
    console.log(`Trend summary: ${allIssues.length} issue(s) detected:`);
    for (const issue of allIssues) {
      console.log(`  [${issue.severity.toUpperCase()}] ${issue.message}`);
    }
  }
}

main();
