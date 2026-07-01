/**
 * Provider interface for eBirr Merchant API.
 *
 * All integration assumptions (endpoint paths, auth header format,
 * callback availability, reversal eligibility) are PROVISIONAL until
 * confirmed in writing by eBirr merchant support (PRD §5.3, §14).
 *
 * Use MockEbirrAdapter for all development and testing until confirmation
 * is received. Do not mark live integration complete without sandbox validation.
 */
export interface InitiatePaymentInput {
  orderId: string;
  amount: number;
  currency: string;
  idempotencyKey: string;
  callbackUrl?: string;
}

export interface InitiatePaymentResult {
  providerRef: string;
  approvedUrl: string;
  expiresAt: Date;
}

export interface TransactionStatusResult {
  providerRef: string;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED' | 'UNKNOWN';
  rawResponse: Record<string, unknown>;
}

export interface CancelTransactionInput {
  providerRef: string;
  amount: number;
  reason: string;
  idempotencyKey: string;
}

export interface CancelTransactionResult {
  success: boolean;
  providerRef?: string;
  rawResponse: Record<string, unknown>;
}

export abstract class EbirrProviderPort {
  abstract initiatePayment(
    input: InitiatePaymentInput,
  ): Promise<InitiatePaymentResult>;
  abstract getTransactionStatus(
    providerRef: string,
  ): Promise<TransactionStatusResult>;
  abstract cancelTransaction(
    input: CancelTransactionInput,
  ): Promise<CancelTransactionResult>;
}
