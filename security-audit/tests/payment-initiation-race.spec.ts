/**
 * REDTEAM verification test — F1 (payment-initiation concurrency).
 *
 * Reproduces the check-then-act race in PaymentIntentService.initiatePayment:
 * two "concurrent" calls for the same order both read `findFirst` before
 * either call has committed its `$transaction`, so both proceed to call the
 * payment provider and both create a PaymentIntent row.
 *
 * No real database or network is used — Prisma and the provider are fully
 * mocked. This test asserts CURRENT (buggy) behavior: it should start
 * FAILING once a fix (DB constraint / advisory lock / serialized check) is
 * applied, at which point it should be replaced with a test asserting only
 * one provider call occurs.
 */
import { PaymentIntentService } from '../../backend/src/modules/payments/payment-intent.service';

const baseOrder = {
  id: 'order-1',
  status: 'PENDING_PAYMENT',
  totalAmount: 120,
  customer: {
    userId: 'user-1',
    user: { name: 'Test User', email: 't@example.com', phone: '+251900000000' },
  },
};

describe('F1 — payment-initiation concurrency (reproduction)', () => {
  it('two concurrent initiatePayment calls for the same order both call the provider and both create a PaymentIntent (no DB-level exclusion)', async () => {
    let activeIntentCommitted = false;

    const prisma = {
      foodOrder: {
        findUnique: jest.fn().mockResolvedValue(baseOrder),
        update: jest.fn().mockResolvedValue({}),
      },
      paymentIntent: {
        // Simulates the race window: neither call sees a committed intent
        // yet, because both read `findFirst` before either transaction below
        // has run.
        findFirst: jest.fn().mockImplementation(() =>
          Promise.resolve(activeIntentCommitted ? { approvedUrl: 'x' } : null),
        ),
        count: jest.fn().mockResolvedValue(0),
      },
      $transaction: jest.fn().mockImplementation(async (fn: any) => {
        const result = await fn({
          paymentIntent: {
            create: jest.fn().mockImplementation((args: any) => {
              activeIntentCommitted = true; // commit happens AFTER both reads
              return Promise.resolve({ id: `intent-${Math.random()}`, ...args.data });
            }),
          },
          foodOrder: { update: jest.fn().mockResolvedValue({}) },
        });
        return result;
      }),
    };

    const provider = {
      initiatePayment: jest.fn().mockResolvedValue({
        providerRef: 'REF',
        checkoutUrl: 'https://chapa.mock/pay',
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      }),
    };

    const killSwitch = { requirePaymentActive: jest.fn().mockResolvedValue(undefined) };
    const flags = { requireEnabled: jest.fn().mockResolvedValue(undefined) };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };

    const service = new PaymentIntentService(
      prisma as any,
      provider as any,
      killSwitch as any,
      flags as any,
      audit as any,
    );

    // Simulate two near-simultaneous requests (double-tap / two tabs) by
    // starting both before either's `findFirst` result is used to gate the
    // other — i.e. genuinely concurrent, not sequential-awaited.
    const [resultA, resultB] = await Promise.all([
      service.initiatePayment('order-1', 'user-1'),
      service.initiatePayment('order-1', 'user-1'),
    ]);

    // CONFIRMED F1: both calls reach the provider — i.e. two Chapa checkout
    // sessions get created for one order, and two PaymentIntent rows would
    // be inserted, because nothing in initiatePayment() serializes the
    // check-then-act against a concurrent caller.
    expect(provider.initiatePayment).toHaveBeenCalledTimes(2);
    expect(resultA.intentId).not.toBe(resultB.intentId);
  });
});
