import { buildMerchantCategorizationOpsHealthReport } from '@/db/operations/merchantCategorizationOpsHealth';
import type { MerchantCategorizationCalibrationReport } from '@/db/operations/merchantCategorizationCalibration';

function calibration(overrides?: Partial<MerchantCategorizationCalibrationReport>): MerchantCategorizationCalibrationReport {
  return {
    samples: 20,
    correct: 17,
    overallAccuracy: 0.85,
    byMethod: {},
    bySource: {},
    confidenceBuckets: [
      { bucket: 'high', samples: 10, correct: 9, accuracy: 0.9 },
      { bucket: 'medium', samples: 6, correct: 5, accuracy: 0.83 },
      { bucket: 'low', samples: 4, correct: 3, accuracy: 0.75 },
    ],
    fallbackShare: 0.1,
    topMismatches: [],
    status: 'pass',
    issues: [],
    ...overrides,
  };
}

describe('db/operations/merchantCategorizationOpsHealth', () => {
  it('returns rollout pass when calibration is healthy', () => {
    const report = buildMerchantCategorizationOpsHealthReport({ calibration: calibration() });
    expect(report.status).toBe('pass');
    expect(report.decision).toBe('rollout');
  });

  it('holds when calibration has critical issues', () => {
    const report = buildMerchantCategorizationOpsHealthReport({
      calibration: calibration({
        status: 'fail',
        issues: ['Merchant categorization accuracy is critically low (42%).'],
      }),
    });
    expect(report.status).toBe('fail');
    expect(report.decision).toBe('hold');
  });
});

