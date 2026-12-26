/**
 * Packages all runtime QA artifacts into one deterministic release bundle.
 *
 * Input:  OUT_DIR/validation/*.json + report.json + key screenshots
 * Output: OUT_DIR/validation/runtime-release-bundle.json
 *         OUT_DIR/validation/runtime-release-bundle.md
 *
 * Usage:
 *   npx tsx scripts/build-runtime-release-bundle.ts
 *
 * Env:
 *   OUT_DIR — root output dir (default: /tmp/cardcopilot-runtime-qa)
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  buildRuntimeReleaseBundle,
  renderReleaseBundleMarkdown,
  KNOWN_VALIDATION_ARTIFACTS,
} from '../src/qa/runtimeReleaseBundle';

const OUT_DIR = process.env.OUT_DIR || '/tmp/cardcopilot-runtime-qa';
const VALIDATION_DIR = path.join(OUT_DIR, 'validation');

function readJsonSafe(filePath: string): Record<string, unknown> | null {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function collectScreenshots(outDir: string): string[] {
  try {
    return fs.readdirSync(outDir).filter((f) => /\.(png|jpg|jpeg)$/i.test(f)).sort();
  } catch {
    return [];
  }
}

function main() {
  fs.mkdirSync(VALIDATION_DIR, { recursive: true });

  // Collect artifact contents
  const artifactContents: Record<string, Record<string, unknown> | null> = {};

  // Smoke report at top level
  artifactContents['report.json'] = readJsonSafe(path.join(OUT_DIR, 'report.json'));

  // Validation artifacts
  for (const spec of KNOWN_VALIDATION_ARTIFACTS) {
    artifactContents[spec.relativePath] = readJsonSafe(path.join(OUT_DIR, spec.relativePath));
  }

  // Screenshots
  const screenshots = collectScreenshots(OUT_DIR);

  const bundle = buildRuntimeReleaseBundle({
    outDir: OUT_DIR,
    artifactContents,
    screenshots,
  });

  const bundlePath = path.join(VALIDATION_DIR, 'runtime-release-bundle.json');
  fs.writeFileSync(bundlePath, JSON.stringify(bundle, null, 2) + '\n');
  console.log(`Wrote: ${bundlePath}`);

  const mdPath = path.join(VALIDATION_DIR, 'runtime-release-bundle.md');
  fs.writeFileSync(mdPath, renderReleaseBundleMarkdown(bundle));
  console.log(`Wrote: ${mdPath}`);

  // Summary
  const present = bundle.artifacts.filter((a) => a.present).length;
  const total = bundle.artifacts.length;
  console.log(`\nRelease bundle: ${bundle.status.toUpperCase()}`);
  console.log(`  Artifacts: ${present}/${total} present`);
  console.log(`  Screenshots: ${screenshots.length}`);
  if (bundle.missingArtifacts.length > 0) {
    console.log(`  Missing: ${bundle.missingArtifacts.join(', ')}`);
  }
}

main();
