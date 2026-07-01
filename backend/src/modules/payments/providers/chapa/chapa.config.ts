import { Logger } from '@nestjs/common';

export interface ChapaConfig {
  secretKey: string;
  mode: 'test';
  apiBaseUrl: string;
  callbackUrl?: string;
  returnUrl?: string;
  webhookSecret?: string;
}

const logger = new Logger('ChapaConfig');

const TEST_KEY_PREFIX = 'CHASECK_TEST_';
const MASKED_SUFFIX_LEN = 4;

function maskKey(key: string): string {
  if (key.length <= TEST_KEY_PREFIX.length + MASKED_SUFFIX_LEN) return '****';
  return `${TEST_KEY_PREFIX}${'*'.repeat(8)}${key.slice(-MASKED_SUFFIX_LEN)}`;
}

/**
 * Validates and returns Chapa configuration from environment variables.
 * Called at module initialization — throws on misconfiguration so the
 * process fails fast rather than silently misrouting payments.
 *
 * Live Mode is explicitly blocked: this project must not process real
 * money until a separate production safeguard is implemented and approved.
 */
export function loadChapaConfig(): ChapaConfig {
  const secretKey = process.env.CHAPA_SECRET_KEY ?? '';
  const mode = process.env.CHAPA_MODE ?? 'test';

  if (!secretKey) {
    throw new Error(
      'CHAPA_SECRET_KEY is required when PAYMENT_PROVIDER=chapa. ' +
        'Set it in your environment — never commit this value.',
    );
  }

  if (mode === 'live') {
    throw new Error(
      'CHAPA_MODE=live is not permitted in this project. ' +
        'Live Mode requires a separate production approval and safeguard. ' +
        'Use CHAPA_MODE=test.',
    );
  }

  if (mode !== 'test') {
    throw new Error(`CHAPA_MODE must be "test". Got: "${mode}".`);
  }

  if (!secretKey.startsWith(TEST_KEY_PREFIX)) {
    throw new Error(
      `CHAPA_SECRET_KEY does not have the expected Test Mode prefix (${TEST_KEY_PREFIX}...). ` +
        `Current key starts with: "${secretKey.slice(0, 10)}...". ` +
        'Check that you are using the Test Mode key from the Chapa dashboard.',
    );
  }

  const apiBaseUrl =
    process.env.CHAPA_API_BASE_URL ?? 'https://api.chapa.co/v1';
  const callbackUrl = process.env.CHAPA_CALLBACK_URL || undefined;
  const returnUrl = process.env.CHAPA_RETURN_URL || undefined;
  const webhookSecret = process.env.CHAPA_WEBHOOK_SECRET || undefined;

  if (!webhookSecret) {
    logger.warn(
      'CHAPA_WEBHOOK_SECRET is not set — webhook endpoint will reject all incoming webhooks. ' +
        'Set this value to enable webhook-based payment confirmation.',
    );
  }

  logger.log(
    `Chapa configured: mode=test key=${maskKey(secretKey)} base=${apiBaseUrl}`,
  );

  return {
    secretKey,
    mode: 'test',
    apiBaseUrl,
    callbackUrl,
    returnUrl,
    webhookSecret,
  };
}
