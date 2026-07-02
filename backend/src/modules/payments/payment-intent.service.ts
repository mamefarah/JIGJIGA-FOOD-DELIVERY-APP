import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PaymentStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../prisma.service';
import { AuditService } from '../audit/audit.service';
import { KillSwitchService } from '../kill-switch/kill-switch.service';
import {
  FeatureFlagsService,
  FLAGS,
} from '../feature-flags/feature-flags.service';
import { PaymentProviderPort } from './providers/payment-provider.port';

const ACTIVE_STATUSES: PaymentStatus[] = [
  'PENDING_PAYMENT',
  'AWAITING_VERIFICATION',
];

/** Generate a URL-safe merchant transaction reference. */
function generateMerchantReference(orderId: string): string {
  const orderShort = orderId.replace(/-/g, '').slice(0, 8).toUpperCase();
  const random = randomBytes(6).toString('hex').toUpperCase();
  return `JFD-${orderShort}-${random}`;
}

@Injectable()
export class PaymentIntentService {
  private readonly logger = new Logger(PaymentIntentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: PaymentProviderPort,
    private readonly killSwitch: KillSwitchService,
    private readonly flags: FeatureFlagsService,
    private readonly audit: AuditService,
  ) {}

  async initiatePayment(
    orderId: string,
    customerId: string,
  ): Promise<{ checkoutUrl: string; intentId: string }> {
    await this.flags.requireEnabled(FLAGS.PAYMENT_ENABLED);
    await this.killSwitch.requirePaymentActive();

    const order = await this.prisma.foodOrder.findUnique({
      where: { id: orderId },
      include: {
        customer: { include: { user: true } },
      },
    });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.customer.userId !== customerId)
      throw new BadRequestException('Order does not belong to this customer.');

    if (
      !['CART', 'PENDING_PAYMENT', 'AWAITING_VERIFICATION'].includes(
        order.status,
      )
    ) {
      throw new BadRequestException(
        `Cannot initiate payment for order in status ${order.status}.`,
      );
    }

    const existing = await this.prisma.paymentIntent.findFirst({
      where: { orderId, status: { in: ACTIVE_STATUSES } },
      orderBy: { createdAt: 'desc' },
    });
    if (existing?.approvedUrl) {
      this.logger.log(
        `Returning existing active intent ${existing.id} for order ${orderId}`,
      );
      return { checkoutUrl: existing.approvedUrl, intentId: existing.id };
    }

    const attemptNumber = await this.prisma.paymentIntent.count({
      where: { orderId },
    });
    const idempotencyKey = `${orderId}:${customerId}:${attemptNumber + 1}`;
    const merchantReference = generateMerchantReference(orderId);
    const providerName = process.env.PAYMENT_PROVIDER ?? 'mock';
    const providerMode = process.env.CHAPA_MODE ?? 'test';

    const user = order.customer.user;

    const result = await this.provider.initiatePayment({
      orderId,
      amount: Number(order.totalAmount),
      currency: 'ETB',
      merchantReference,
      customerName: user.name,
      customerEmail: user.email,
      customerPhone: user.phone,
    });

    const intent = await this.prisma.$transaction(async (tx) => {
      const created = await tx.paymentIntent.create({
        data: {
          orderId,
          amount: order.totalAmount,
          idempotencyKey,
          provider: providerName,
          providerMode,
          merchantReference,
          providerRef: result.providerRef,
          approvedUrl: result.checkoutUrl,
          expiresAt: result.expiresAt,
          status: 'AWAITING_VERIFICATION',
          attemptNumber: attemptNumber + 1,
        },
      });
      await tx.foodOrder.update({
        where: { id: orderId },
        data: { status: 'AWAITING_VERIFICATION' },
      });
      return created;
    });

    await this.audit.log({
      action: 'PAYMENT_INITIATED',
      orderId,
      resourceId: intent.id,
      resourceType: 'PaymentIntent',
      after: {
        status: intent.status,
        provider: providerName,
        merchantReference,
      },
    });

    return { checkoutUrl: result.checkoutUrl, intentId: intent.id };
  }

  async getPaymentStatus(orderId: string, customerId: string) {
    const order = await this.prisma.foodOrder.findUnique({
      where: { id: orderId },
      include: {
        customer: true,
        paymentIntents: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.customer.userId !== customerId)
      throw new BadRequestException('Access denied.');

    const intent = order.paymentIntents[0];
    const now = new Date();
    const checkoutExpired = intent?.expiresAt != null && intent.expiresAt < now;

    return {
      orderId: order.id,
      orderStatus: order.status,
      paymentStatus: intent?.status ?? null,
      retryAllowed:
        intent == null ||
        ['PAYMENT_FAILED', 'EXPIRED', 'UNKNOWN'].includes(intent.status),
      checkoutExpired,
      updatedAt: order.updatedAt,
    };
  }

  async getIntentStatus(intentId: string, customerId: string) {
    const intent = await this.prisma.paymentIntent.findUnique({
      where: { id: intentId },
      include: { order: { include: { customer: true } } },
    });
    if (!intent) throw new NotFoundException('Payment intent not found.');
    if (intent.order.customer.userId !== customerId)
      throw new BadRequestException('Access denied.');
    return { status: intent.status, orderId: intent.orderId };
  }
}
