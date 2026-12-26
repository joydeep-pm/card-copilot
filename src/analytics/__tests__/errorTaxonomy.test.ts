import { classifyRuntimeError } from '@/analytics/errorTaxonomy';

describe('analytics/errorTaxonomy', () => {
  it('classifies auth errors', () => {
    const result = classifyRuntimeError('google_sign_in', new Error('OAuth scope denied'));
    expect(result.category).toBe('auth');
    expect(result.fingerprint).toContain('auth');
  });

  it('classifies permission denials as warning', () => {
    const result = classifyRuntimeError('sms_permission_request', new Error('Permission denied'));
    expect(result.category).toBe('permission');
    expect(result.severity).toBe('warning');
  });

  it('classifies database failures as critical', () => {
    const result = classifyRuntimeError('initialize_database', new Error('SQLite busy'));
    expect(result.category).toBe('database');
    expect(result.severity).toBe('critical');
  });
});

