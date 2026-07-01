import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PaymentIntentService } from '../payment-intent.service';
import { PrismaService } from '../../../prisma.service';
import { AuditService } from '../../audit/audit.service';
import { KillSwitchService } from '../../kill-switch/kill-switch.service';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { PaymentProviderPort } from '../providers/payment-provider.port';

const mockPrisma = {
  foodOrder: { findUnique: jest.fn(), update: jest.fn() },
  paymentIntent: {
    findFirst: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  $transaction: jest.fn(),
};

const mockProvider: Partial<PaymentProviderPort> = {
  initiatePayment: jest.fn().mockResolvedValue({
    providerRef: 'REF-001',
    checkoutUrl: 'https://chapa.mock/pay',
    expiresAt: new Date(Date.now() + 30 * 60 * 1000),
  }),
};

const mockKillSwitch = {
  requirePaymentActive: jest.fn().mockResolvedValue(undefined),
  requireEbirrActive: jest.fn().mockResolvedValue(undefined),
};
const mockFlags = { requireEnabled: jest.fn().mockResolvedValue(undefined) };
const mockAudit = { log: jest.fn().mockResolvedValue(undefined) };

describe('PaymentIntentService', () => {
  let service: PaymentIntentService;

  beforeEach(async () => {
    jest.resetAllMocks();
    mockKillSwitch.requirePaymentActive = jest
      .fn()
      .mockResolvedValue(undefined);
    mockKillSwitch.requireEbirrActive = jest.fn().mockResolvedValue(undefined);
    mockFlags.requireEnabled = jest.fn().mockResolvedValue(undefined);
    (mockProvider.initiatePayment as jest.Mock).mockResolvedValue({
      providerRef: 'REF-001',
      checkoutUrl: 'https://chapa.mock/pay',
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    });
    mockAudit.log = jest.fn().mockResolvedValue(undefined);
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentIntentService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: PaymentProviderPort, useValue: mockProvider },
        { provide: KillSwitchService, useValue: mockKillSwitch },
        { provide: FeatureFlagsService, useValue: mockFlags },
        { provide: AuditService, useValue: mockAudit },
      ],
    }).compile();
    service = module.get(PaymentIntentService);
  });

  describe('initiatePayment', () => {
    const orderId = 'order-1';
    const customerId = 'user-1';
    const baseOrder = {
      id: orderId,
      status: 'PENDING_PAYMENT',
      totalAmount: 120,
      customer: {
        userId: customerId,
        user: {
          name: 'Test User',
          email: 'test@example.com',
          phone: '+251900000000',
        },
      },
    };

    it('returns existing active intent without calling provider', async () => {
      mockPrisma.foodOrder.findUnique.mockResolvedValue(baseOrder);
      mockPrisma.paymentIntent.findFirst.mockResolvedValue({
        id: 'existing-intent',
        approvedUrl: 'https://chapa.mock/pay?existing',
        status: 'AWAITING_VERIFICATION',
      });

      const result = await service.initiatePayment(orderId, customerId);

      expect(result.intentId).toBe('existing-intent');
      expect(mockProvider.initiatePayment).toHaveBeenCalledTimes(0);
    });

    it('creates new intent when none exists', async () => {
      mockPrisma.foodOrder.findUnique.mockResolvedValue(baseOrder);
      mockPrisma.paymentIntent.findFirst.mockResolvedValue(null);
      mockPrisma.paymentIntent.count.mockResolvedValue(0);
      mockPrisma.$transaction.mockImplementation(
        async (fn: (tx: typeof mockPrisma) => Promise<unknown>) => {
          return fn({
            ...mockPrisma,
            paymentIntent: {
              ...mockPrisma.paymentIntent,
              create: jest.fn().mockResolvedValue({
                id: 'new-intent',
                status: 'AWAITING_VERIFICATION',
              }),
            },
            foodOrder: { ...mockPrisma.foodOrder, update: jest.fn() },
          });
        },
      );

      const result = await service.initiatePayment(orderId, customerId);

      expect(mockProvider.initiatePayment).toHaveBeenCalledTimes(1);
      expect(result.checkoutUrl).toBe('https://chapa.mock/pay');
    });

    it('rejects if order belongs to different customer', async () => {
      mockPrisma.foodOrder.findUnique.mockResolvedValue({
        ...baseOrder,
        customer: {
          userId: 'other-user',
          user: { name: 'Other', email: null, phone: null },
        },
      });
      await expect(
        service.initiatePayment(orderId, customerId),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects when kill switch is active', async () => {
      mockKillSwitch.requirePaymentActive.mockRejectedValue(
        new ServiceUnavailableException('Payment unavailable'),
      );
      await expect(
        service.initiatePayment(orderId, customerId),
      ).rejects.toThrow(ServiceUnavailableException);
    });

    it('rejects when eBirr feature flag is disabled', async () => {
      mockFlags.requireEnabled.mockRejectedValue(
        new ServiceUnavailableException('Feature disabled'),
      );
      await expect(
        service.initiatePayment(orderId, customerId),
      ).rejects.toThrow(ServiceUnavailableException);
    });

    it('throws NotFoundException for missing order', async () => {
      mockPrisma.foodOrder.findUnique.mockResolvedValue(null);
      await expect(
        service.initiatePayment(orderId, customerId),
      ).rejects.toThrow(NotFoundException);
    });

    it('duplicate initiation is safe: returns same intent without double-charging (D3)', async () => {
      mockPrisma.foodOrder.findUnique.mockResolvedValue(baseOrder);
      mockPrisma.paymentIntent.findFirst.mockResolvedValue({
        id: 'existing-intent',
        approvedUrl: 'https://chapa.mock/pay?ref=MOCK-001',
        status: 'PENDING_PAYMENT',
      });

      const first = await service.initiatePayment(orderId, customerId);
      const second = await service.initiatePayment(orderId, customerId);

      expect(first.intentId).toBe('existing-intent');
      expect(second.intentId).toBe('existing-intent');
      expect(mockProvider.initiatePayment).not.toHaveBeenCalled();
    });
  });
});
