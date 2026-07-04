import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { MockPaymentAdapter } from './providers/mock-payment.adapter';

/**
 * Demo-only controller that serves a browser-accessible mock payment page.
 *
 * MockPaymentAdapter returns URLs pointing here so the Flutter checkout flow
 * can use the same launchUrl production path without any special casing.
 * This controller must remain no-auth (browser opens it directly) and should
 * only be wired up while MockPaymentAdapter (PAYMENT_PROVIDER=mock) is active.
 *
 * Remove this flow once PAYMENT_PROVIDER is permanently set to "chapa".
 */
@Controller('payments')
export class MockPayController {
  constructor(private readonly adapter: MockPaymentAdapter) {}

  @Get('mock-pay')
  showPage(@Query('ref') ref: string, @Res() res: Response): void {
    if (!ref?.startsWith('MOCK-')) {
      throw new BadRequestException('Invalid mock payment reference.');
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(this.buildPage(ref));
  }

  @Post('mock-confirm')
  confirm(
    @Query('ref') ref: string,
    @Query('outcome') outcome: string,
    @Res() res: Response,
  ): void {
    if (!ref?.startsWith('MOCK-')) {
      throw new BadRequestException('Invalid mock payment reference.');
    }
    const status =
      outcome === 'FAILED'
        ? 'FAILED'
        : outcome === 'EXPIRED'
          ? 'EXPIRED'
          : 'PAID';

    this.adapter.setMockStatus(ref, status);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(this.buildDonePage(ref, status));
  }

  private buildPage(ref: string): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Jigjiga Food — Demo Payment</title>
  <style>
    body { font-family: sans-serif; max-width: 420px; margin: 40px auto; padding: 0 16px; }
    h1 { font-size: 1.4rem; color: #1a1a1a; }
    .badge { display: inline-block; background: #e53e3e; color: #fff;
             font-size: 0.7rem; font-weight: bold; padding: 2px 8px;
             border-radius: 4px; letter-spacing: 0.05em; margin-bottom: 16px; }
    .ref { font-size: 0.8rem; color: #666; word-break: break-all; margin-bottom: 24px; }
    .btn { display: block; width: 100%; padding: 14px;
           font-size: 1rem; font-weight: bold; border: none; border-radius: 8px;
           cursor: pointer; margin-bottom: 12px; }
    .btn-pay { background: #38a169; color: #fff; }
    .btn-fail { background: #e53e3e; color: #fff; }
    .btn-expire { background: #718096; color: #fff; }
    p { font-size: 0.9rem; color: #555; }
  </style>
</head>
<body>
  <span class="badge">DEMO — NOT REAL MONEY</span>
  <h1>eBirr Demo Payment</h1>
  <p class="ref">Ref: ${ref}</p>
  <p>Simulate the payment outcome your app will receive:</p>
  <form method="post" action="/api/v1/payments/mock-confirm?ref=${encodeURIComponent(ref)}&outcome=PAID">
    <button class="btn btn-pay" type="submit">Complete Payment (PAID)</button>
  </form>
  <form method="post" action="/api/v1/payments/mock-confirm?ref=${encodeURIComponent(ref)}&outcome=FAILED">
    <button class="btn btn-fail" type="submit">Fail Payment (FAILED)</button>
  </form>
  <form method="post" action="/api/v1/payments/mock-confirm?ref=${encodeURIComponent(ref)}&outcome=EXPIRED">
    <button class="btn btn-expire" type="submit">Expire Payment (EXPIRED)</button>
  </form>
  <p style="margin-top:24px;font-size:0.75rem;color:#999;">
    After selecting an outcome, return to the app. The backend
    verification worker will detect the result and update the order status.
  </p>
</body>
</html>`;
  }

  private buildDonePage(ref: string, status: string): string {
    const color = status === 'PAID' ? '#38a169' : '#e53e3e';
    const message =
      status === 'PAID'
        ? 'Payment marked as completed. Return to the app to see your order status.'
        : `Payment marked as ${status}. Return to the app to see the result.`;
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Jigjiga Food — Demo Payment ${status}</title>
  <style>
    body { font-family: sans-serif; max-width: 420px; margin: 40px auto; padding: 0 16px; text-align: center; }
    .status { font-size: 2rem; font-weight: bold; color: ${color}; margin: 24px 0; }
    p { font-size: 0.9rem; color: #555; }
    .ref { font-size: 0.75rem; color: #999; }
  </style>
</head>
<body>
  <div class="status">${status}</div>
  <p>${message}</p>
  <p class="ref">Ref: ${ref}</p>
</body>
</html>`;
  }
}
