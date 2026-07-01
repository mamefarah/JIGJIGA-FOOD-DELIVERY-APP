import { Injectable, Logger } from '@nestjs/common';
import {
  InitiatePaymentInput,
  InitiatePaymentResult,
  InitiateRefundInput,
  InitiateRefundResult,
  PaymentProviderPort,
  RefundStatusResult,
  TransactionStatusResult,
} from './payment-provider.port';

/**
 * Mock payment adapter for development and demo mode.
 * Set MOCK_PAYMENT_DEFAULT_STATUS to control default outcome:
 *   PAID | FAILED | EXPIRED | PENDING (default: PAID)
 *
 * This adapter must never be used in production.
 */
@Injectable()
export class MockPaymentAdapter extends PaymentProviderPort {
  private readonly logger = new Logger(MockPaymentAdapter.name);
  private readonly txStore = new Map<string, TransactionStatusResult>();
  private readonly refundStore = new Map<string, RefundStatusResult>();

  initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentResult> {
    const defaultStatus = (process.env.MOCK_PAYMENT_DEFAULT_STATUS ??
      process.env.MOCK_EBIRR_DEFAULT_STATUS ??
      'PAID') as TransactionStatusResult['status'];

    this.txStore.set(input.merchantReference, {
      providerRef: input.merchantReference,
      merchantReference: input.merchantReference,
      status: defaultStatus,
      amount: input.amount,
      currency: input.currency,
      rawResponse: { mock: true },
    });

    this.logger.log(
      `[MOCK] Initiated payment ref=${input.merchantReference} orderId=${input.orderId}`,
    );

    const baseUrl =
      process.env.MOCK_PAYMENT_BASE_URL ?? 'http://localhost:3000';
    return Promise.resolve({
      providerRef: input.merchantReference,
      checkoutUrl: `${baseUrl}/api/v1/payments/mock-pay?ref=${input.merchantReference}`,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    });
  }

  getTransactionStatus(
    merchantReference: string,
  ): Promise<TransactionStatusResult> {
    const stored = this.txStore.get(merchantReference);
    if (!stored) {
      return Promise.resolve({
        providerRef: merchantReference,
        merchantReference,
        status: 'UNKNOWN',
        rawResponse: { mock: true, reason: 'not found' },
      });
    }
    this.logger.log(
      `[MOCK] Status check ref=${merchantReference} => ${stored.status}`,
    );
    return Promise.resolve(stored);
  }

  initiateRefund(input: InitiateRefundInput): Promise<InitiateRefundResult> {
    const refundRef = `REFUND-${input.merchantReference}`;
    this.refundStore.set(refundRef, {
      refundRef,
      status: 'REFUNDED',
      rawResponse: { mock: true, idempotencyKey: input.idempotencyKey },
    });
    this.logger.log(`[MOCK] Refund ref=${input.merchantReference}`);
    return Promise.resolve({
      success: true,
      refundRef,
      status: 'REFUNDED',
      rawResponse: { mock: true, idempotencyKey: input.idempotencyKey },
    });
  }

  getRefundStatus(refundRef: string): Promise<RefundStatusResult> {
    const stored = this.refundStore.get(refundRef);
    return Promise.resolve(
      stored ?? {
        refundRef,
        status: 'REFUND_UNKNOWN',
        rawResponse: { mock: true, reason: 'not found' },
      },
    );
  }

  /** Test helper: override status for a given merchant reference */
  setMockStatus(
    merchantReference: string,
    status: TransactionStatusResult['status'],
  ): void {
    const existing = this.txStore.get(merchantReference);
    if (existing) existing.status = status;
  }
}
