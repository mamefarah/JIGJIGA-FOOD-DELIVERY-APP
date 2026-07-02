import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { RefundService, toSafeRefundError } from '../refund.service';
import { PrismaService } from '../../../prisma.service';
import { AuditService } from '../../audit/audit.service';
import { PaymentProviderPort } from '../../payments/providers/payment-provider.port';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { CustomerNotificationService } from '../../notifications/customer-notification.service';

const paidOrder = {
  id: 'order-1',
  status: 'CONFIRMED',
  restaurantId: 'rest-1',
  riderId: null,
  customerId: 'customer-1',
  paymentIntents: [
    {
      id: 'intent-1',
      providerRef: 'REF-001',
      merchantReference: 'JFD-ORDER1-AABBCC',
      amount: 120,
      status: 'PAID',
    },
  ],
};

const mockPrisma = {
  foodOrder: {
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  refund: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
  },
  refundAttempt: { create: jest.fn() },
  paymentIntent: { update: jest.fn() },
  $transaction: jest
    .fn()
    .mockImplementation(
      async (fn: (tx: typeof mockPrisma) => Promise<unknown>) => fn(mockPrisma),
    ),
};

const mockProvider: Partial<PaymentProviderPort> = {
  initiateRefund: jest.fn(),
};

const mockAudit = { log: jest.fn().mockResolvedValue(undefined) };
const mockFlags = {
  isEnabled: jest.fn().mockResolvedValue(true),
  requireEnabled: jest.fn().mockResolvedValue(undefined),
};
const mockNotification = {
  notifyOrderStatusChange: jest.fn().mockResolvedValue(undefined),
};

describe('RefundService', () => {
  let service: RefundService;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockPrisma.foodOrder.findUnique.mockResolvedValue({
      ...paidOrder,
      paymentIntents: [{ ...paidOrder.paymentIntents[0] }],
    });
    mockPrisma.refund.findUnique.mockResolvedValue(null);
    mockPrisma.refund.findFirst.mockResolvedValue(null);
    mockPrisma.refund.create.mockResolvedValue({
      id: 'refund-1',
      idempotencyKey: 'refund:order-1:admin-1',
    });
    (mockProvider.initiateRefund as jest.Mock).mockResolvedValue({
      success: true,
      refundRef: 'REFUND-REF-001',
      status: 'REFUNDED',
      rawResponse: {},
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RefundService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: PaymentProviderPort, useValue: mockProvider },
        { provide: AuditService, useValue: mockAudit },
        { provide: FeatureFlagsService, useValue: mockFlags },
        { provide: CustomerNotificationService, useValue: mockNotification },
      ],
    }).compile();
    service = module.get(RefundService);
  });

  it('initiates a refund successfully', async () => {
    const result = await service.initiateRefund(
      'order-1',
      'admin-1',
      'customer request',
    );
    expect(result.refundId).toBe('refund-1');
    expect(mockAudit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'REFUND_COMPLETED' }),
    );
  });

  it('returns existing refund on duplicate request (idempotency)', async () => {
    mockPrisma.refund.findUnique.mockResolvedValue({
      id: 'existing-refund',
      idempotencyKey: 'refund:order-1:admin-1',
    });
    const result = await service.initiateRefund(
      'order-1',
      'admin-1',
      'customer request',
    );
    expect(result.refundId).toBe('existing-refund');
    expect(mockProvider.initiateRefund).not.toHaveBeenCalled();
  });

  it('rejects refund for non-refundable status', async () => {
    mockPrisma.foodOrder.findUnique.mockResolvedValue({
      ...paidOrder,
      status: 'DELIVERED',
      paymentIntents: [],
    });
    await expect(
      service.initiateRefund('order-1', 'admin-1', 'reason'),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects when order is not found', async () => {
    mockPrisma.foodOrder.findUnique.mockResolvedValue(null);
    await expect(
      service.initiateRefund('missing', 'admin-1', 'reason'),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects refund when payment intent has zero amount (D8)', async () => {
    mockPrisma.foodOrder.findUnique.mockResolvedValue({
      ...paidOrder,
      paymentIntents: [
        {
          id: 'intent-zero',
          providerRef: 'REF-000',
          merchantReference: 'JFD-ORDER1-000000',
          amount: 0,
          status: 'PAID',
        },
      ],
    });
    await expect(
      service.initiateRefund('order-1', 'admin-1', 'reason'),
    ).rejects.toThrow(BadRequestException);
  });

  describe('duplicate and excess prevention across admins', () => {
    it('rejects when the order was already refunded (any admin)', async () => {
      mockPrisma.refund.findFirst.mockResolvedValue({
        id: 'done-refund',
        status: 'REFUNDED',
        idempotencyKey: 'refund:order-1:admin-OTHER',
      });
      await expect(
        service.initiateRefund('order-1', 'admin-1', 'reason'),
      ).rejects.toThrow('already been refunded');
      expect(mockProvider.initiateRefund).not.toHaveBeenCalled();
    });

    it('rejects when another admin has an active pending refund', async () => {
      mockPrisma.refund.findFirst.mockResolvedValue({
        id: 'other-admins-refund',
        status: 'REFUND_PENDING',
        idempotencyKey: 'refund:order-1:admin-OTHER',
      });
      await expect(
        service.initiateRefund('order-1', 'admin-1', 'reason'),
      ).rejects.toThrow('another admin');
      expect(mockProvider.initiateRefund).not.toHaveBeenCalled();
    });

    it('returns idempotently when this admin already has the pending refund', async () => {
      mockPrisma.refund.findFirst.mockResolvedValue({
        id: 'my-pending-refund',
        status: 'REFUND_PENDING',
        idempotencyKey: 'refund:order-1:admin-1',
      });
      const result = await service.initiateRefund(
        'order-1',
        'admin-1',
        'reason',
      );
      expect(result.refundId).toBe('my-pending-refund');
      expect(mockProvider.initiateRefund).not.toHaveBeenCalled();
    });
  });

  describe('retry after failed initiation', () => {
    it('reuses the failed refund record instead of creating a duplicate', async () => {
      mockPrisma.refund.findUnique.mockResolvedValue({
        id: 'failed-refund',
        status: 'REFUND_FAILED',
        idempotencyKey: 'refund:order-1:admin-1',
      });

      const result = await service.initiateRefund(
        'order-1',
        'admin-1',
        'retry',
      );

      expect(result.refundId).toBe('failed-refund');
      expect(mockPrisma.refund.create).not.toHaveBeenCalled();
      expect(mockPrisma.refund.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'failed-refund' },
          data: expect.objectContaining({ status: 'REFUND_PENDING' }),
        }),
      );
      expect(mockProvider.initiateRefund).toHaveBeenCalled();
    });
  });

  describe('status mirroring and notifications', () => {
    it('mirrors REFUNDED onto the payment intent and notifies the customer', async () => {
      await service.initiateRefund('order-1', 'admin-1', 'reason');

      expect(mockPrisma.paymentIntent.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'intent-1' },
          data: { status: 'REFUNDED' },
        }),
      );
      expect(mockNotification.notifyOrderStatusChange).toHaveBeenCalledWith(
        'order-1',
        'REFUNDED',
      );
    });

    it('REFUND_PENDING initiation audits REFUND_INITIATED and does not notify yet', async () => {
      (mockProvider.initiateRefund as jest.Mock).mockResolvedValue({
        success: true,
        refundRef: 'REFUND-REF-002',
        status: 'REFUND_PENDING',
        rawResponse: {},
      });

      await service.initiateRefund('order-1', 'admin-1', 'reason');

      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'REFUND_INITIATED' }),
      );
      expect(mockPrisma.paymentIntent.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: 'REFUND_PENDING' } }),
      );
      expect(mockNotification.notifyOrderStatusChange).not.toHaveBeenCalled();
    });

    it('failed initiation keeps the intent PAID, notifies failure, and sanitizes attempt errors', async () => {
      (mockProvider.initiateRefund as jest.Mock).mockRejectedValue(
        new Error('ECONNRESET raw provider body {"secret":"leak"}'),
      );

      await service.initiateRefund('order-1', 'admin-1', 'reason');

      expect(mockPrisma.paymentIntent.update).not.toHaveBeenCalled();
      expect(mockNotification.notifyOrderStatusChange).toHaveBeenCalledWith(
        'order-1',
        'REFUND_FAILED',
      );
      const attemptErrors = mockPrisma.refundAttempt.create.mock.calls
        .map((c: [{ data: { error?: string } }]) => c[0].data.error)
        .filter(Boolean);
      expect(attemptErrors.length).toBeGreaterThan(0);
      for (const e of attemptErrors) {
        expect(e).toContain('REFUND_PROVIDER_ERROR');
        expect(e).not.toContain('ECONNRESET');
        expect(e).not.toContain('leak');
      }
    });
  });

  describe('resolveRefund — auditable manual reconciliation', () => {
    const pendingRefund = {
      id: 'refund-1',
      status: 'REFUND_PENDING',
      paymentIntentId: 'intent-1',
      paymentIntent: { id: 'intent-1', orderId: 'order-1' },
    };

    it('marks REFUNDED across refund, intent, and order with audit + notification', async () => {
      mockPrisma.refund.findUnique.mockResolvedValue(pendingRefund);

      const result = await service.resolveRefund(
        'refund-1',
        'admin-2',
        'REFUNDED',
        'Verified payout in Chapa dashboard ref R-1',
      );

      expect(result).toEqual({ refundId: 'refund-1', status: 'REFUNDED' });
      expect(mockPrisma.refund.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'REFUNDED' }),
        }),
      );
      expect(mockPrisma.paymentIntent.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: 'REFUNDED' } }),
      );
      expect(mockPrisma.foodOrder.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: 'REFUNDED' } }),
      );
      expect(mockPrisma.refundAttempt.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            rawResponse: expect.objectContaining({
              manualResolution: 'REFUNDED',
              resolvedBy: 'admin-2',
            }),
          }),
        }),
      );
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'REFUND_COMPLETED',
          actorId: 'admin-2',
          metadata: expect.objectContaining({ manualReconciliation: true }),
        }),
      );
      expect(mockNotification.notifyOrderStatusChange).toHaveBeenCalledWith(
        'order-1',
        'REFUNDED',
      );
    });

    it('REFUND_FAILED returns the intent to PAID so retry stays possible', async () => {
      mockPrisma.refund.findUnique.mockResolvedValue(pendingRefund);

      await service.resolveRefund(
        'refund-1',
        'admin-2',
        'REFUND_FAILED',
        'Provider dashboard shows payout rejected',
      );

      expect(mockPrisma.paymentIntent.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: 'PAID' } }),
      );
      expect(mockPrisma.foodOrder.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: 'REFUND_FAILED' } }),
      );
      expect(mockNotification.notifyOrderStatusChange).toHaveBeenCalledWith(
        'order-1',
        'REFUND_FAILED',
      );
    });

    it('rejects resolution of a refund that is not REFUND_PENDING', async () => {
      mockPrisma.refund.findUnique.mockResolvedValue({
        ...pendingRefund,
        status: 'REFUNDED',
      });
      await expect(
        service.resolveRefund('refund-1', 'admin-2', 'REFUNDED', 'valid note'),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects resolution without a meaningful note', async () => {
      await expect(
        service.resolveRefund('refund-1', 'admin-2', 'REFUNDED', 'ok'),
      ).rejects.toThrow('resolution note');
    });

    it('rejects resolution of a missing refund', async () => {
      mockPrisma.refund.findUnique.mockResolvedValue(null);
      await expect(
        service.resolveRefund('nope', 'admin-2', 'REFUNDED', 'valid note'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  it('generates daily risk summary', async () => {
    const summary = await service.getDailyRiskSummary(new Date('2026-06-26'));
    expect(summary).toHaveProperty('totalRefunds');
    expect(summary).toHaveProperty('suspiciousAdmins');
    expect(summary).toHaveProperty('postPickupFlags');
  });
});

describe('toSafeRefundError', () => {
  it('keeps internal ALL_CAPS codes', () => {
    expect(toSafeRefundError(new Error('CHAPA_TIMEOUT'))).toBe('CHAPA_TIMEOUT');
  });

  it('replaces raw exception text', () => {
    expect(toSafeRefundError(new Error('provider said: {...}'))).toBe(
      'REFUND_PROVIDER_ERROR',
    );
    expect(toSafeRefundError('string')).toBe('REFUND_PROVIDER_ERROR');
  });
});
