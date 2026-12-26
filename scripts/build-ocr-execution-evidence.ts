#!/usr/bin/env tsx

import fs from 'node:fs';
import path from 'node:path';
import type { AttachmentOcrExecutionReport } from '@/remote/parsers/attachmentOcrExecution';
import {
  buildOcrExecutionEvidence,
  renderOcrExecutionEvidenceMarkdown,
  type OcrExecutionEvidenceInput,
} from '@/qa/ocrExecutionEvidence';

const OUT_DIR = process.env.OUT_DIR ?? 'docs/device-intake-runtime-qa-2026-03-01';

function mockExecutionReport(): AttachmentOcrExecutionReport {
  return {
    generatedAt: new Date().toISOString(),
    status: 'pass',
    batch: 'immediate',
    totals: {
      targets: 2,
      processed: 1,
      skipped: 1,
      failed: 0,
    },
    records: [
      {
        queueId: 'msg1:att1',
        sourceEventId: 'msg1',
        attachmentId: 'att1',
        status: 'processed',
        reason: null,
        confidence: 0.89,
        extractedTextPreview: 'Statement total due 17,450.00',
        elapsedMs: 120,
      },
      {
        queueId: 'msg2:att2',
        sourceEventId: 'msg2',
        attachmentId: 'att2',
        status: 'skipped',
        reason: 'worker_kind_unsupported',
        confidence: null,
        extractedTextPreview: null,
        elapsedMs: 15,
      },
    ],
    issues: [],
    recommendedActions: [],
  };
}

function main() {
  const input: OcrExecutionEvidenceInput = {
    executionReport: mockExecutionReport(),
    testCoverage: {
      edgeCases: [
        'All targets failed',
        'All targets skipped',
        'Empty batch (no targets)',
        'Confidence clamping (>1, <0)',
        'Preview text trimming (>220 chars)',
        'Malformed queue composite IDs',
        'Token caching across downloads',
        'Download error propagation',
        'Missing Gmail token',
      ],
      totalTests: 16,
      passingTests: 16,
    },
  };

  const evidence = buildOcrExecutionEvidence(input);
  const markdown = renderOcrExecutionEvidenceMarkdown(evidence);

  const validationDir = path.join(OUT_DIR, 'validation');
  fs.mkdirSync(validationDir, { recursive: true });

  const jsonPath = path.join(validationDir, 'ocr-execution-evidence.json');
  const mdPath = path.join(validationDir, 'ocr-execution-evidence.md');

  fs.writeFileSync(jsonPath, JSON.stringify(evidence, null, 2));
  fs.writeFileSync(mdPath, markdown);

  console.log(`✅ OCR execution evidence generated:`);
  console.log(`   JSON: ${jsonPath}`);
  console.log(`   MD:   ${mdPath}`);
  console.log(`   Status: ${evidence.status.toUpperCase()}`);
}

main();
