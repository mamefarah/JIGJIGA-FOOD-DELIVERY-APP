import { Logger } from '@nestjs/common';
import { CustomerNotificationService } from '../customer-notification.service';

const makeOrder = (overrides = {}) => ({
  customerId: 'profile-1', // CustomerProfile.id, not User.id
  orderNumber: 'JFD-001',
  ...overrides,
});

const makeProfile = (fcmToken: string | null = 'fcm-token-abc') => ({
  fcmToken,
});

const makePrisma = (
  order: ReturnType<typeof makeOrder> | null = makeOrder(),
  profile: ReturnType<typeof makeProfile> | null = makeProfile(),
) => ({
  foodOrder: {
    findUnique: jest.fn().mockResolvedValue(order),
  },
  customerProfile: {
    findUnique: jest.fn().mockResolvedValue(profile),
  },
  riderProfile: {
    findUnique: jest.fn().mockResolvedValue(profile),
  },
});

const makeFcm = () => ({
  sendToDevice: jest.fn().mockResolvedValue(true),
  sendToMultiple: jest.fn().mockResolvedValue({ success: 1, failure: 0 }),
});

describe('CustomerNotificationService', () => {
  let service: CustomerNotificationService;
  let prisma: ReturnType<typeof makePrisma>;
  let fcm: ReturnType<typeof makeFcm>;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma = makePrisma();
    fcm = makeFcm();
    service = new CustomerNotificationService(prisma as any, fcm as any);
  });

  describe('notifyOrderStatusChange', () => {
    it('sends FCM for CONFIRMED status with correct payload', async () => {
      await service.notifyOrderStatusChange('order-1', 'CONFIRMED');
      expect(fcm.sendToDevice).toHaveBeenCalledWith('fcm-token-abc', {
        title: 'Order Confirmed',
        body: 'Your order has been confirmed and sent to the restaurant.',
        data: {
          orderId: 'order-1',
          orderNumber: 'JFD-001',
          status: 'CONFIRMED',
        },
      });
    });

    it('looks up the customer profile by CustomerProfile.id, not User.id', async () => {
      await service.notifyOrderStatusChange('order-1', 'CONFIRMED');
      expect(prisma.customerProfile.findUnique).toHaveBeenCalledWith({
        where: { id: 'profile-1' },
        select: { fcmToken: true },
      });
    });

    it('logs FCM token retrieval without printing the raw token', async () => {
      const debugSpy = jest.spyOn(Logger.prototype, 'debug');
      await service.notifyOrderStatusChange('order-1', 'CONFIRMED');

      expect(debugSpy).toHaveBeenCalledWith(
        expect.stringContaining(
          'FCM token retrieved for order JFD-001 (customer profile profile-1)',
        ),
      );
      expect(debugSpy.mock.calls.some(([msg]) => String(msg).includes('fcm-token-abc'))).toBe(
        false,
      );

      debugSpy.mockRestore();
    });

    it('does not log token retrieval when the profile has no token', async () => {
      const debugSpy = jest.spyOn(Logger.prototype, 'debug');
      prisma.customerProfile.findUnique.mockResolvedValue(makeProfile(null));

      await service.notifyOrderStatusChange('order-1', 'CONFIRMED');

      expect(debugSpy).not.toHaveBeenCalledWith(
        expect.stringContaining('FCM token retrieved'),
      );
      debugSpy.mockRestore();
    });

    it('sends FCM for PAYMENT_FAILED status', async () => {
      await service.notifyOrderStatusChange('order-1', 'PAYMENT_FAILED');
      expect(fcm.sendToDevice).toHaveBeenCalledWith(
        'fcm-token-abc',
        expect.objectContaining({ title: 'Payment Failed' }),
      );
    });

    it('sends FCM for DELIVERED status', async () => {
      await service.notifyOrderStatusChange('order-1', 'DELIVERED');
      expect(fcm.sendToDevice).toHaveBeenCalledWith(
        'fcm-token-abc',
        expect.objectContaining({ title: 'Order Delivered' }),
      );
    });

    it('sends FCM for REFUNDED status', async () => {
      await service.notifyOrderStatusChange('order-1', 'REFUNDED');
      expect(fcm.sendToDevice).toHaveBeenCalledWith(
        'fcm-token-abc',
        expect.objectContaining({ title: 'Refund Processed' }),
      );
    });

    it('returns early without querying DB when status has no message template', async () => {
      await service.notifyOrderStatusChange('order-1', 'UNKNOWN_STATUS');
      expect(prisma.foodOrder.findUnique).not.toHaveBeenCalled();
      expect(fcm.sendToDevice).not.toHaveBeenCalled();
    });

    it('returns early when order is not found', async () => {
      prisma.foodOrder.findUnique.mockResolvedValue(null);
      await service.notifyOrderStatusChange('order-1', 'CONFIRMED');
      expect(fcm.sendToDevice).not.toHaveBeenCalled();
    });

    it('returns early when customer profile has no FCM token', async () => {
      prisma.customerProfile.findUnique.mockResolvedValue(makeProfile(null));
      await service.notifyOrderStatusChange('order-1', 'CONFIRMED');
      expect(fcm.sendToDevice).not.toHaveBeenCalled();
    });

    it('returns early when customer profile does not exist', async () => {
      prisma.customerProfile.findUnique.mockResolvedValue(null);
      await service.notifyOrderStatusChange('order-1', 'CONFIRMED');
      expect(fcm.sendToDevice).not.toHaveBeenCalled();
    });

    it('does not throw when FCM send fails', async () => {
      fcm.sendToDevice.mockResolvedValue(false);
      await expect(
        service.notifyOrderStatusChange('order-1', 'CONFIRMED'),
      ).resolves.not.toThrow();
    });
  });

  describe('notifyRiderNewDelivery', () => {
    it('sends FCM to rider with new delivery payload', async () => {
      await service.notifyRiderNewDelivery('rider-1', 'order-2', 'JFD-002');
      expect(prisma.riderProfile.findUnique).toHaveBeenCalledWith({
        where: { userId: 'rider-1' },
        select: { fcmToken: true },
      });
      expect(fcm.sendToDevice).toHaveBeenCalledWith('fcm-token-abc', {
        title: 'New Delivery Available',
        body: 'Order #JFD-002 is ready for pickup near you.',
        data: {
          orderId: 'order-2',
          orderNumber: 'JFD-002',
          type: 'NEW_DELIVERY',
        },
      });
    });

    it('returns early when rider has no FCM token', async () => {
      prisma.riderProfile.findUnique.mockResolvedValue({ fcmToken: null });
      await service.notifyRiderNewDelivery('rider-1', 'order-2', 'JFD-002');
      expect(fcm.sendToDevice).not.toHaveBeenCalled();
    });

    it('returns early when rider profile does not exist', async () => {
      prisma.riderProfile.findUnique.mockResolvedValue(null);
      await service.notifyRiderNewDelivery('rider-1', 'order-2', 'JFD-002');
      expect(fcm.sendToDevice).not.toHaveBeenCalled();
    });
  });
});
