import type { ParserPipelineQualityReport } from '@/remote/parsers/parserPipelineQuality';

export interface ParserReplayBatch {
  bucket: 'hot_errors' | 'review_gap' | 'adaptation_candidates';
  priority: number;
  title: string;
  recommendedSampleSize: number;
  rationale: string;
}

export interface ParserReplayBatchPlan {
  status: 'ready' | 'observe';
  batches: ParserReplayBatch[];
  notes: string[];
}

export function buildParserReplayBatchPlan(
  report: ParserPipelineQualityReport
): ParserReplayBatchPlan {
  const batches: ParserReplayBatch[] = [];
  const notes: string[] = [];

  if (report.errorFingerprints.length > 0) {
    const topError = report.errorFingerprints[0];
    batches.push({
      bucket: 'hot_errors',
      priority: 100,
      title: `Replay top error fingerprint (${topError.count})`,
      recommendedSampleSize: Math.min(Math.max(topError.count, 10), 50),
      rationale: `Most frequent parse failure/ambiguity fingerprint: "${topError.fingerprint}".`,
    });
  }

  if (report.review.reviewCoveragePct < 40 && report.totalEvents >= 10) {
    batches.push({
      bucket: 'review_gap',
      priority: 80,
      title: 'Backfill parser review coverage',
      recommendedSampleSize: Math.min(Math.max(Math.ceil(report.totalEvents * 0.2), 10), 40),
      rationale: `Review coverage is low (${report.review.reviewCoveragePct}%), increasing blind spots for parser tuning.`,
    });
  }

  if (report.topAdaptationCandidates.length > 0) {
    batches.push({
      bucket: 'adaptation_candidates',
      priority: 70,
      title: 'Validate top adaptation candidates',
      recommendedSampleSize: Math.min(report.topAdaptationCandidates.length * 5, 25),
      rationale: `Top adaptation candidates (${report.topAdaptationCandidates.length}) indicate repeat merchant/event correction opportunities.`,
    });
  }

  if (batches.length === 0) {
    notes.push('No replay batches required from current parser quality snapshot.');
  }

  batches.sort((a, b) => b.priority - a.priority || a.title.localeCompare(b.title));
  return {
    status: batches.length > 0 ? 'ready' : 'observe',
    batches,
    notes,
  };
}

