import type { ParserOpsReleaseGateReport } from '@/remote/parsers/parserOpsReleaseGate';
import type { AttachmentOcrProgramHealthReport } from '@/remote/parsers/attachmentOcrProgramHealth';

export interface ParserOpsRolloutRunbook {
  generatedAt: string;
  rolloutTrack: 'hold' | 'parser_stabilize' | 'parser_limited' | 'parser_broad';
  qaFocusAreas: string[];
  stopConditions: string[];
  actionItems: string[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildParserOpsRolloutRunbook(input: {
  parserOpsGate: ParserOpsReleaseGateReport;
  attachmentOcrProgram?: AttachmentOcrProgramHealthReport | null;
  now?: Date;
}): ParserOpsRolloutRunbook {
  const now = input.now ?? new Date();
  const rolloutTrack: ParserOpsRolloutRunbook['rolloutTrack'] =
    input.parserOpsGate.decision === 'hold'
      ? 'hold'
      : input.parserOpsGate.status === 'warn'
        ? 'parser_limited'
        : 'parser_broad';

  const qaFocusAreas = unique([
    'Parser quality trend regressions and severity spikes',
    'Replay execution coverage and sample mix',
    'Rule adaptation queue burn-down and activation safety',
    ...(input.attachmentOcrProgram ? ['OCR backlog immediate/next batch readiness'] : []),
    ...(input.attachmentOcrProgram?.batchPressure.level === 'congested' || input.attachmentOcrProgram?.batchPressure.level === 'critical'
      ? ['OCR batch pressure and cap balancing (immediate/next/backlog)']
      : []),
  ]);

  const stopConditions = unique([
    ...input.parserOpsGate.issues.filter((i) => i.severity === 'error').map((i) => `${i.source}: ${i.message}`),
    ...(input.attachmentOcrProgram?.status === 'fail' ? ['Attachment OCR program health failed.'] : []),
    ...(input.attachmentOcrProgram?.batchPressure.level === 'critical'
      ? ['Attachment OCR batch pressure is critical.']
      : []),
  ]);

  return {
    generatedAt: now.toISOString(),
    rolloutTrack,
    qaFocusAreas,
    stopConditions,
    actionItems: unique([
      ...input.parserOpsGate.recommendedActions,
      ...(input.attachmentOcrProgram?.recommendedActions ?? []),
      ...(input.attachmentOcrProgram?.batchPressure.level === 'congested' || input.attachmentOcrProgram?.batchPressure.level === 'critical'
        ? ['Tune OCR immediate/next caps to reduce backlog pressure before broad parser rollout.']
        : []),
    ]),
  };
}
