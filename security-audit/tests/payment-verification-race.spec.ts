/**
 * REDTEAM verification test — F2 (payment-verification worker "atomic claim"
 * is a no-op).
 *
 * PaymentVerificationWorker.verify()'s "claim" does an `updateMany` whose
 * `where` filters on `status: 'AWAITING_VERIFICATION'` but whose `data` never
 * changes `status` — so a second concurrent call to `verify()` for the SAME
 * intentId also matches and also gets `count === 1`. This test calls
 * `verify()` twice concurrently for one intent and shows both calls proceed
 * past the "claim" and both call the provider + both fire notifications —
 * i.e. no mutual exclusion actually occurs.
 *
 * All Prisma/provider/notification dependencies are mocked; no real DB or
 * network call is made.
 */
import { PaymentVerificationWorker } from '../../backend/src/modules/payments/payment-verification.worker';

describe('F2 — payment-verification worker claim is not mutually exclusive (reproduction)', () => {
  it('two concurrent verify() calls for the same intentId both pass the "atomic claim" and both notify', async () => {
    const prisma = {
      paymentIntent: {
        // The real bug: this updateMany's `data` never flips `status` away
        // from AWAITING_VERIFICATION, so every concurrent caller matching
        // the `where` clause gets count: 1 — there is no real exclusion.
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({
          id: 'intent-1',
          amount: 100,
        }),
      },
      paymentVerificationAttempt: { create: jest.fn().mockResolvedValue({}) },
      $transaction: jest.fn().mockImplementation(async (fn: any) =>
        fn({
          paymentIntent: { update: jest.fn().mockResolvedValue({}) },
          foodOrder: { update: jest.fn().mockResolvedValue({}) },
        }),
      ),
    };

    const provider = {
      getTransactionStatus: jest.fn().mockResolvedValue({
        providerRef: 'PREF-1',
        merchantReference: 'MREF-1',
        status: 'PAID',
        amount: 100,
        currency: 'ETB',
        rawResponse: {},
      }),
    };

    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const customerNotification = {
      notifyOrderStatusChange: jest.fn().mockResolvedValue(undefined),
    };
    const restaurantNotification = {
      notifyRestaurant: jest.fn().mockResolvedValue(undefined),
    };
    const adminNotification = {
      notifyVerificationStuck: jest.fn().mockResolvedValue(undefined),
    };

    const worker = new PaymentVerificationWorker(
      prisma as any,
      provider as any,
      audit as any,
      customerNotification as any,
      restaurantNotification as any,
      adminNotification as any,
    );

    // Two "concurrent" verify() calls for the exact same intent, simulating
    // either an overlapping @Interval firing or a second backend replica.
    await Promise.all([
      worker.verify('intent-1', 'MREF-1', 'order-1'),
      worker.verify('intent-1', 'MREF-1', 'order-1'),
    ]);

    // CONFIRMED F2: the "claim" did not prevent the second call from also
    // proceeding — both calls hit the provider and both fired the
    // restaurant/customer notifications, i.e. one payment confirmation
    // produces duplicate restaurant SMS + duplicate customer notifications.
    expect(provider.getTransactionStatus).toHaveBeenCalledTimes(2);
    expect(customerNotification.notifyOrderStatusChange).toHaveBeenCalledTimes(2);
    expect(restaurantNotification.notifyRestaurant).toHaveBeenCalledTimes(2);
  });
});
