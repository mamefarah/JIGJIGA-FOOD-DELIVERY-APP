import { Injectable, Logger } from '@nestjs/common';
import {
  CancelTransactionInput,
  CancelTransactionResult,
  EbirrProviderPort,
  InitiatePaymentInput,
  InitiatePaymentResult,
  TransactionStatusResult,
} from './ebirr-provider.port';

/**
 * Mock eBirr adapter for development and testing.
 * Replace with LiveEbirrAdapter once sandbox credentials are confirmed
 * by eBirr merchant support (PRD §14).
 *
 * Configure MOCK_EBIRR_DEFAULT_STATUS env var to control default outcome:
 *   PAID | FAILED | EXPIRED | PENDING (default: PAID)
 */
@Injectable()
export class MockEbirrAdapter extends EbirrProviderPort {
  private readonly logger = new Logger(MockEbirrAdapter.name);
  private readonly store = new Map<string, TransactionStatusResult>();

  initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentResult> {
    const ref = `MOCK-${input.idempotencyKey}-${Date.now()}`;
    const defaultStatus = (process.env.MOCK_EBIRR_DEFAULT_STATUS ??
      'PAID') as TransactionStatusResult['status'];

    this.store.set(ref, {
      providerRef: ref,
      status: defaultStatus,
      rawResponse: { mock: true, idempotencyKey: input.idempotencyKey },
    });

    this.logger.log(
      `[MOCK] Initiated payment ref=${ref} orderId=${input.orderId}`,
    );

    const baseUrl =
      process.env.MOCK_PAYMENT_BASE_URL ?? 'http://localhost:3000';
    return Promise.resolve({
      providerRef: ref,
      approvedUrl: `${baseUrl}/api/v1/payments/mock-pay?ref=${ref}`,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    });
  }

  getTransactionStatus(providerRef: string): Promise<TransactionStatusResult> {
    const stored = this.store.get(providerRef);
    if (!stored) {
      return Promise.resolve({
        providerRef,
        status: 'UNKNOWN',
        rawResponse: { mock: true, reason: 'not found' },
      });
    }
    this.logger.log(
      `[MOCK] Status check ref=${providerRef} => ${stored.status}`,
    );
    return Promise.resolve(stored);
  }

  cancelTransaction(
    input: CancelTransactionInput,
  ): Promise<CancelTransactionResult> {
    this.logger.log(`[MOCK] Cancel ref=${input.providerRef}`);
    return Promise.resolve({
      success: true,
      providerRef: `REFUND-${input.providerRef}`,
      rawResponse: { mock: true, idempotencyKey: input.idempotencyKey },
    });
  }

  /** Test helper: override the stored status for a given ref */
  setMockStatus(
    providerRef: string,
    status: TransactionStatusResult['status'],
  ): void {
    const existing = this.store.get(providerRef);
    if (existing) existing.status = status;
  }
}
