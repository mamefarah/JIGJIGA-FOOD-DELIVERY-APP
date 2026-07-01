import { RestaurantNotificationService } from '../restaurant-notification.service';

const makeOrder = (overrides = {}) => ({
  id: 'order-1',
  orderNumber: 'JFD-001',
  restaurantId: 'rest-1',
  deliveryAddress: 'Zone A, Jigjiga',
  restaurant: {
    name: 'Test Kitchen',
    phone: '+251900000001',
    whatsappPhone: '+251900000001',
  },
  items: [
    { name: 'Chicken Tibs', quantity: 2 },
    { name: 'Injera', quantity: 1 },
  ],
  ...overrides,
});

const makePrisma = (
  order: ReturnType<typeof makeOrder> | null = makeOrder(),
) => ({
  foodOrder: {
    findUnique: jest.fn().mockResolvedValue(order),
    update: jest.fn().mockResolvedValue({}),
  },
  restaurantNotification: {
    create: jest.fn().mockResolvedValue({
      id: 'notif-1',
      status: 'PENDING',
      channel: 'WHATSAPP',
    }),
    update: jest.fn().mockResolvedValue({
      id: 'notif-1',
      status: 'FAILED',
      channel: 'WHATSAPP',
    }),
  },
});

const makeFlags = (enabled = true) => ({
  isEnabled: jest.fn().mockResolvedValue(enabled),
});

const makeAudit = () => ({
  log: jest.fn().mockResolvedValue(undefined),
});

describe('RestaurantNotificationService', () => {
  let service: RestaurantNotificationService;
  let prisma: ReturnType<typeof makePrisma>;
  let flags: ReturnType<typeof makeFlags>;
  let audit: ReturnType<typeof makeAudit>;

  beforeEach(() => {
    jest.resetAllMocks();
    delete process.env.SMS_PROVIDER;
    delete process.env.AFRICASTALKING_API_KEY;
    delete process.env.AFRICASTALKING_USERNAME;
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_FROM_NUMBER;
    prisma = makePrisma();
    flags = makeFlags();
    audit = makeAudit();
    service = new RestaurantNotificationService(
      prisma as any,
      audit as any,
      flags as any,
    );
  });

  it('skips when RESTAURANT_NOTIFICATION_ENABLED flag is off', async () => {
    flags.isEnabled.mockResolvedValue(false);
    await service.notifyRestaurant('order-1');
    expect(prisma.foodOrder.findUnique).not.toHaveBeenCalled();
  });

  it('returns early when order not found', async () => {
    prisma.foodOrder.findUnique.mockResolvedValue(null);
    await service.notifyRestaurant('order-1');
    expect(prisma.restaurantNotification.create).not.toHaveBeenCalled();
  });

  it('creates notification record with WHATSAPP channel when whatsappPhone set', async () => {
    await service.notifyRestaurant('order-1');
    expect(prisma.restaurantNotification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          channel: 'WHATSAPP',
          orderId: 'order-1',
        }),
      }),
    );
  });

  it('creates notification record with SMS channel when no whatsappPhone', async () => {
    prisma.foodOrder.findUnique.mockResolvedValue(
      makeOrder({
        restaurant: {
          name: 'No WA',
          phone: '+251900000002',
          whatsappPhone: null,
        },
      }),
    );
    await service.notifyRestaurant('order-1');
    expect(prisma.restaurantNotification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ channel: 'SMS' }),
      }),
    );
  });

  it('updates order status to RESTAURANT_NOTIFIED regardless of send result', async () => {
    await service.notifyRestaurant('order-1');
    expect(prisma.foodOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'RESTAURANT_NOTIFIED' } }),
    );
  });

  it('marks notification as FAILED when both WhatsApp and SMS stubs return false', async () => {
    await service.notifyRestaurant('order-1');
    expect(prisma.restaurantNotification.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'FAILED' }),
      }),
    );
  });

  it('creates an audit log entry after notification attempt', async () => {
    await service.notifyRestaurant('order-1');
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'RESTAURANT_NOTIFIED',
        orderId: 'order-1',
      }),
    );
  });

  describe("Africa's Talking provider", () => {
    beforeEach(() => {
      process.env.SMS_PROVIDER = 'africas_talking';
      process.env.AFRICASTALKING_API_KEY = 'test-key';
      process.env.AFRICASTALKING_USERNAME = 'sandbox';
    });

    it("marks notification SENT when Africa's Talking returns statusCode 101", async () => {
      prisma.foodOrder.findUnique.mockResolvedValue(
        makeOrder({
          restaurant: {
            name: 'R',
            phone: '+251900000001',
            whatsappPhone: null,
          },
        }),
      );
      prisma.restaurantNotification.update.mockResolvedValue({
        id: 'notif-1',
        status: 'SENT',
        channel: 'SMS',
      });
      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            SMSMessageData: {
              Recipients: [{ statusCode: 101, status: 'Success' }],
            },
          }),
      } as Response);

      await service.notifyRestaurant('order-1');

      expect(prisma.restaurantNotification.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'SENT' }),
        }),
      );
    });

    it("marks notification FAILED when Africa's Talking returns non-101 statusCode", async () => {
      prisma.foodOrder.findUnique.mockResolvedValue(
        makeOrder({
          restaurant: {
            name: 'R',
            phone: '+251900000001',
            whatsappPhone: null,
          },
        }),
      );
      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            SMSMessageData: {
              Recipients: [{ statusCode: 403, status: 'InvalidSenderId' }],
            },
          }),
      } as Response);

      await service.notifyRestaurant('order-1');

      expect(prisma.restaurantNotification.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'FAILED' }),
        }),
      );
    });

    it("marks notification FAILED when Africa's Talking returns HTTP error", async () => {
      prisma.foodOrder.findUnique.mockResolvedValue(
        makeOrder({
          restaurant: {
            name: 'R',
            phone: '+251900000001',
            whatsappPhone: null,
          },
        }),
      );
      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 500,
      } as Response);

      await service.notifyRestaurant('order-1');

      expect(prisma.restaurantNotification.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'FAILED' }),
        }),
      );
    });

    it("marks notification FAILED when Africa's Talking credentials are missing", async () => {
      delete process.env.AFRICASTALKING_API_KEY;
      prisma.foodOrder.findUnique.mockResolvedValue(
        makeOrder({
          restaurant: {
            name: 'R',
            phone: '+251900000001',
            whatsappPhone: null,
          },
        }),
      );

      await service.notifyRestaurant('order-1');

      expect(prisma.restaurantNotification.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'FAILED' }),
        }),
      );
    });
  });

  describe('Twilio provider', () => {
    beforeEach(() => {
      process.env.SMS_PROVIDER = 'twilio';
      process.env.TWILIO_ACCOUNT_SID = 'ACtest';
      process.env.TWILIO_AUTH_TOKEN = 'authtoken';
      process.env.TWILIO_FROM_NUMBER = '+12345678901';
    });

    it('marks notification SENT when Twilio returns status queued', async () => {
      prisma.foodOrder.findUnique.mockResolvedValue(
        makeOrder({
          restaurant: {
            name: 'R',
            phone: '+251900000001',
            whatsappPhone: null,
          },
        }),
      );
      prisma.restaurantNotification.update.mockResolvedValue({
        id: 'notif-1',
        status: 'SENT',
        channel: 'SMS',
      });
      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ status: 'queued', error_message: null }),
      } as Response);

      await service.notifyRestaurant('order-1');

      expect(prisma.restaurantNotification.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'SENT' }),
        }),
      );
    });

    it('marks notification FAILED when Twilio returns status failed', async () => {
      prisma.foodOrder.findUnique.mockResolvedValue(
        makeOrder({
          restaurant: {
            name: 'R',
            phone: '+251900000001',
            whatsappPhone: null,
          },
        }),
      );
      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            status: 'failed',
            error_message: 'Invalid number',
          }),
      } as Response);

      await service.notifyRestaurant('order-1');

      expect(prisma.restaurantNotification.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'FAILED' }),
        }),
      );
    });

    it('marks notification FAILED when Twilio credentials are missing', async () => {
      delete process.env.TWILIO_AUTH_TOKEN;
      prisma.foodOrder.findUnique.mockResolvedValue(
        makeOrder({
          restaurant: {
            name: 'R',
            phone: '+251900000001',
            whatsappPhone: null,
          },
        }),
      );

      await service.notifyRestaurant('order-1');

      expect(prisma.restaurantNotification.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'FAILED' }),
        }),
      );
    });
  });
});
