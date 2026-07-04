import { ReconciliationScheduler } from '../reconciliation.scheduler';

const makeUnresolvedIntent = (overrides: Record<string, unknown> = {}) => ({
  id: 'intent-1',
  orderId: 'order-1',
  providerRef: 'PREF-1',
  order: { orderNumber: 'JFD-001' },
  ...overrides,
});

const makePrisma = (intents: ReturnType<typeof makeUnresolvedIntent>[] = []) => ({
  paymentIntent: {
    findMany: jest.fn().mockResolvedValue(intents),
  },
  paymentVerificationAttempt: {
    create: jest.fn().mockResolvedValue({}),
  },
  $transaction: jest.fn(async (fn: any) =>
    fn({
      paymentIntent: { update: jest.fn().mockResolvedValue({}) },
      foodOrder: { update: jest.fn().mockResolvedValue({}) },
    }),
  ),
});

const makeProvider = (status: string = 'FAILED') => ({
  getTransactionStatus: jest.fn().mockResolvedValue({
    providerRef: 'PREF-1',
    merchantReference: 'MREF-1',
    status,
    rawResponse: {},
  }),
});

const makeAudit = () => ({ log: jest.fn().mockResolvedValue({}) });
const makeCustomerNotification = () => ({
  notifyOrderStatusChange: jest.fn().mockResolvedValue(undefined),
});
const makeAdminNotification = () => ({
  notifyLateConfirmedPayment: jest.fn().mockResolvedValue(undefined),
});

function makeScheduler(
  intents: ReturnType<typeof makeUnresolvedIntent>[] = [],
  providerStatus = 'FAILED',
) {
  const prisma = makePrisma(intents);
  const provider = makeProvider(providerStatus);
  const audit = makeAudit();
  const customerNotification = makeCustomerNotification();
  const adminNotification = makeAdminNotification();
  const scheduler = new ReconciliationScheduler(
    prisma as any,
    provider as any,
    audit as any,
    customerNotification as any,
    adminNotification as any,
  );
  return { scheduler, prisma, provider, audit, customerNotification, adminNotification };
}

describe('ReconciliationScheduler', () => {
  beforeEach(() => jest.clearAllMocks());

  describe('sweep', () => {
    it('does nothing extra when the provider still reports unresolved', async () => {
      const { scheduler, adminNotification, customerNotification } =
        makeScheduler([makeUnresolvedIntent()], 'FAILED');
      const result = await scheduler.sweep();
      expect(result).toEqual({ checked: 1, lateConfirmed: 0 });
      expect(adminNotification.notifyLateConfirmedPayment).not.toHaveBeenCalled();
      expect(customerNotification.notifyOrderStatusChange).not.toHaveBeenCalled();
    });

    it('fires the late-confirmed admin alert when the provider now reports PAID', async () => {
      const { scheduler, adminNotification, customerNotification } =
        makeScheduler([makeUnresolvedIntent()], 'PAID');
      const result = await scheduler.sweep();

      expect(result).toEqual({ checked: 1, lateConfirmed: 1 });
      expect(adminNotification.notifyLateConfirmedPayment).toHaveBeenCalledWith(
        'order-1',
        'JFD-001',
      );
      expect(customerNotification.notifyOrderStatusChange).toHaveBeenCalledWith(
        'order-1',
        'REFUND_REQUIRED',
      );
    });

    it('continues checking remaining intents when one throws', async () => {
      const { scheduler, provider, adminNotification } = makeScheduler(
        [makeUnresolvedIntent({ id: 'intent-1' }), makeUnresolvedIntent({ id: 'intent-2' })],
        'PAID',
      );
      provider.getTransactionStatus
        .mockRejectedValueOnce(new Error('provider down'))
        .mockResolvedValueOnce({
          providerRef: 'PREF-1',
          merchantReference: 'MREF-1',
          status: 'PAID',
          rawResponse: {},
        });

      const result = await scheduler.sweep();

      expect(result.checked).toBe(2);
      expect(result.lateConfirmed).toBe(1);
      expect(adminNotification.notifyLateConfirmedPayment).toHaveBeenCalledTimes(1);
    });
  });
});
