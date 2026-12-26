export interface GmailCertPinningConfig {
  enabled: boolean;
  domain: string;
  includeSubdomains: boolean;
  publicKeyHashes: string[];
}

export type GmailCertPinningInitStatus =
  | 'disabled'
  | 'missing_hashes'
  | 'initialized'
  | 'failed';

export interface GmailCertPinningInitResult {
  status: GmailCertPinningInitStatus;
  domain: string;
  hashCount: number;
  includeSubdomains: boolean;
  message?: string;
}

export function parseCertPinningHashes(raw: string | undefined | null): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0 && value.startsWith('sha256/'));
}

export function buildGmailCertPinningConfig(
  env: Record<string, string | undefined> = process.env
): GmailCertPinningConfig {
  const enabled = env.EXPO_PUBLIC_GMAIL_CERT_PINNING_ENABLED === 'true';
  const includeSubdomains = env.EXPO_PUBLIC_GMAIL_CERT_PINNING_INCLUDE_SUBDOMAINS === 'true';
  const publicKeyHashes = parseCertPinningHashes(env.EXPO_PUBLIC_GMAIL_CERT_PINNING_HASHES);

  return {
    enabled,
    domain: 'gmail.googleapis.com',
    includeSubdomains,
    publicKeyHashes,
  };
}

let pinningInitialized = false;

export async function initializeGmailCertPinning(
  config: GmailCertPinningConfig = buildGmailCertPinningConfig()
): Promise<GmailCertPinningInitResult> {
  if (!config.enabled) {
    return {
      status: 'disabled',
      domain: config.domain,
      hashCount: config.publicKeyHashes.length,
      includeSubdomains: config.includeSubdomains,
    };
  }

  if (config.publicKeyHashes.length === 0) {
    return {
      status: 'missing_hashes',
      domain: config.domain,
      hashCount: 0,
      includeSubdomains: config.includeSubdomains,
      message: 'Gmail cert pinning enabled but no valid sha256 pins configured.',
    };
  }

  if (pinningInitialized) {
    return {
      status: 'initialized',
      domain: config.domain,
      hashCount: config.publicKeyHashes.length,
      includeSubdomains: config.includeSubdomains,
    };
  }

  try {
    const pinningModule = await import('react-native-ssl-public-key-pinning');
    await pinningModule.initializeSslPinning({
      [config.domain]: {
        includeSubdomains: config.includeSubdomains,
        publicKeyHashes: config.publicKeyHashes,
      },
    });
    pinningInitialized = true;
    return {
      status: 'initialized',
      domain: config.domain,
      hashCount: config.publicKeyHashes.length,
      includeSubdomains: config.includeSubdomains,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      status: 'failed',
      domain: config.domain,
      hashCount: config.publicKeyHashes.length,
      includeSubdomains: config.includeSubdomains,
      message,
    };
  }
}
