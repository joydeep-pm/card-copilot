/**
 * Packages all runtime QA artifacts into one deterministic release bundle.
 *
 * Aggregates validation JSON files, the smoke report, and key screenshots
 * into a single summary with pass/warn/fail status, missing artifact list,
 * and paths to evidence.
 */

export interface RuntimeReleaseBundleArtifact {
  name: string;
  path: string;
  present: boolean;
}

export interface RuntimeReleaseBundleSection {
  key: string;
  title: string;
  status: 'pass' | 'warn' | 'fail' | 'missing';
  summary: string;
  artifactPath: string | null;
}

export interface RuntimeReleaseBundle {
  generatedAt: string;
  outDir: string;
  status: 'pass' | 'warn' | 'fail';
  sections: RuntimeReleaseBundleSection[];
  missingArtifacts: string[];
  artifacts: RuntimeReleaseBundleArtifact[];
  screenshots: string[];
}

// ---------------------------------------------------------------------------
// Known validation artifacts
// ---------------------------------------------------------------------------

export interface ValidationArtifactSpec {
  name: string;
  /** Path relative to OUT_DIR/validation/ */
  relativePath: string;
  required: boolean;
  title: string;
  /** Key for extracting status from the JSON content */
  statusKey: string;
}

export const KNOWN_VALIDATION_ARTIFACTS: ValidationArtifactSpec[] = [
  {
    name: 'runtime-qa-ci-gate',
    relativePath: 'validation/runtime-qa-ci-gate.json',
    required: true,
    title: 'Runtime QA CI Gate',
    statusKey: 'status',
  },
  {
    name: 'artifact-health',
    relativePath: 'validation/artifact-health.json',
    required: true,
    title: 'Artifact Health',
    statusKey: 'status',
  },
  {
    name: 'runtime-bundle',
    relativePath: 'validation/runtime-bundle.json',
    required: false,
    title: 'Device Intake Runtime Bundle',
    statusKey: 'capabilitySummary.status',
  },
  {
    name: 'ico-status-progress-packet',
    relativePath: 'validation/ico-status-progress-packet.json',
    required: false,
    title: 'ICO Status Progress Packet',
    statusKey: 'status',
  },
  {
    name: 'runtime-qa-trend',
    relativePath: 'validation/runtime-qa-trend.json',
    required: false,
    title: 'Runtime QA Trend History',
    statusKey: '',
  },
  {
    name: 'observability-trend',
    relativePath: 'validation/observability-trend.json',
    required: false,
    title: 'Observability Trend History',
    statusKey: '',
  },
  {
    name: 'security-posture-trend',
    relativePath: 'validation/security-posture-trend.json',
    required: false,
    title: 'Security Posture Trend',
    statusKey: '',
  },
  {
    name: 'onboarding-regression',
    relativePath: 'validation/onboarding-regression.json',
    required: false,
    title: 'Onboarding Regression',
    statusKey: 'status',
  },
];

// ---------------------------------------------------------------------------
// Status helpers
// ---------------------------------------------------------------------------

function extractStatus(json: Record<string, unknown>, statusKey: string): string | null {
  if (!statusKey) return null;
  const parts = statusKey.split('.');
  let current: unknown = json;
  for (const part of parts) {
    if (current == null || typeof current !== 'object') return null;
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === 'string' ? current : null;
}

function toSectionStatus(rawStatus: string | null): RuntimeReleaseBundleSection['status'] {
  if (!rawStatus) return 'pass'; // no status key = informational
  if (rawStatus === 'pass' || rawStatus === 'healthy') return 'pass';
  if (rawStatus === 'warn' || rawStatus === 'ship_limited' || rawStatus === 'needs_attention') return 'warn';
  if (rawStatus === 'fail' || rawStatus === 'hold' || rawStatus === 'critical') return 'fail';
  return 'warn'; // unknown status → warn
}

function aggregateStatus(
  sections: RuntimeReleaseBundleSection[],
  missingRequired: string[],
): RuntimeReleaseBundle['status'] {
  if (missingRequired.length > 0) return 'fail';
  if (sections.some((s) => s.status === 'fail')) return 'fail';
  // 'missing' for optional artifacts does not escalate overall status
  if (sections.some((s) => s.status === 'warn')) return 'warn';
  return 'pass';
}

// ---------------------------------------------------------------------------
// Bundle builder
// ---------------------------------------------------------------------------

export interface RuntimeReleaseBundleInput {
  outDir: string;
  /** Map of relativePath → parsed JSON content (null if file missing) */
  artifactContents: Record<string, Record<string, unknown> | null>;
  /** List of screenshot filenames found in outDir (e.g. ['01-home.png']) */
  screenshots?: string[];
  now?: Date;
}

export function buildRuntimeReleaseBundle(input: RuntimeReleaseBundleInput): RuntimeReleaseBundle {
  const now = input.now ?? new Date();
  const sections: RuntimeReleaseBundleSection[] = [];
  const artifacts: RuntimeReleaseBundleArtifact[] = [];
  const missingArtifacts: string[] = [];
  const missingRequired: string[] = [];

  for (const spec of KNOWN_VALIDATION_ARTIFACTS) {
    const content = input.artifactContents[spec.relativePath] ?? null;
    const present = content !== null;
    const fullPath = `${input.outDir}/${spec.relativePath}`;

    artifacts.push({ name: spec.name, path: fullPath, present });

    if (!present) {
      missingArtifacts.push(spec.name);
      if (spec.required) missingRequired.push(spec.name);
      sections.push({
        key: spec.name,
        title: spec.title,
        status: spec.required ? 'fail' : 'missing',
        summary: spec.required
          ? `Required artifact missing: ${spec.name}`
          : `Optional artifact not found: ${spec.name}`,
        artifactPath: null,
      });
      continue;
    }

    const rawStatus = extractStatus(content, spec.statusKey);
    const sectionStatus = toSectionStatus(rawStatus);

    sections.push({
      key: spec.name,
      title: spec.title,
      status: sectionStatus,
      summary: rawStatus
        ? `${spec.title}: ${rawStatus}`
        : `${spec.title}: present (informational)`,
      artifactPath: fullPath,
    });
  }

  // Include smoke report.json as a top-level artifact
  const reportContent = input.artifactContents['report.json'] ?? null;
  artifacts.push({
    name: 'smoke-report',
    path: `${input.outDir}/report.json`,
    present: reportContent !== null,
  });
  if (!reportContent) {
    missingArtifacts.push('smoke-report');
  }

  const status = aggregateStatus(sections, missingRequired);
  const screenshots = input.screenshots ?? [];

  return {
    generatedAt: now.toISOString(),
    outDir: input.outDir,
    status,
    sections,
    missingArtifacts,
    artifacts,
    screenshots,
  };
}

// ---------------------------------------------------------------------------
// Markdown renderer
// ---------------------------------------------------------------------------

function statusBadge(status: string): string {
  if (status === 'pass') return 'PASS';
  if (status === 'warn') return 'WARN';
  if (status === 'fail') return 'FAIL';
  if (status === 'missing') return 'MISSING';
  return status.toUpperCase();
}

export function renderReleaseBundleMarkdown(bundle: RuntimeReleaseBundle): string {
  const lines: string[] = [
    `# Runtime Release Bundle`,
    ``,
    `Generated: ${bundle.generatedAt}`,
    `Output dir: ${bundle.outDir}`,
    `Overall status: **${statusBadge(bundle.status)}**`,
    ``,
    `## Sections`,
    ``,
    `| Section | Status | Summary |`,
    `|---------|--------|---------|`,
  ];

  for (const section of bundle.sections) {
    const path = section.artifactPath ? ` (\`${section.artifactPath}\`)` : '';
    lines.push(`| ${section.title} | ${statusBadge(section.status)} | ${section.summary}${path} |`);
  }

  lines.push('');

  if (bundle.missingArtifacts.length > 0) {
    lines.push(`## Missing Artifacts`);
    lines.push('');
    for (const name of bundle.missingArtifacts) {
      lines.push(`- ${name}`);
    }
    lines.push('');
  }

  if (bundle.screenshots.length > 0) {
    lines.push(`## Screenshots`);
    lines.push('');
    for (const ss of bundle.screenshots) {
      lines.push(`- \`${ss}\``);
    }
    lines.push('');
  }

  lines.push(`## All Artifacts`);
  lines.push('');
  lines.push(`| Artifact | Present | Path |`);
  lines.push(`|----------|---------|------|`);
  for (const a of bundle.artifacts) {
    lines.push(`| ${a.name} | ${a.present ? 'Yes' : 'No'} | \`${a.path}\` |`);
  }
  lines.push('');

  return lines.join('\n');
}
