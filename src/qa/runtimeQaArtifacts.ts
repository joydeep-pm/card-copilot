export interface RuntimeQaSmokeReport {
  appId: string;
  deviceSerial: string;
  outDir: string;
  capturedAt: string;
  artifacts: string[];
}

export interface RuntimeQaArtifactInputs {
  report: RuntimeQaSmokeReport;
  focusFiles?: Record<string, string>;
  logcatErrorsText?: string;
}

export interface RuntimeQaArtifactIssue {
  key: string;
  severity: 'warning' | 'error';
  message: string;
}

export interface RuntimeQaArtifactHealth {
  appId: string;
  capturedAt: string;
  stepsCaptured: string[];
  focusedAppMismatches: string[];
  runtimeErrorLines: string[];
  missingExpectedArtifacts: string[];
  issues: RuntimeQaArtifactIssue[];
  status: 'pass' | 'warn' | 'fail';
}

const EXPECTED_BASE_STEPS = ['01-home'];

function baseStepNames(artifacts: string[]): string[] {
  const names = new Set<string>();
  for (const name of artifacts) {
    const match = name.match(/^(\d{2}-[a-z-]+)\./);
    if (match) names.add(match[1]);
  }
  return [...names].sort();
}

function parseFocusedApp(text: string): string | null {
  const line = text
    .split('\n')
    .find((row) => row.includes('mCurrentFocus') || row.includes('mFocusedApp'));
  if (!line) return null;
  const pkgMatch = line.match(/([a-zA-Z0-9_.]+)\/[a-zA-Z0-9_.$]+/);
  return pkgMatch ? pkgMatch[1] : null;
}

function extractRuntimeErrors(logcatText: string): string[] {
  return logcatText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => /AndroidRuntime|ReactNativeJS|FATAL EXCEPTION|ERROR/i.test(line))
    .slice(0, 20);
}

export function buildRuntimeQaArtifactHealth(input: RuntimeQaArtifactInputs): RuntimeQaArtifactHealth {
  const { report, focusFiles = {}, logcatErrorsText = '' } = input;
  const steps = baseStepNames(report.artifacts);
  const missingExpectedArtifacts = EXPECTED_BASE_STEPS.filter((step) => !steps.includes(step));
  const focusedAppMismatches: string[] = [];
  const issues: RuntimeQaArtifactIssue[] = [];

  for (const [filename, contents] of Object.entries(focusFiles)) {
    const focusedApp = parseFocusedApp(contents);
    if (!focusedApp) continue;
    if (focusedApp !== report.appId) {
      focusedAppMismatches.push(`${filename}:${focusedApp}`);
    }
  }

  const runtimeErrorLines = extractRuntimeErrors(logcatErrorsText);

  if (missingExpectedArtifacts.length > 0) {
    issues.push({
      key: 'missing_base_step',
      severity: 'error',
      message: `Missing required capture steps: ${missingExpectedArtifacts.join(', ')}`,
    });
  }

  if (focusedAppMismatches.length > 0) {
    issues.push({
      key: 'focus_drift',
      severity: 'warning',
      message: `Captured focus drifted from target app in ${focusedAppMismatches.length} file(s).`,
    });
  }

  if (runtimeErrorLines.length > 0) {
    issues.push({
      key: 'runtime_errors_present',
      severity: 'error',
      message: `Runtime error log lines detected (${runtimeErrorLines.length}).`,
    });
  }

  const status =
    issues.some((issue) => issue.severity === 'error')
      ? 'fail'
      : issues.length > 0
        ? 'warn'
        : 'pass';

  return {
    appId: report.appId,
    capturedAt: report.capturedAt,
    stepsCaptured: steps,
    focusedAppMismatches,
    runtimeErrorLines,
    missingExpectedArtifacts,
    issues,
    status,
  };
}

