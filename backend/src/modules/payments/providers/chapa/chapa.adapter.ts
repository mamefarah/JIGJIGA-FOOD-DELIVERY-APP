import { Injectable, Logger } from '@nestjs/common';
import {
  InitiatePaymentInput,
  InitiatePaymentResult,
  InitiateRefundInput,
  InitiateRefundResult,
  PaymentProviderPort,
  RefundStatusResult,
  TransactionStatusResult,
} from '../payment-provider.port';
import type { ChapaConfig } from './chapa.config';
import { sanitizeChapaResponse, toSafeChapaErrorCode } from './chapa-sanitizer';
import {
  ChapaInitializeRequest,
  ChapaInitializeResponse,
  ChapaRefundRequest,
  ChapaRefundResponse,
  ChapaVerifyResponse,
} from './chapa.types';

@Injectable()
export class ChapaAdapter extends PaymentProviderPort {
  private readonly logger = new Logger(ChapaAdapter.name);

  constructor(private readonly config: ChapaConfig) {
    super();
  }

  async initiatePayment(
    input: InitiatePaymentInput,
  ): Promise<InitiatePaymentResult> {
    const body: ChapaInitializeRequest = {
      amount: input.amount,
      currency: input.currency,
      tx_ref: input.merchantReference,
      title: 'Jigjiga Food Delivery',
      description: `Order payment — ref ${input.merchantReference}`,
      customization: {
        title: 'Jigjiga Food Delivery',
        description: `Order payment — ref ${input.merchantReference}`,
      },
    };

    if (input.customerEmail) body.email = input.customerEmail;
    if (input.customerName) {
      const parts = input.customerName.split(' ');
      body.first_name = parts[0];
      body.last_name = parts.slice(1).join(' ') || undefined;
    }
    if (input.customerPhone) body.phone_number = input.customerPhone;
    if (input.callbackUrl ?? this.config.callbackUrl)
      body.callback_url = input.callbackUrl ?? this.config.callbackUrl;
    if (input.returnUrl ?? this.config.returnUrl)
      body.return_url = input.returnUrl ?? this.config.returnUrl;

    const res = await this.post<ChapaInitializeResponse>(
      '/transaction/initialize',
      body,
    );

    if (res.status !== 'success' || !res.data?.checkout_url) {
      // Log only the sanitized provider message; throw a safe internal code.
      this.logger.warn(
        `Chapa initialize non-success for tx_ref=${input.merchantReference}: ${String(res.message ?? 'no checkout_url').slice(0, 200)}`,
      );
      throw new Error('CHAPA_INIT_FAILED');
    }

    this.logger.log(
      `Chapa payment initialized tx_ref=${input.merchantReference}`,
    );

    return {
      providerRef: input.merchantReference,
      checkoutUrl: res.data.checkout_url,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    };
  }

  async getTransactionStatus(
    merchantReference: string,
  ): Promise<TransactionStatusResult> {
    const res = await this.get<ChapaVerifyResponse>(
      `/transaction/verify/${encodeURIComponent(merchantReference)}`,
    );

    const data = res.data;
    const chapaStatus = data?.status?.toLowerCase() ?? '';
    const status = this.mapChapaStatus(chapaStatus);

    return {
      providerRef: data?.reference ?? merchantReference,
      merchantReference,
      status,
      amount: data?.amount,
      currency: data?.currency,
      rawResponse: sanitizeChapaResponse(res),
    };
  }

  async initiateRefund(
    input: InitiateRefundInput,
  ): Promise<InitiateRefundResult> {
    const body: ChapaRefundRequest = {
      tx_ref: input.merchantReference,
      amount: input.amount,
      reason: input.reason,
    };

    try {
      const res = await this.post<ChapaRefundResponse>('/refund', body);

      if (res.status === 'success') {
        return {
          success: true,
          refundRef: res.data?.refund_ref ?? res.data?.tx_ref,
          status: 'REFUND_PENDING',
          rawResponse: sanitizeChapaResponse(res),
        };
      }

      this.logger.warn(
        `Chapa refund non-success for tx_ref=${input.merchantReference}: ${String(res.message ?? '').slice(0, 200)}`,
      );
      return {
        success: false,
        status: 'REFUND_FAILED',
        rawResponse: sanitizeChapaResponse(res),
      };
    } catch (err) {
      const code = toSafeChapaErrorCode(err);
      this.logger.error(
        `Chapa refund request failed for tx_ref=${input.merchantReference}: ${code}`,
      );
      return {
        success: false,
        status: 'REFUND_FAILED',
        rawResponse: { errorCode: code, sanitized: true },
      };
    }
  }

  getRefundStatus(refundRef: string): Promise<RefundStatusResult> {
    // Chapa Test Mode may not expose a dedicated refund-status endpoint.
    // This is a documented blocker — verify against Chapa API docs before pilot.
    this.logger.warn(
      `getRefundStatus called for ${refundRef} — Chapa refund status API not confirmed. ` +
        'Returning REFUND_UNKNOWN until endpoint is verified.',
    );
    return Promise.resolve({
      refundRef,
      status: 'REFUND_UNKNOWN',
      rawResponse: {
        note: 'Chapa refund status endpoint not yet confirmed in Test Mode',
      },
    });
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const url = `${this.config.apiBaseUrl}${path}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      // Discard the response body — provider error text must not reach
      // logs, the database, or clients. The status code is enough.
      this.logger.warn(`Chapa POST ${path} returned HTTP ${res.status}`);
      throw new Error(`CHAPA_HTTP_${res.status}`);
    }

    return res.json() as Promise<T>;
  }

  private async get<T>(path: string): Promise<T> {
    const url = `${this.config.apiBaseUrl}${path}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${this.config.secretKey}`,
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      this.logger.warn(`Chapa GET ${path} returned HTTP ${res.status}`);
      throw new Error(`CHAPA_HTTP_${res.status}`);
    }

    return res.json() as Promise<T>;
  }

  private mapChapaStatus(
    chapaStatus: string,
  ): TransactionStatusResult['status'] {
    switch (chapaStatus) {
      case 'success':
        return 'PAID';
      case 'failed':
      case 'failure':
        return 'FAILED';
      case 'pending':
        return 'PENDING';
      case 'cancelled':
      case 'canceled':
        return 'CANCELLED';
      case 'expired':
        return 'EXPIRED';
      default:
        return 'UNKNOWN';
    }
  }
}
