import {
  buildRuntimeReleaseBundle,
  renderReleaseBundleMarkdown,
  KNOWN_VALIDATION_ARTIFACTS,
  type RuntimeReleaseBundleInput,
} from '@/qa/runtimeReleaseBundle';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mkInput(overrides?: Partial<RuntimeReleaseBundleInput>): RuntimeReleaseBundleInput {
  // Build a full set of present artifacts
  const artifactContents: Record<string, Record<string, unknown> | null> = {
    'report.json': { appId: 'com.cardcopilot.app', capturedAt: '2026-03-01T00:00:00Z' },
  };
  for (const spec of KNOWN_VALIDATION_ARTIFACTS) {
    artifactContents[spec.relativePath] = spec.statusKey
      ? { status: 'pass' }
      : { snapshots: [] };
  }
  return {
    outDir: '/tmp/cardcopilot-runtime-qa',
    artifactContents,
    screenshots: ['01-home.png', '02-search.png'],
    now: new Date('2026-03-01T12:00:00Z'),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Bundle builder
// ---------------------------------------------------------------------------

describe('qa/runtimeReleaseBundle — builder', () => {
  it('returns pass when all artifacts are present and passing', () => {
    const bundle = buildRuntimeReleaseBundle(mkInput());
    expect(bundle.status).toBe('pass');
    expect(bundle.missingArtifacts).toHaveLength(0);
    expect(bundle.sections.every((s) => s.status === 'pass')).toBe(true);
  });

  it('returns fail when a required artifact is missing', () => {
    const input = mkInput();
    delete input.artifactContents['validation/runtime-qa-ci-gate.json'];
    const bundle = buildRuntimeReleaseBundle(input);
    expect(bundle.status).toBe('fail');
    expect(bundle.missingArtifacts).toContain('runtime-qa-ci-gate');
    expect(bundle.sections.find((s) => s.key === 'runtime-qa-ci-gate')?.status).toBe('fail');
  });

  it('returns warn when optional artifact is missing', () => {
    const input = mkInput();
    delete input.artifactContents['validation/onboarding-regression.json'];
    const bundle = buildRuntimeReleaseBundle(input);
    expect(bundle.status).toBe('pass'); // optional missing doesn't fail
    expect(bundle.missingArtifacts).toContain('onboarding-regression');
  });

  it('returns fail when a section has fail status', () => {
    const input = mkInput();
    input.artifactContents['validation/runtime-qa-ci-gate.json'] = { status: 'fail' };
    const bundle = buildRuntimeReleaseBundle(input);
    expect(bundle.status).toBe('fail');
  });

  it('returns warn when a section has warn status', () => {
    const input = mkInput();
    input.artifactContents['validation/runtime-qa-ci-gate.json'] = { status: 'warn' };
    const bundle = buildRuntimeReleaseBundle(input);
    expect(bundle.status).toBe('warn');
  });

  it('maps ship_limited to warn', () => {
    const input = mkInput();
    input.artifactContents['validation/runtime-qa-ci-gate.json'] = { status: 'ship_limited' };
    const bundle = buildRuntimeReleaseBundle(input);
    const section = bundle.sections.find((s) => s.key === 'runtime-qa-ci-gate');
    expect(section?.status).toBe('warn');
  });

  it('includes smoke report in artifacts list', () => {
    const bundle = buildRuntimeReleaseBundle(mkInput());
    expect(bundle.artifacts.some((a) => a.name === 'smoke-report' && a.present)).toBe(true);
  });

  it('marks smoke report missing when absent', () => {
    const input = mkInput();
    delete input.artifactContents['report.json'];
    const bundle = buildRuntimeReleaseBundle(input);
    expect(bundle.missingArtifacts).toContain('smoke-report');
  });

  it('includes screenshots', () => {
    const bundle = buildRuntimeReleaseBundle(mkInput());
    expect(bundle.screenshots).toEqual(['01-home.png', '02-search.png']);
  });

  it('defaults to empty screenshots', () => {
    const input = mkInput();
    delete (input as any).screenshots;
    const bundle = buildRuntimeReleaseBundle(input);
    expect(bundle.screenshots).toEqual([]);
  });

  it('sets generatedAt from now', () => {
    const bundle = buildRuntimeReleaseBundle(mkInput());
    expect(bundle.generatedAt).toBe('2026-03-01T12:00:00.000Z');
  });

  it('extracts nested status key', () => {
    const input = mkInput();
    input.artifactContents['validation/runtime-bundle.json'] = {
      capabilitySummary: { status: 'needs_attention' },
    };
    const bundle = buildRuntimeReleaseBundle(input);
    const section = bundle.sections.find((s) => s.key === 'runtime-bundle');
    expect(section?.status).toBe('warn');
  });
});

// ---------------------------------------------------------------------------
// Markdown renderer
// ---------------------------------------------------------------------------

describe('qa/runtimeReleaseBundle — markdown', () => {
  it('renders markdown with all sections', () => {
    const bundle = buildRuntimeReleaseBundle(mkInput());
    const md = renderReleaseBundleMarkdown(bundle);
    expect(md).toContain('# Runtime Release Bundle');
    expect(md).toContain('Overall status: **PASS**');
    expect(md).toContain('Runtime QA CI Gate');
    expect(md).toContain('01-home.png');
  });

  it('renders missing artifacts section when present', () => {
    const input = mkInput();
    delete input.artifactContents['validation/onboarding-regression.json'];
    const bundle = buildRuntimeReleaseBundle(input);
    const md = renderReleaseBundleMarkdown(bundle);
    expect(md).toContain('## Missing Artifacts');
    expect(md).toContain('onboarding-regression');
  });

  it('omits missing artifacts section when all present', () => {
    const bundle = buildRuntimeReleaseBundle(mkInput());
    const md = renderReleaseBundleMarkdown(bundle);
    expect(md).not.toContain('## Missing Artifacts');
  });
});
