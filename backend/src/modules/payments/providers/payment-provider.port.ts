export interface InitiatePaymentInput {
  orderId: string;
  amount: number;
  currency: string;
  merchantReference: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  callbackUrl?: string;
  returnUrl?: string;
}

export interface InitiatePaymentResult {
  providerRef: string;
  checkoutUrl: string;
  expiresAt: Date;
}

export interface TransactionStatusResult {
  providerRef: string;
  merchantReference: string;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED' | 'EXPIRED' | 'UNKNOWN';
  amount?: number;
  currency?: string;
  rawResponse: Record<string, unknown>;
}

export interface InitiateRefundInput {
  providerRef: string;
  merchantReference: string;
  amount: number;
  reason: string;
  idempotencyKey: string;
}

export interface InitiateRefundResult {
  success: boolean;
  refundRef?: string;
  status: 'REFUND_PENDING' | 'REFUNDED' | 'REFUND_FAILED';
  rawResponse: Record<string, unknown>;
}

export interface RefundStatusResult {
  refundRef: string;
  status: 'REFUND_PENDING' | 'REFUNDED' | 'REFUND_FAILED' | 'REFUND_UNKNOWN';
  rawResponse: Record<string, unknown>;
}

export abstract class PaymentProviderPort {
  abstract initiatePayment(
    input: InitiatePaymentInput,
  ): Promise<InitiatePaymentResult>;

  abstract getTransactionStatus(
    merchantReference: string,
  ): Promise<TransactionStatusResult>;

  abstract initiateRefund(
    input: InitiateRefundInput,
  ): Promise<InitiateRefundResult>;

  abstract getRefundStatus(refundRef: string): Promise<RefundStatusResult>;
}
