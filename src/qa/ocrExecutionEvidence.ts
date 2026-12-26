import type { AttachmentOcrExecutionReport } from '@/remote/parsers/attachmentOcrExecution';

export interface OcrExecutionEvidenceInput {
  executionReport: AttachmentOcrExecutionReport;
  testCoverage: {
    edgeCases: string[];
    totalTests: number;
    passingTests: number;
  };
}

export interface OcrExecutionEvidence {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  summary: {
    executionPathComplete: boolean;
    testCoverageAdequate: boolean;
    edgeCasesHandled: number;
    reportStability: 'stable' | 'unstable';
  };
  executionPath: {
    attachmentTargetBuild: 'verified' | 'missing';
    gmailAttachmentDownload: 'verified' | 'missing';
    ocrExecutionReportAggregation: 'verified' | 'missing';
  };
  edgeCaseTests: string[];
  issues: string[];
  recommendedActions: string[];
}

function assessReportStability(report: AttachmentOcrExecutionReport): 'stable' | 'unstable' {
  const hasValidTotals = report.totals.targets >= 0;
  const totalsMatchRecords = report.totals.targets === report.records.length;
  const countsAddUp =
    report.totals.processed + report.totals.skipped + report.totals.failed === report.totals.targets;

  return hasValidTotals && totalsMatchRecords && countsAddUp ? 'stable' : 'unstable';
}

function resolveStatus(input: {
  executionPathComplete: boolean;
  testCoverageAdequate: boolean;
  reportStability: 'stable' | 'unstable';
}): 'pass' | 'warn' | 'fail' {
  if (!input.executionPathComplete || input.reportStability === 'unstable') return 'fail';
  if (!input.testCoverageAdequate) return 'warn';
  return 'pass';
}

export function buildOcrExecutionEvidence(input: OcrExecutionEvidenceInput, now = new Date()): OcrExecutionEvidence {
  const executionPath = {
    attachmentTargetBuild: input.executionReport.totals.targets > 0 ? 'verified' : 'missing',
    gmailAttachmentDownload: input.executionReport.records.some((r) => r.status === 'processed' || r.status === 'failed')
      ? 'verified'
      : 'missing',
    ocrExecutionReportAggregation: input.executionReport.totals.targets === input.executionReport.records.length
      ? 'verified'
      : 'missing',
  } as const;

  const executionPathComplete = Object.values(executionPath).every((v) => v === 'verified');
  const testCoverageAdequate = input.testCoverage.passingTests >= 12 && input.testCoverage.edgeCases.length >= 5;
  const reportStability = assessReportStability(input.executionReport);

  const issues: string[] = [];
  if (!executionPathComplete) {
    issues.push('OCR execution path has missing components.');
  }
  if (reportStability === 'unstable') {
    issues.push('Report aggregation totals/records mismatch detected.');
  }
  if (!testCoverageAdequate) {
    issues.push('Test coverage below recommended threshold (12 tests, 5 edge cases).');
  }

  const recommendedActions: string[] = [];
  if (!executionPathComplete) {
    recommendedActions.push('Complete attachment target build, Gmail download, and report aggregation verification.');
  }
  if (reportStability === 'unstable') {
    recommendedActions.push('Fix report aggregation logic to ensure totals match records.');
  }
  if (!testCoverageAdequate) {
    recommendedActions.push('Add tests for partial failures, retries, empty batches, token caching, and error propagation.');
  }

  return {
    generatedAt: now.toISOString(),
    status: resolveStatus({ executionPathComplete, testCoverageAdequate, reportStability }),
    summary: {
      executionPathComplete,
      testCoverageAdequate,
      edgeCasesHandled: input.testCoverage.edgeCases.length,
      reportStability,
    },
    executionPath,
    edgeCaseTests: input.testCoverage.edgeCases,
    issues,
    recommendedActions,
  };
}

export function renderOcrExecutionEvidenceMarkdown(evidence: OcrExecutionEvidence): string {
  const status = evidence.status.toUpperCase();
  const statusIcon = { pass: '✅', warn: '⚠️', fail: '❌' }[evidence.status];

  const sections: string[] = [];

  sections.push(`# OCR Execution Evidence`);
  sections.push('');
  sections.push(`**Generated:** ${evidence.generatedAt}`);
  sections.push(`**Status:** ${statusIcon} ${status}`);
  sections.push('');

  sections.push('## Summary');
  sections.push('');
  sections.push(`- **Execution path complete:** ${evidence.summary.executionPathComplete ? '✅' : '❌'}`);
  sections.push(`- **Test coverage adequate:** ${evidence.summary.testCoverageAdequate ? '✅' : '⚠️'}`);
  sections.push(`- **Edge cases handled:** ${evidence.summary.edgeCasesHandled}`);
  sections.push(`- **Report stability:** ${evidence.summary.reportStability === 'stable' ? '✅ Stable' : '❌ Unstable'}`);
  sections.push('');

  sections.push('## Execution Path Verification');
  sections.push('');
  sections.push('| Component | Status |');
  sections.push('|-----------|--------|');
  sections.push(`| Attachment target build | ${evidence.executionPath.attachmentTargetBuild === 'verified' ? '✅' : '❌'} |`);
  sections.push(`| Gmail attachment download | ${evidence.executionPath.gmailAttachmentDownload === 'verified' ? '✅' : '❌'} |`);
  sections.push(`| OCR execution report aggregation | ${evidence.executionPath.ocrExecutionReportAggregation === 'verified' ? '✅' : '❌'} |`);
  sections.push('');

  if (evidence.edgeCaseTests.length > 0) {
    sections.push('## Edge Case Test Coverage');
    sections.push('');
    evidence.edgeCaseTests.forEach((testCase) => {
      sections.push(`- ${testCase}`);
    });
    sections.push('');
  }

  if (evidence.issues.length > 0) {
    sections.push('## Issues');
    sections.push('');
    evidence.issues.forEach((issue) => {
      sections.push(`- ${issue}`);
    });
    sections.push('');
  }

  if (evidence.recommendedActions.length > 0) {
    sections.push('## Recommended Actions');
    sections.push('');
    evidence.recommendedActions.forEach((action) => {
      sections.push(`- ${action}`);
    });
    sections.push('');
  }

  return sections.join('\n');
}
