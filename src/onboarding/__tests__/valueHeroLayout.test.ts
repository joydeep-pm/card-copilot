import { resolveOnboardingValueHeroLayout } from '@/onboarding/valueHeroLayout';

describe('onboarding/valueHeroLayout', () => {
  it('returns compact layout for narrow devices', () => {
    const layout = resolveOnboardingValueHeroLayout(340);
    expect(layout.heroVariant).toBe('compact');
    expect(layout.viewportClass).toBe('compact');
    expect(layout.titleFontSize).toBeLessThan(32);
  });

  it('returns balanced layout for medium devices', () => {
    const layout = resolveOnboardingValueHeroLayout(390);
    expect(layout.heroVariant).toBe('balanced');
    expect(layout.viewportClass).toBe('regular');
    expect(layout.heroImageHeight).toBe(240);
  });

  it('returns expanded layout for wide devices', () => {
    const layout = resolveOnboardingValueHeroLayout(460);
    expect(layout.heroVariant).toBe('expanded');
    expect(layout.viewportClass).toBe('large');
    expect(layout.titleFontSize).toBeGreaterThan(32);
  });

  it('falls back safely for invalid widths', () => {
    const layout = resolveOnboardingValueHeroLayout(Number.NaN);
    expect(layout.heroVariant).toBe('balanced');
  });
});
