import {
  getAttachmentOcrBacklogPlanForUser,
  type AttachmentOcrBacklogPlanForUser,
} from '@/db/operations/attachmentOcrBacklogPlan';
import {
  buildAttachmentOcrProgramHealthReport,
  type AttachmentOcrProgramHealthReport,
} from '@/remote/parsers/attachmentOcrProgramHealth';

export interface AttachmentOcrProgramHealthForUser {
  scannedEvents: number;
  extractedCandidates: number;
  backlogPlan: AttachmentOcrBacklogPlanForUser['plan'];
  programHealth: AttachmentOcrProgramHealthReport;
}

export async function getAttachmentOcrProgramHealthForUser(
  userId: number,
  options?: {
    now?: Date;
    eventLimit?: number;
    maxImmediate?: number;
    maxNext?: number;
    backlogWarnAbove?: number;
    lowQueueWarnShareAbove?: number;
  },
): Promise<AttachmentOcrProgramHealthForUser> {
  const backlog = await getAttachmentOcrBacklogPlanForUser(userId, {
    now: options?.now,
    eventLimit: options?.eventLimit,
    maxImmediate: options?.maxImmediate,
    maxNext: options?.maxNext,
  });
  const programHealth = buildAttachmentOcrProgramHealthReport(backlog.plan, {
    now: options?.now,
    backlogWarnAbove: options?.backlogWarnAbove,
    lowQueueWarnShareAbove: options?.lowQueueWarnShareAbove,
  });
  return {
    scannedEvents: backlog.scannedEvents,
    extractedCandidates: backlog.extractedCandidates,
    backlogPlan: backlog.plan,
    programHealth,
  };
}
