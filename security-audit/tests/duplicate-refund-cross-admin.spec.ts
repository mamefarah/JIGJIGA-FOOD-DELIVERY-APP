/**
 * REDTEAM verification test — F4 (refund idempotency key scoped per-admin,
 * not per-order).
 *
 * RefundService.initiateRefund derives idempotencyKey as
 * `refund:${orderId}:${adminId}` — two different admins refunding the same
 * order get two different keys, so the idempotency check never fires and
 * both succeed, each triggering a provider refund call for the full amount.
 *
 * All Prisma/provider/notification dependencies are mocked; no real DB or
 * network call is made.
 */
import { RefundService } from '../../backend/src/modules/refunds/refund.service';

const paidOrder = {
  id: 'order-1',
  orderNumber: 'JFD-001',
  status: 'CONFIRMED',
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

describe('F4 — duplicate refund via two different admins (reproduction)', () => {
  it('admin-A and admin-B both successfully refund the same order because idempotencyKey includes adminId', async () => {
    const refundRows = new Map<string, any>();

    const prisma = {
      foodOrder: {
        findUnique: jest.fn().mockResolvedValue(paidOrder),
        update: jest.fn().mockResolvedValue({}),
      },
      refund: {
        findUnique: jest.fn().mockImplementation(({ where: { idempotencyKey } }: any) =>
          Promise.resolve(refundRows.get(idempotencyKey) ?? null),
        ),
        create: jest.fn().mockImplementation(({ data }: any) => {
          const row = { id: `refund-${data.adminId}`, ...data };
          refundRows.set(data.idempotencyKey, row);
          return Promise.resolve(row);
        }),
        update: jest.fn().mockResolvedValue({}),
        count: jest.fn().mockResolvedValue(1),
      },
      refundAttempt: { create: jest.fn().mockResolvedValue({}) },
      $transaction: jest
        .fn()
        .mockImplementation(async (fn: any) => fn(prisma)),
    };

    const provider = {
      initiateRefund: jest.fn().mockResolvedValue({
        success: true,
        refundRef: 'REFUND-REF',
        status: 'REFUNDED',
        rawResponse: {},
      }),
    };

    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const flags = { requireEnabled: jest.fn().mockResolvedValue(undefined) };
    const adminNotification = {
      notifyRefundFailed: jest.fn().mockResolvedValue(undefined),
      notifySuspiciousRefund: jest.fn().mockResolvedValue(undefined),
      notifyRefundRiskThreshold: jest.fn().mockResolvedValue(undefined),
    };

    const service = new RefundService(
      prisma as any,
      provider as any,
      audit as any,
      flags as any,
      adminNotification as any,
    );

    const fromAdminA = await service.initiateRefund(
      'order-1',
      'admin-A',
      'customer changed mind',
    );
    const fromAdminB = await service.initiateRefund(
      'order-1',
      'admin-B',
      'duplicate — should have been blocked',
    );

    // CONFIRMED F4: two distinct Refund rows were created for the same
    // order/payment-intent, and the provider's initiateRefund was called
    // twice for the same underlying payment — nothing in the current
    // idempotency key (scoped to orderId+adminId) blocks a second admin.
    expect(fromAdminA.refundId).not.toBe(fromAdminB.refundId);
    expect(provider.initiateRefund).toHaveBeenCalledTimes(2);
  });
});
