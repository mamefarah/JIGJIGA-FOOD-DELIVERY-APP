import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { RefundService } from '../refund.service';
import { PrismaService } from '../../../prisma.service';
import { AuditService } from '../../audit/audit.service';
import { PaymentProviderPort } from '../../payments/providers/payment-provider.port';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { AdminNotificationService } from '../../notifications/admin-notification.service';

const paidOrder = {
  id: 'order-1',
  orderNumber: 'JFD-001',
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
    findUnique: jest.fn().mockResolvedValue(paidOrder),
    update: jest.fn(),
  },
  refund: {
    findUnique: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockResolvedValue({
      id: 'refund-1',
      idempotencyKey: 'refund:order-1:admin-1',
    }),
    update: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(1),
  },
  refundAttempt: { create: jest.fn() },
  $transaction: jest
    .fn()
    .mockImplementation(
      async (fn: (tx: typeof mockPrisma) => Promise<unknown>) => fn(mockPrisma),
    ),
};

const mockProvider: Partial<PaymentProviderPort> = {
  initiateRefund: jest.fn().mockResolvedValue({
    success: true,
    refundRef: 'REFUND-REF-001',
    status: 'REFUNDED',
    rawResponse: {},
  }),
};

const mockAudit = { log: jest.fn().mockResolvedValue(undefined) };
const mockFlags = {
  isEnabled: jest.fn().mockResolvedValue(true),
  requireEnabled: jest.fn().mockResolvedValue(undefined),
};
const mockAdminNotification = {
  notifyRefundFailed: jest.fn().mockResolvedValue(undefined),
  notifySuspiciousRefund: jest.fn().mockResolvedValue(undefined),
  notifyRefundRiskThreshold: jest.fn().mockResolvedValue(undefined),
};

describe('RefundService', () => {
  let service: RefundService;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockPrisma.foodOrder.findUnique.mockResolvedValue({
      ...paidOrder,
      paymentIntents: [
        {
          id: 'intent-1',
          providerRef: 'REF-001',
          merchantReference: 'JFD-ORDER1-AABBCC',
          amount: 120,
          status: 'PAID',
        },
      ],
    });
    mockPrisma.refund.findUnique.mockResolvedValue(null);
    mockPrisma.refund.count.mockResolvedValue(1);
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
        { provide: AdminNotificationService, useValue: mockAdminNotification },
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

  it('generates daily risk summary', async () => {
    const summary = await service.getDailyRiskSummary(new Date('2026-06-26'));
    expect(summary).toHaveProperty('totalRefunds');
    expect(summary).toHaveProperty('suspiciousAdmins');
    expect(summary).toHaveProperty('postPickupFlags');
  });

  describe('admin alerts (PRD-v2.1 §10)', () => {
    it('alerts admins when the refund fails after retries', async () => {
      (mockProvider.initiateRefund as jest.Mock).mockResolvedValue({
        success: false,
        status: 'REFUND_FAILED',
        rawResponse: {},
      });

      await service.initiateRefund('order-1', 'admin-1', 'reason');

      expect(mockAdminNotification.notifyRefundFailed).toHaveBeenCalledWith(
        'order-1',
        'JFD-001',
        'refund-1',
      );
    });

    it('does not alert refund-failed when the refund succeeds', async () => {
      await service.initiateRefund('order-1', 'admin-1', 'reason');
      expect(mockAdminNotification.notifyRefundFailed).not.toHaveBeenCalled();
    });

    it('alerts admins on a suspicious post-pickup refund', async () => {
      mockPrisma.foodOrder.findUnique.mockResolvedValue({
        ...paidOrder,
        status: 'ON_THE_WAY',
      });

      await service.initiateRefund('order-1', 'admin-1', 'reason');

      expect(mockAdminNotification.notifySuspiciousRefund).toHaveBeenCalledWith(
        'order-1',
        'JFD-001',
        'ON_THE_WAY',
      );
    });

    it('does not alert suspicious refund for a normal pre-pickup status', async () => {
      await service.initiateRefund('order-1', 'admin-1', 'reason');
      expect(mockAdminNotification.notifySuspiciousRefund).not.toHaveBeenCalled();
    });

    it('alerts admins when the daily refund threshold is exceeded', async () => {
      mockPrisma.refund.count.mockResolvedValue(4);

      await service.initiateRefund('order-1', 'admin-1', 'reason');

      expect(mockAdminNotification.notifyRefundRiskThreshold).toHaveBeenCalledWith(
        'admin-1',
        4,
      );
    });

    it('does not alert risk threshold when at or below the daily limit', async () => {
      mockPrisma.refund.count.mockResolvedValue(3);
      await service.initiateRefund('order-1', 'admin-1', 'reason');
      expect(mockAdminNotification.notifyRefundRiskThreshold).not.toHaveBeenCalled();
    });
  });
});
