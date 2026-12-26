import type { ParserOpsRolloutRunbook } from '@/analytics/parserOpsRolloutRunbook';
import type { ParserOpsReleaseGateReport } from '@/remote/parsers/parserOpsReleaseGate';

export interface ParserOpsQaCampaign {
  generatedAt: string;
  urgency: 'high' | 'medium' | 'low';
  evidenceChecklist: string[];
  blockers: string[];
  actionItems: string[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildParserOpsQaCampaign(input: {
  gate: ParserOpsReleaseGateReport;
  runbook: ParserOpsRolloutRunbook;
  now?: Date;
}): ParserOpsQaCampaign {
  const now = input.now ?? new Date();
  const urgency: ParserOpsQaCampaign['urgency'] =
    input.gate.decision === 'hold' ? 'high' : input.gate.status === 'warn' ? 'medium' : 'low';

  return {
    generatedAt: now.toISOString(),
    urgency,
    evidenceChecklist: unique([
      'parser-quality-trend.json',
      'parser-replay-execution-audit.json',
      'parser-adaptation-workflow-trend.json',
      ...(input.runbook.qaFocusAreas.some((x) => x.toLowerCase().includes('ocr')) ? ['ocr-backlog-plan.json'] : []),
    ]),
    blockers: unique([...input.runbook.stopConditions]),
    actionItems: unique([...input.gate.recommendedActions, ...input.runbook.actionItems]),
  };
}
