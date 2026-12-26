import {
  buildGmailCertPinningConfig,
  parseCertPinningHashes,
} from '@/security/certPinning';

describe('security/certPinning', () => {
  it('parses comma-separated sha256 hashes', () => {
    expect(
      parseCertPinningHashes('sha256/abc, sha256/def,invalid, sha1/zzz,')
    ).toEqual(['sha256/abc', 'sha256/def']);
  });

  it('builds disabled config by default', () => {
    const config = buildGmailCertPinningConfig({});
    expect(config.enabled).toBe(false);
    expect(config.domain).toBe('gmail.googleapis.com');
    expect(config.publicKeyHashes).toEqual([]);
  });

  it('builds enabled config with provided hashes', () => {
    const config = buildGmailCertPinningConfig({
      EXPO_PUBLIC_GMAIL_CERT_PINNING_ENABLED: 'true',
      EXPO_PUBLIC_GMAIL_CERT_PINNING_INCLUDE_SUBDOMAINS: 'true',
      EXPO_PUBLIC_GMAIL_CERT_PINNING_HASHES: 'sha256/a,sha256/b',
    });
    expect(config.enabled).toBe(true);
    expect(config.includeSubdomains).toBe(true);
    expect(config.publicKeyHashes).toEqual(['sha256/a', 'sha256/b']);
  });
});
