import fs from 'node:fs';
import path from 'node:path';
import type { RuntimeQaArtifactInputs, RuntimeQaSmokeReport } from '@/qa/runtimeQaArtifacts';

function safeReadText(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function readJson<T>(filePath: string): T {
  const text = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(text) as T;
}

function pickArtifactFiles(outDir: string, names: string[], suffix: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const name of names) {
    if (!name.endsWith(suffix)) continue;
    const text = safeReadText(path.join(outDir, name));
    if (text != null) {
      files[name] = text;
    }
  }
  return files;
}

export function loadRuntimeQaSmokeReport(reportPath: string): RuntimeQaSmokeReport {
  return readJson<RuntimeQaSmokeReport>(reportPath);
}

export function loadRuntimeQaArtifactInputsFromReport(reportPath: string): RuntimeQaArtifactInputs {
  const report = loadRuntimeQaSmokeReport(reportPath);
  const outDir = report.outDir || path.dirname(reportPath);
  const artifacts = Array.isArray(report.artifacts) ? report.artifacts : [];
  const focusFiles = pickArtifactFiles(outDir, artifacts, '-focus.txt');
  const logcatErrorsText = safeReadText(path.join(outDir, 'logcat-errors.txt')) || '';
  return {
    report,
    focusFiles,
    logcatErrorsText,
  };
}

export function loadRuntimeQaArtifactInputsFromDirectory(outDir: string): RuntimeQaArtifactInputs {
  return loadRuntimeQaArtifactInputsFromReport(path.join(outDir, 'report.json'));
}

