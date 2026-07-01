import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PaymentStatus } from '@prisma/client';
import { PrismaService } from '../../prisma.service';
import { AuditService } from '../audit/audit.service';
import { KillSwitchService } from '../kill-switch/kill-switch.service';
import {
  FeatureFlagsService,
  FLAGS,
} from '../feature-flags/feature-flags.service';
import { EbirrProviderPort } from './ebirr/ebirr-provider.port';

const ACTIVE_STATUSES: PaymentStatus[] = [
  'PENDING_PAYMENT',
  'AWAITING_VERIFICATION',
];

@Injectable()
export class PaymentIntentService {
  private readonly logger = new Logger(PaymentIntentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: EbirrProviderPort,
    private readonly killSwitch: KillSwitchService,
    private readonly flags: FeatureFlagsService,
    private readonly audit: AuditService,
  ) {}

  async initiatePayment(
    orderId: string,
    customerId: string,
  ): Promise<{ approvedUrl: string; intentId: string }> {
    await this.flags.requireEnabled(FLAGS.EBIRR_PAYMENT_ENABLED);
    await this.killSwitch.requireEbirrActive();

    const order = await this.prisma.foodOrder.findUnique({
      where: { id: orderId },
      include: { customer: true },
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
      return { approvedUrl: existing.approvedUrl, intentId: existing.id };
    }

    const attemptNumber = await this.prisma.paymentIntent.count({
      where: { orderId },
    });
    const idempotencyKey = `${orderId}:${customerId}:${attemptNumber + 1}`;

    const result = await this.provider.initiatePayment({
      orderId,
      amount: Number(order.totalAmount),
      currency: 'ETB',
      idempotencyKey,
    });

    const intent = await this.prisma.$transaction(async (tx) => {
      const created = await tx.paymentIntent.create({
        data: {
          orderId,
          amount: order.totalAmount,
          idempotencyKey,
          providerRef: result.providerRef,
          approvedUrl: result.approvedUrl,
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
      after: { status: intent.status, providerRef: result.providerRef },
    });

    return { approvedUrl: result.approvedUrl, intentId: intent.id };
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
