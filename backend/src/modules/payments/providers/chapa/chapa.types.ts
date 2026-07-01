export interface ChapaInitializeRequest {
  amount: number;
  currency: string;
  tx_ref: string;
  email?: string;
  first_name?: string;
  last_name?: string;
  phone_number?: string;
  callback_url?: string;
  return_url?: string;
  title?: string;
  description?: string;
  customization?: {
    title?: string;
    description?: string;
  };
}

export interface ChapaInitializeResponse {
  message: string;
  status: string;
  data?: {
    checkout_url: string;
  };
}

export interface ChapaVerifyResponse {
  message: string;
  status: string;
  data?: {
    first_name?: string;
    last_name?: string;
    email?: string;
    phone_number?: string;
    currency?: string;
    amount?: number;
    charge?: number;
    mode?: string;
    method?: string;
    type?: string;
    status?: string;
    reference?: string;
    tx_ref?: string;
    customization?: Record<string, unknown>;
    created_at?: string;
    updated_at?: string;
  };
}

export interface ChapaRefundRequest {
  tx_ref: string;
  amount?: number;
  reason?: string;
}

export interface ChapaRefundResponse {
  message: string;
  status: string;
  data?: {
    tx_ref?: string;
    refund_ref?: string;
    status?: string;
  };
}

export interface ChapaWebhookPayload {
  event?: string;
  tx_ref?: string;
  reference?: string;
  status?: string;
  amount?: number;
  currency?: string;
  [key: string]: unknown;
}
