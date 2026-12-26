import type { ParserApplyLoopExecutionResult } from '@/db/operations/parserApplyLoopExecution';

export interface ParserAdaptationEvidenceInput {
  executionResult: ParserApplyLoopExecutionResult;
  testCoverage: {
    edgeCases: string[];
    totalTests: number;
    passingTests: number;
  };
}

export interface ParserAdaptationEvidence {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  summary: {
    executionPathComplete: boolean;
    testCoverageAdequate: boolean;
    edgeCasesHandled: number;
    executionStability: 'stable' | 'unstable';
  };
  executionPath: {
    candidateAggregation: 'verified' | 'missing';
    planGeneration: 'verified' | 'missing';
    applyLoopExecution: 'verified' | 'missing';
    auditSummary: 'verified' | 'missing';
  };
  edgeCaseTests: string[];
  issues: string[];
  recommendedActions: string[];
}

function assessExecutionStability(result: ParserApplyLoopExecutionResult): 'stable' | 'unstable' {
  const totalsValid = result.attempted >= 0 && result.applied >= 0 && result.skipped >= 0;
  const totalsAddUp = result.applied + result.skipped === result.attempted;
  const gateStatusValid = ['pass', 'warn', 'fail', 'missing'].includes(result.gateStatus);

  return totalsValid && totalsAddUp && gateStatusValid ? 'stable' : 'unstable';
}

function resolveStatus(input: {
  executionPathComplete: boolean;
  testCoverageAdequate: boolean;
  executionStability: 'stable' | 'unstable';
}): 'pass' | 'warn' | 'fail' {
  if (!input.executionPathComplete || input.executionStability === 'unstable') return 'fail';
  if (!input.testCoverageAdequate) return 'warn';
  return 'pass';
}

export function buildParserAdaptationEvidence(
  input: ParserAdaptationEvidenceInput,
  now = new Date()
): ParserAdaptationEvidence {
  const executionPath = {
    candidateAggregation: input.executionResult.attempted > 0 ? 'verified' : 'missing',
    planGeneration: input.executionResult.attempted > 0 ? 'verified' : 'missing',
    applyLoopExecution:
      input.executionResult.applied > 0 || input.executionResult.skipped > 0 ? 'verified' : 'missing',
    auditSummary: input.executionResult.skippedReasons.length > 0 || input.executionResult.applied > 0
      ? 'verified'
      : 'missing',
  } as const;

  const executionPathComplete = Object.values(executionPath).every((v) => v === 'verified');
  const testCoverageAdequate = input.testCoverage.passingTests >= 15 && input.testCoverage.edgeCases.length >= 6;
  const executionStability = assessExecutionStability(input.executionResult);

  const issues: string[] = [];
  if (!executionPathComplete) {
    issues.push('Parser adaptation execution path has missing components.');
  }
  if (executionStability === 'unstable') {
    issues.push('Execution result aggregation totals mismatch detected.');
  }
  if (!testCoverageAdequate) {
    issues.push('Test coverage below recommended threshold (15 tests, 6 edge cases).');
  }

  const recommendedActions: string[] = [];
  if (!executionPathComplete) {
    recommendedActions.push('Complete candidate aggregation, plan generation, apply-loop, and audit verification.');
  }
  if (executionStability === 'unstable') {
    recommendedActions.push('Fix execution aggregation logic to ensure applied + skipped = attempted.');
  }
  if (!testCoverageAdequate) {
    recommendedActions.push(
      'Add tests for repeated fingerprint suppression, no-op plans, mixed success/failure, and edge cases.'
    );
  }

  return {
    generatedAt: now.toISOString(),
    status: resolveStatus({ executionPathComplete, testCoverageAdequate, executionStability }),
    summary: {
      executionPathComplete,
      testCoverageAdequate,
      edgeCasesHandled: input.testCoverage.edgeCases.length,
      executionStability,
    },
    executionPath,
    edgeCaseTests: input.testCoverage.edgeCases,
    issues,
    recommendedActions,
  };
}

export function renderParserAdaptationEvidenceMarkdown(evidence: ParserAdaptationEvidence): string {
  const status = evidence.status.toUpperCase();
  const statusIcon = { pass: '✅', warn: '⚠️', fail: '❌' }[evidence.status];

  const sections: string[] = [];

  sections.push(`# Parser Adaptation Execution Evidence`);
  sections.push('');
  sections.push(`**Generated:** ${evidence.generatedAt}`);
  sections.push(`**Status:** ${statusIcon} ${status}`);
  sections.push('');

  sections.push('## Summary');
  sections.push('');
  sections.push(`- **Execution path complete:** ${evidence.summary.executionPathComplete ? '✅' : '❌'}`);
  sections.push(`- **Test coverage adequate:** ${evidence.summary.testCoverageAdequate ? '✅' : '⚠️'}`);
  sections.push(`- **Edge cases handled:** ${evidence.summary.edgeCasesHandled}`);
  sections.push(`- **Execution stability:** ${evidence.summary.executionStability === 'stable' ? '✅ Stable' : '❌ Unstable'}`);
  sections.push('');

  sections.push('## Execution Path Verification');
  sections.push('');
  sections.push('| Component | Status |');
  sections.push('|-----------|--------|');
  sections.push(`| Candidate aggregation | ${evidence.executionPath.candidateAggregation === 'verified' ? '✅' : '❌'} |`);
  sections.push(`| Plan generation | ${evidence.executionPath.planGeneration === 'verified' ? '✅' : '❌'} |`);
  sections.push(`| Apply-loop execution | ${evidence.executionPath.applyLoopExecution === 'verified' ? '✅' : '❌'} |`);
  sections.push(`| Audit summary | ${evidence.executionPath.auditSummary === 'verified' ? '✅' : '❌'} |`);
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
