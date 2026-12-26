import {
  merchantKeyCandidates,
  merchantKeyMatches,
  normalizeMerchantKey,
} from '../merchantKey';

describe('merchant identity matching', () => {
  it('matches the same normalized merchant', () => {
    expect(merchantKeyMatches('vi', 'Vi')).toBe(true);
    expect(merchantKeyMatches('swiggy', 'SWIGGY')).toBe(true);
    expect(merchantKeyMatches('big basket', 'Big-Basket')).toBe(true);
  });

  it('never matches Vi against Vistara or Vijay Sales', () => {
    expect(merchantKeyMatches('vi', 'Vistara')).toBe(false);
    expect(merchantKeyMatches('vi', 'Vijay Sales')).toBe(false);
    expect(merchantKeyMatches('vijay sales', 'Vi')).toBe(false);
    expect(merchantKeyMatches('vistara', 'Vi')).toBe(false);
  });

  it('does not match on a shared first token or substring', () => {
    expect(merchantKeyMatches('amazon pay gateway payments', 'Amazon')).toBe(false);
    expect(merchantKeyMatches('amazon', 'Amazon Fresh')).toBe(false);
    expect(merchantKeyMatches('air india', 'Air India Express')).toBe(false);
  });

  it('only joins identities through reviewed aliases', () => {
    expect(merchantKeyMatches('cleatrip', 'Cleartrip')).toBe(true);
    expect(merchantKeyMatches('cleartrip', 'Cleatrip')).toBe(true);
    expect(merchantKeyMatches('bigbasket', 'Big Basket')).toBe(true);
  });

  it('joins Amazon and Amazon India (declared aliases) but not other Amazon identities', () => {
    expect(merchantKeyMatches('amazon', 'Amazon India')).toBe(true);
    expect(merchantKeyMatches('amazon india', 'Amazon')).toBe(true);
    expect(merchantKeyMatches('amazon', 'Amazon Prime Video')).toBe(false);
    expect(merchantKeyMatches('amazon fresh', 'Amazon India')).toBe(false);
  });

  it('returns exact candidates only, with no prefix expansion', () => {
    expect(merchantKeyCandidates('Vijay Sales')).toEqual(['vijay sales']);
    expect(merchantKeyCandidates('Amazon Fresh')).toEqual(['amazon fresh']);
    expect(merchantKeyCandidates('Cleartrip')).toEqual(['cleartrip', 'cleatrip']);
    expect(merchantKeyCandidates('   ')).toEqual([]);
  });

  it('keeps normalization stable', () => {
    expect(normalizeMerchantKey('Tata & Co.')).toBe('tata and co');
  });
});
