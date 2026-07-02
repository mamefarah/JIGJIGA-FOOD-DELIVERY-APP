import { Test, TestingModule } from '@nestjs/testing';
import { PaymentVerificationWorker } from '../payment-verification.worker';
import { PrismaService } from '../../../prisma.service';
import { AuditService } from '../../audit/audit.service';
import { PaymentProviderPort } from '../providers/payment-provider.port';
import { CustomerNotificationService } from '../../notifications/customer-notification.service';
import { RestaurantNotificationService } from '../../notifications/restaurant-notification.service';

const makePrisma = () => ({
  paymentIntent: {
    updateMany: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
  },
  paymentVerificationAttempt: { create: jest.fn() },
  foodOrder: { update: jest.fn() },
  $transaction: jest.fn().mockImplementation((fn: (tx: unknown) => unknown) =>
    fn({
      paymentIntent: { update: jest.fn() },
      foodOrder: { update: jest.fn() },
    }),
  ),
});

const makeProvider = () => ({
  initiatePayment: jest.fn(),
  getTransactionStatus: jest.fn(),
  initiateRefund: jest.fn(),
  getRefundStatus: jest.fn(),
});

const makeAudit = () => ({ log: jest.fn() });

const makeCustomerNotification = () => ({
  notifyOrderStatusChange: jest.fn(),
});

const makeRestaurantNotification = () => ({
  notifyRestaurant: jest.fn(),
});

describe('PaymentVerificationWorker', () => {
  let worker: PaymentVerificationWorker;
  let prisma: ReturnType<typeof makePrisma>;
  let provider: ReturnType<typeof makeProvider>;
  let audit: ReturnType<typeof makeAudit>;
  let customerNotification: ReturnType<typeof makeCustomerNotification>;
  let restaurantNotification: ReturnType<typeof makeRestaurantNotification>;

  const NOW = new Date('2026-07-02T10:00:00.000Z');
  const CAPTURED_AT = new Date('2026-07-02T09:59:00.000Z');
  const INTENT_ID = 'intent-abc-123';
  const ORDER_ID = 'order-xyz-456';
  const MERCHANT_REF = 'JFD-abcd1234-ef5678901234';

  beforeEach(async () => {
    jest.useFakeTimers().setSystemTime(NOW);

    prisma = makePrisma();
    provider = makeProvider();
    audit = makeAudit();
    customerNotification = makeCustomerNotification();
    restaurantNotification = makeRestaurantNotification();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentVerificationWorker,
        { provide: PrismaService, useValue: prisma },
        { provide: PaymentProviderPort, useValue: provider },
        { provide: AuditService, useValue: audit },
        {
          provide: CustomerNotificationService,
          useValue: customerNotification,
        },
        {
          provide: RestaurantNotificationService,
          useValue: restaurantNotification,
        },
      ],
    }).compile();

    worker = module.get(PaymentVerificationWorker);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('verify — atomic claim via compare-and-swap', () => {
    it('processes intent when updatedAt matches (claim succeeds)', async () => {
      prisma.paymentIntent.updateMany.mockResolvedValue({ count: 1 });
      provider.getTransactionStatus.mockResolvedValue({
        providerRef: MERCHANT_REF,
        merchantReference: MERCHANT_REF,
        status: 'PAID',
        amount: 150,
        currency: 'ETB',
        rawResponse: {},
      });
      prisma.paymentVerificationAttempt.create.mockResolvedValue({});
      prisma.paymentIntent.findUnique.mockResolvedValue({
        id: INTENT_ID,
        amount: '150.00',
        status: 'AWAITING_VERIFICATION',
      });

      await worker.verify(INTENT_ID, MERCHANT_REF, ORDER_ID, CAPTURED_AT);

      expect(prisma.paymentIntent.updateMany).toHaveBeenCalledWith({
        where: {
          id: INTENT_ID,
          status: 'AWAITING_VERIFICATION',
          updatedAt: CAPTURED_AT,
        },
        data: { updatedAt: NOW },
      });
      expect(provider.getTransactionStatus).toHaveBeenCalledWith(MERCHANT_REF);
      expect(audit.log).toHaveBeenCalled();
    });

    it('skips processing when updatedAt does not match (concurrent worker took the claim)', async () => {
      prisma.paymentIntent.updateMany.mockResolvedValue({ count: 0 });

      await worker.verify(INTENT_ID, MERCHANT_REF, ORDER_ID, CAPTURED_AT);

      expect(provider.getTransactionStatus).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('marks order CONFIRMED and notifies on PAID status', async () => {
      prisma.paymentIntent.updateMany.mockResolvedValue({ count: 1 });
      provider.getTransactionStatus.mockResolvedValue({
        providerRef: MERCHANT_REF,
        merchantReference: MERCHANT_REF,
        status: 'PAID',
        amount: 200,
        currency: 'ETB',
        rawResponse: {},
      });
      prisma.paymentVerificationAttempt.create.mockResolvedValue({});
      prisma.paymentIntent.findUnique.mockResolvedValue({
        id: INTENT_ID,
        amount: '200.00',
        status: 'AWAITING_VERIFICATION',
      });

      await worker.verify(INTENT_ID, MERCHANT_REF, ORDER_ID, CAPTURED_AT);

      expect(customerNotification.notifyOrderStatusChange).toHaveBeenCalledWith(
        ORDER_ID,
        'CONFIRMED',
      );
      expect(restaurantNotification.notifyRestaurant).toHaveBeenCalledWith(
        ORDER_ID,
      );
    });

    it('marks PAYMENT_FAILED and notifies on FAILED status without calling restaurant', async () => {
      prisma.paymentIntent.updateMany.mockResolvedValue({ count: 1 });
      provider.getTransactionStatus.mockResolvedValue({
        providerRef: MERCHANT_REF,
        merchantReference: MERCHANT_REF,
        status: 'FAILED',
        rawResponse: {},
      });
      prisma.paymentVerificationAttempt.create.mockResolvedValue({});
      prisma.paymentIntent.findUnique.mockResolvedValue({
        id: INTENT_ID,
        amount: '200.00',
        status: 'AWAITING_VERIFICATION',
      });

      await worker.verify(INTENT_ID, MERCHANT_REF, ORDER_ID, CAPTURED_AT);

      expect(customerNotification.notifyOrderStatusChange).toHaveBeenCalledWith(
        ORDER_ID,
        'PAYMENT_FAILED',
      );
      expect(restaurantNotification.notifyRestaurant).not.toHaveBeenCalled();
    });

    it('fails with AMOUNT_MISMATCH when provider amount differs from intent', async () => {
      prisma.paymentIntent.updateMany.mockResolvedValue({ count: 1 });
      provider.getTransactionStatus.mockResolvedValue({
        providerRef: MERCHANT_REF,
        merchantReference: MERCHANT_REF,
        status: 'PAID',
        amount: 999, // wrong amount
        currency: 'ETB',
        rawResponse: {},
      });
      prisma.paymentVerificationAttempt.create.mockResolvedValue({});
      prisma.paymentIntent.findUnique.mockResolvedValue({
        id: INTENT_ID,
        amount: '150.00',
        status: 'AWAITING_VERIFICATION',
      });

      await worker.verify(INTENT_ID, MERCHANT_REF, ORDER_ID, CAPTURED_AT);

      const txCall = prisma.$transaction.mock.calls[0][0];
      const txMock = {
        paymentIntent: { update: jest.fn() },
        foodOrder: { update: jest.fn() },
      };
      await txCall(txMock);
      expect(txMock.paymentIntent.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ failureCode: 'AMOUNT_MISMATCH' }),
        }),
      );
    });
  });

  describe('expire — final check before timeout', () => {
    it('calls getTransactionStatus before expiring and processes PAID result', async () => {
      provider.getTransactionStatus.mockResolvedValue({
        providerRef: MERCHANT_REF,
        merchantReference: MERCHANT_REF,
        status: 'PAID',
        amount: 150,
        currency: 'ETB',
        rawResponse: {},
      });
      // claim in verify will succeed
      prisma.paymentIntent.updateMany.mockResolvedValue({ count: 1 });
      prisma.paymentVerificationAttempt.create.mockResolvedValue({});
      prisma.paymentIntent.findUnique.mockResolvedValue({
        id: INTENT_ID,
        amount: '150.00',
        status: 'AWAITING_VERIFICATION',
      });

      // Trigger expire via runVerificationCycle with timed-out intent
      const timedOutIntent = {
        id: INTENT_ID,
        orderId: ORDER_ID,
        merchantReference: MERCHANT_REF,
        providerRef: null,
        updatedAt: CAPTURED_AT,
        createdAt: new Date(NOW.getTime() - 40 * 60 * 1000), // 40 min ago
        status: 'AWAITING_VERIFICATION',
      };
      prisma.paymentIntent.findMany.mockResolvedValue([timedOutIntent]);

      await worker.runVerificationCycle();

      // Final check should have run
      expect(provider.getTransactionStatus).toHaveBeenCalledWith(MERCHANT_REF);
      // And verify should have processed the PAID result
      expect(restaurantNotification.notifyRestaurant).toHaveBeenCalledWith(
        ORDER_ID,
      );
    });

    it('expires normally when final check returns non-PAID status', async () => {
      provider.getTransactionStatus.mockResolvedValue({
        providerRef: MERCHANT_REF,
        merchantReference: MERCHANT_REF,
        status: 'FAILED',
        rawResponse: {},
      });
      prisma.paymentIntent.updateMany.mockResolvedValue({ count: 1 });
      prisma.foodOrder.update.mockResolvedValue({});

      const timedOutIntent = {
        id: INTENT_ID,
        orderId: ORDER_ID,
        merchantReference: MERCHANT_REF,
        providerRef: null,
        updatedAt: CAPTURED_AT,
        createdAt: new Date(NOW.getTime() - 40 * 60 * 1000),
        status: 'AWAITING_VERIFICATION',
      };
      prisma.paymentIntent.findMany.mockResolvedValue([timedOutIntent]);

      await worker.runVerificationCycle();

      expect(prisma.paymentIntent.updateMany).toHaveBeenCalledWith({
        where: {
          id: INTENT_ID,
          status: 'AWAITING_VERIFICATION',
          updatedAt: CAPTURED_AT,
        },
        data: { status: 'EXPIRED', failedAt: NOW },
      });
    });

    it('expires normally even when final provider check throws', async () => {
      provider.getTransactionStatus.mockRejectedValue(new Error('timeout'));
      prisma.paymentIntent.updateMany.mockResolvedValue({ count: 1 });
      prisma.foodOrder.update.mockResolvedValue({});

      const timedOutIntent = {
        id: INTENT_ID,
        orderId: ORDER_ID,
        merchantReference: MERCHANT_REF,
        providerRef: null,
        updatedAt: CAPTURED_AT,
        createdAt: new Date(NOW.getTime() - 40 * 60 * 1000),
        status: 'AWAITING_VERIFICATION',
      };
      prisma.paymentIntent.findMany.mockResolvedValue([timedOutIntent]);

      await worker.runVerificationCycle();

      expect(prisma.paymentIntent.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { status: 'EXPIRED', failedAt: NOW },
        }),
      );
    });

    it('skips expire when another worker already changed the status', async () => {
      provider.getTransactionStatus.mockResolvedValue({
        status: 'FAILED',
        providerRef: MERCHANT_REF,
        merchantReference: MERCHANT_REF,
        rawResponse: {},
      });
      // Claim returns 0 (another worker expired first)
      prisma.paymentIntent.updateMany.mockResolvedValue({ count: 0 });

      const timedOutIntent = {
        id: INTENT_ID,
        orderId: ORDER_ID,
        merchantReference: MERCHANT_REF,
        providerRef: null,
        updatedAt: CAPTURED_AT,
        createdAt: new Date(NOW.getTime() - 40 * 60 * 1000),
        status: 'AWAITING_VERIFICATION',
      };
      prisma.paymentIntent.findMany.mockResolvedValue([timedOutIntent]);

      await worker.runVerificationCycle();

      // foodOrder.update should NOT be called when count=0
      expect(prisma.foodOrder.update).not.toHaveBeenCalled();
    });
  });
});
