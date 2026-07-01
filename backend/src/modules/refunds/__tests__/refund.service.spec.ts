import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { RefundService } from '../refund.service';
import { PrismaService } from '../../../prisma.service';
import { AuditService } from '../../audit/audit.service';
import { EbirrProviderPort } from '../../payments/ebirr/ebirr-provider.port';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';

const paidOrder = {
  id: 'order-1',
  status: 'CONFIRMED',
  restaurantId: 'rest-1',
  riderId: null,
  customerId: 'customer-1',
  paymentIntents: [{ id: 'intent-1', providerRef: 'REF-001', amount: 120 }],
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
  },
  refundAttempt: { create: jest.fn() },
  $transaction: jest
    .fn()
    .mockImplementation(
      async (fn: (tx: typeof mockPrisma) => Promise<unknown>) => fn(mockPrisma),
    ),
};

const mockProvider: Partial<EbirrProviderPort> = {
  cancelTransaction: jest.fn().mockResolvedValue({
    success: true,
    providerRef: 'REFUND-REF-001',
    rawResponse: {},
  }),
};

const mockAudit = { log: jest.fn().mockResolvedValue(undefined) };
const mockFlags = {
  isEnabled: jest.fn().mockResolvedValue(true),
  requireEnabled: jest.fn().mockResolvedValue(undefined),
};

describe('RefundService', () => {
  let service: RefundService;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockPrisma.foodOrder.findUnique.mockResolvedValue({
      ...paidOrder,
      paymentIntents: [{ id: 'intent-1', providerRef: 'REF-001', amount: 120 }],
    });
    mockPrisma.refund.findUnique.mockResolvedValue(null);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RefundService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: EbirrProviderPort, useValue: mockProvider },
        { provide: AuditService, useValue: mockAudit },
        { provide: FeatureFlagsService, useValue: mockFlags },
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
    expect(mockProvider.cancelTransaction).not.toHaveBeenCalled();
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
        { id: 'intent-zero', providerRef: 'REF-000', amount: 0 },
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
});
