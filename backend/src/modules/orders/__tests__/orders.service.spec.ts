import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { OrdersService } from '../orders.service';
import { PrismaService } from '../../../prisma.service';
import { AuditService } from '../../audit/audit.service';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { RestaurantNotificationService } from '../../notifications/restaurant-notification.service';
import { CustomerNotificationService } from '../../notifications/customer-notification.service';

// ─── Shared fixtures ──────────────────────────────────────────────────────────

const customer = { id: 'cust-1' };
const restaurant = {
  id: 'rest-1',
  isActive: true,
  isOpen: true,
  commissionRate: { toNumber: () => 0.1 },
};
const menuItem = {
  id: 'item-1',
  name: 'Tibs',
  price: 100,
  isAvailable: true,
};

function makeMockPrisma(overrides: Record<string, unknown> = {}) {
  return {
    customerProfile: { findUnique: jest.fn().mockResolvedValue(customer) },
    restaurant: { findUnique: jest.fn().mockResolvedValue(restaurant) },
    menuItem: { findMany: jest.fn().mockResolvedValue([menuItem]) },
    riderProfile: { findUnique: jest.fn() },
    foodOrder: {
      create: jest
        .fn()
        .mockResolvedValue({ id: 'order-1', orderNumber: 'JFD-1' }),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
    unitEconomics: { upsert: jest.fn() },
    paymentIntent: { findFirst: jest.fn(), update: jest.fn() },
    $transaction: jest
      .fn()
      .mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          foodOrder: {
            create: jest
              .fn()
              .mockResolvedValue({ id: 'order-1', orderNumber: 'JFD-1' }),
          },
          auditLog: { create: jest.fn() },
        }),
      ),
    ...overrides,
  };
}

const mockAudit = { log: jest.fn().mockResolvedValue(undefined) };
const mockFlags = { requireEnabled: jest.fn().mockResolvedValue(undefined) };
const mockRestaurantNotification = { notifyRestaurant: jest.fn() };
const mockCustomerNotification = {
  notifyOrderStatusChange: jest.fn(),
  notifyRiderNewDelivery: jest.fn(),
};

async function buildService(prismaOverrides: Record<string, unknown> = {}) {
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      OrdersService,
      { provide: PrismaService, useValue: makeMockPrisma(prismaOverrides) },
      { provide: AuditService, useValue: mockAudit },
      { provide: FeatureFlagsService, useValue: mockFlags },
      {
        provide: RestaurantNotificationService,
        useValue: mockRestaurantNotification,
      },
      {
        provide: CustomerNotificationService,
        useValue: mockCustomerNotification,
      },
    ],
  }).compile();

  return module.get<OrdersService>(OrdersService);
}

// ─── createOrder ─────────────────────────────────────────────────────────────

describe('OrdersService.createOrder', () => {
  const validDto = {
    restaurantId: 'rest-1',
    deliveryAddress: '123 Main St',
    deliveryLat: 9.33,
    deliveryLng: 42.12,
    items: [{ menuItemId: 'item-1', quantity: 2 }],
  };

  it('rejects an order when the restaurant is closed', async () => {
    const svc = await buildService({
      restaurant: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ ...restaurant, isOpen: false }),
      },
    });
    await expect(svc.createOrder('user-1', validDto)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects an order when the restaurant is inactive', async () => {
    const svc = await buildService({
      restaurant: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ ...restaurant, isActive: false }),
      },
    });
    await expect(svc.createOrder('user-1', validDto)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects menu items that belong to a different restaurant', async () => {
    // findMany returns empty because the category filter excludes cross-restaurant items
    const svc = await buildService({
      menuItem: { findMany: jest.fn().mockResolvedValue([]) },
    });
    await expect(svc.createOrder('user-1', validDto)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects duplicate menu item IDs in a single order', async () => {
    const svc = await buildService();
    const dtoWithDupes = {
      ...validDto,
      items: [
        { menuItemId: 'item-1', quantity: 1 },
        { menuItemId: 'item-1', quantity: 2 },
      ],
    };
    await expect(
      svc.createOrder('user-1', dtoWithDupes),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('throws NotFoundException when customer profile does not exist', async () => {
    const svc = await buildService({
      customerProfile: { findUnique: jest.fn().mockResolvedValue(null) },
    });
    await expect(svc.createOrder('user-1', validDto)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('creates an order and returns orderId + orderNumber', async () => {
    const svc = await buildService();
    const result = await svc.createOrder('user-1', validDto);
    expect(result.orderId).toBeDefined();
    expect(result.orderNumber).toBeDefined();
  });
});

// ─── getMyOrder (ownership) ───────────────────────────────────────────────────

describe('OrdersService.getMyOrder', () => {
  it('throws ForbiddenException when order belongs to a different customer', async () => {
    const svc = await buildService({
      foodOrder: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'order-1',
          customerId: 'OTHER-customer',
          items: [],
          restaurant: { name: 'X', address: 'Y' },
          paymentIntents: [],
        }),
      },
    });
    await expect(svc.getMyOrder('order-1', 'user-1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('returns the order when the customer owns it', async () => {
    const svc = await buildService({
      foodOrder: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'order-1',
          customerId: 'cust-1',
          items: [],
          restaurant: { name: 'X', address: 'Y' },
          paymentIntents: [],
        }),
      },
    });
    const result = await svc.getMyOrder('order-1', 'user-1');
    expect(result.id).toBe('order-1');
  });
});

// ─── getRiderOrder (ownership) ────────────────────────────────────────────────

describe('OrdersService.getRiderOrder', () => {
  it('throws ForbiddenException when order is not assigned to this rider', async () => {
    const svc = await buildService({
      riderProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'rider-1' }),
      },
      foodOrder: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'order-1',
          riderId: 'OTHER-rider',
          items: [],
          restaurant: { name: 'X', address: 'Y', lat: 0, lng: 0 },
        }),
      },
    });
    await expect(
      svc.getRiderOrder('order-1', 'user-rider-1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('returns the order when assigned to this rider', async () => {
    const svc = await buildService({
      riderProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'rider-1' }),
      },
      foodOrder: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'order-1',
          riderId: 'rider-1',
          items: [],
          restaurant: { name: 'X', address: 'Y', lat: 0, lng: 0 },
        }),
      },
    });
    const result = await svc.getRiderOrder('order-1', 'user-rider-1');
    expect(result.id).toBe('order-1');
  });
});

// ─── updateOrderStatus (rider status transitions) ─────────────────────────────

describe('OrdersService.updateOrderStatus', () => {
  const baseOrder = {
    id: 'order-1',
    riderId: 'rider-1',
    status: 'RIDER_ASSIGNED',
  };

  function buildRiderSvc(orderStatus: string) {
    return buildService({
      riderProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'rider-1' }),
      },
      foodOrder: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ ...baseOrder, status: orderStatus }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    });
  }

  it('allows RIDER_ASSIGNED -> RIDER_ACCEPTED', async () => {
    const svc = await buildRiderSvc('RIDER_ASSIGNED');
    await expect(
      svc.updateOrderStatus('order-1', 'user-1', 'RIDER_ACCEPTED'),
    ).resolves.toBeUndefined();
  });

  it('blocks skipping RIDER_ACCEPTED -> DELIVERED (must go through PICKED_UP/ON_THE_WAY)', async () => {
    const svc = await buildRiderSvc('RIDER_ACCEPTED');
    await expect(
      svc.updateOrderStatus('order-1', 'user-1', 'DELIVERED'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks illegal transition RIDER_ASSIGNED -> DELIVERED', async () => {
    const svc = await buildRiderSvc('RIDER_ASSIGNED');
    await expect(
      svc.updateOrderStatus('order-1', 'user-1', 'DELIVERED'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
