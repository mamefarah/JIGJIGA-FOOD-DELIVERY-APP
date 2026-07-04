import { PaymentVerificationWorker } from '../payment-verification.worker';

const NOW = new Date('2026-07-04T12:00:00.000Z');

const makeIntent = (overrides: Record<string, unknown> = {}) => ({
  id: 'intent-1',
  orderId: 'order-1',
  merchantReference: 'MREF-1',
  providerRef: 'PREF-1',
  amount: 100,
  createdAt: NOW,
  stuckAlertSentAt: null,
  ...overrides,
});

const makePrisma = (intents: ReturnType<typeof makeIntent>[] = []) => ({
  paymentIntent: {
    findMany: jest.fn().mockResolvedValue(intents),
    findUnique: jest.fn().mockResolvedValue(intents[0] ?? null),
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
  },
  paymentVerificationAttempt: {
    create: jest.fn().mockResolvedValue({}),
  },
  foodOrder: {
    findUnique: jest.fn().mockResolvedValue({ orderNumber: 'JFD-001' }),
    update: jest.fn().mockResolvedValue({}),
  },
  $transaction: jest.fn(async (fn: any) =>
    fn({
      paymentIntent: { update: jest.fn().mockResolvedValue({}) },
      foodOrder: { update: jest.fn().mockResolvedValue({}) },
    }),
  ),
});

const makeProvider = () => ({
  getTransactionStatus: jest.fn().mockResolvedValue({
    providerRef: 'PREF-1',
    merchantReference: 'MREF-1',
    status: 'PENDING',
    rawResponse: {},
  }),
});

const makeAudit = () => ({ log: jest.fn().mockResolvedValue({}) });
const makeCustomerNotification = () => ({
  notifyOrderStatusChange: jest.fn().mockResolvedValue(undefined),
});
const makeRestaurantNotification = () => ({
  notifyRestaurant: jest.fn().mockResolvedValue(undefined),
});
const makeAdminNotification = () => ({
  notifyVerificationStuck: jest.fn().mockResolvedValue(undefined),
});

function makeWorker(intents: ReturnType<typeof makeIntent>[] = []) {
  const prisma = makePrisma(intents);
  const provider = makeProvider();
  const audit = makeAudit();
  const customerNotification = makeCustomerNotification();
  const restaurantNotification = makeRestaurantNotification();
  const adminNotification = makeAdminNotification();
  const worker = new PaymentVerificationWorker(
    prisma as any,
    provider as any,
    audit as any,
    customerNotification as any,
    restaurantNotification as any,
    adminNotification as any,
  );
  return {
    worker,
    prisma,
    provider,
    audit,
    customerNotification,
    restaurantNotification,
    adminNotification,
  };
}

describe('PaymentVerificationWorker', () => {
  let nowSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    nowSpy = jest.spyOn(Date, 'now').mockReturnValue(NOW.getTime());
  });

  afterEach(() => {
    nowSpy.mockRestore();
  });

  describe('runVerificationCycle — verification-stuck admin alert', () => {
    it('does not alert when the intent is younger than the stuck threshold', async () => {
      nowSpy.mockReturnValue(NOW.getTime() + 60 * 1000); // 1 minute old
      const { worker, adminNotification, prisma } = makeWorker([makeIntent()]);
      await worker.runVerificationCycle();
      expect(adminNotification.notifyVerificationStuck).not.toHaveBeenCalled();
      expect(prisma.paymentIntent.updateMany).not.toHaveBeenCalledWith(
        expect.objectContaining({ data: { stuckAlertSentAt: expect.any(Date) } }),
      );
    });

    it('fires the stuck alert once an intent exceeds the stuck threshold', async () => {
      nowSpy.mockReturnValue(NOW.getTime() + 8 * 60 * 1000); // 8 minutes old
      const { worker, adminNotification, prisma } = makeWorker([makeIntent()]);
      await worker.runVerificationCycle();

      expect(prisma.paymentIntent.updateMany).toHaveBeenCalledWith({
        where: { id: 'intent-1', stuckAlertSentAt: null },
        data: { stuckAlertSentAt: expect.any(Date) },
      });
      expect(adminNotification.notifyVerificationStuck).toHaveBeenCalledWith(
        'order-1',
        'JFD-001',
        8,
      );
    });

    it('does not re-alert once stuckAlertSentAt is already set', async () => {
      nowSpy.mockReturnValue(NOW.getTime() + 8 * 60 * 1000);
      const { worker, adminNotification } = makeWorker([
        makeIntent({ stuckAlertSentAt: new Date(NOW.getTime() + 7 * 60 * 1000) }),
      ]);
      await worker.runVerificationCycle();
      expect(adminNotification.notifyVerificationStuck).not.toHaveBeenCalled();
    });

    it('does not alert twice when another worker already claimed the intent', async () => {
      nowSpy.mockReturnValue(NOW.getTime() + 8 * 60 * 1000);
      const { worker, adminNotification, prisma } = makeWorker([makeIntent()]);
      prisma.paymentIntent.updateMany.mockResolvedValueOnce({ count: 0 });
      await worker.runVerificationCycle();
      expect(adminNotification.notifyVerificationStuck).not.toHaveBeenCalled();
    });

    it('does not alert for an intent that has already timed out (expiry takes precedence)', async () => {
      nowSpy.mockReturnValue(NOW.getTime() + 31 * 60 * 1000); // past 30m timeout
      const { worker, adminNotification, prisma } = makeWorker([makeIntent()]);
      await worker.runVerificationCycle();
      expect(adminNotification.notifyVerificationStuck).not.toHaveBeenCalled();
      expect(prisma.foodOrder.update).toHaveBeenCalledWith({
        where: { id: 'order-1' },
        data: { status: 'EXPIRED' },
      });
    });
  });

  describe('verify', () => {
    it('marks the order CONFIRMED and notifies customer + restaurant on PAID', async () => {
      const { worker, provider, customerNotification, restaurantNotification } =
        makeWorker();
      provider.getTransactionStatus.mockResolvedValue({
        providerRef: 'PREF-1',
        merchantReference: 'MREF-1',
        status: 'PAID',
        amount: 100,
        currency: 'ETB',
        rawResponse: {},
      });

      await worker.verify('intent-1', 'MREF-1', 'order-1');

      expect(customerNotification.notifyOrderStatusChange).toHaveBeenCalledWith(
        'order-1',
        'CONFIRMED',
      );
      expect(restaurantNotification.notifyRestaurant).toHaveBeenCalledWith(
        'order-1',
      );
    });
  });
});
