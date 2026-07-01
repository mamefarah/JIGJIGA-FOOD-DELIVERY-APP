import { Injectable } from '@nestjs/common';
import { createHash, createHmac, timingSafeEqual } from 'crypto';

@Injectable()
export class ChapaSignatureService {
  /**
   * Validates a Chapa webhook signature using HMAC-SHA256.
   * Uses crypto.timingSafeEqual to prevent timing attacks.
   *
   * Chapa sends: x-chapa-signature: HMAC-SHA256(rawBody, webhookSecret)
   */
  isValidSignature(
    rawBody: Buffer,
    receivedSignature: string,
    webhookSecret: string,
  ): boolean {
    if (!receivedSignature || !webhookSecret) return false;

    const expected = createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');

    const expectedBuf = Buffer.from(expected, 'utf8');
    const receivedBuf = Buffer.from(receivedSignature, 'utf8');

    if (expectedBuf.length !== receivedBuf.length) return false;

    return timingSafeEqual(expectedBuf, receivedBuf);
  }

  /** SHA-256 hash of payload bytes for deduplication */
  payloadHash(rawBody: Buffer): string {
    return createHash('sha256').update(rawBody).digest('hex');
  }
}
