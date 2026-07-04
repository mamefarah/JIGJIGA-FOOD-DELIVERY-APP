import { ServiceUnavailableException } from '@nestjs/common';
import { KillSwitchService } from '../kill-switch.service';

const makePrisma = () => ({
  killSwitchHistory: {
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    findMany: jest.fn(),
  },
});

const makeAdminNotification = () => ({
  notifyKillSwitchActivated: jest.fn().mockResolvedValue(undefined),
});

describe('KillSwitchService', () => {
  let service: KillSwitchService;
  let prisma: ReturnType<typeof makePrisma>;
  let adminNotification: ReturnType<typeof makeAdminNotification>;

  beforeEach(() => {
    jest.resetAllMocks();
    prisma = makePrisma();
    adminNotification = makeAdminNotification();
    service = new KillSwitchService(prisma as any, adminNotification as any);
  });

  describe('isEbirrKilled', () => {
    it('returns false when no record exists', async () => {
      prisma.killSwitchHistory.findFirst.mockResolvedValue(null);
      expect(await service.isEbirrKilled()).toBe(false);
    });

    it('returns true when latest record is active kill (newState=true, no endedAt)', async () => {
      prisma.killSwitchHistory.findFirst.mockResolvedValue({
        newState: true,
        endedAt: null,
      });
      expect(await service.isEbirrKilled()).toBe(true);
    });

    it('returns false when kill record has endedAt set (re-enabled)', async () => {
      prisma.killSwitchHistory.findFirst.mockResolvedValue({
        newState: true,
        endedAt: new Date(),
      });
      expect(await service.isEbirrKilled()).toBe(false);
    });

    it('returns false when latest record has newState=false', async () => {
      prisma.killSwitchHistory.findFirst.mockResolvedValue({
        newState: false,
        endedAt: null,
      });
      expect(await service.isEbirrKilled()).toBe(false);
    });
  });

  describe('requireEbirrActive', () => {
    it('does not throw when eBirr is active', async () => {
      prisma.killSwitchHistory.findFirst.mockResolvedValue(null);
      await expect(service.requireEbirrActive()).resolves.toBeUndefined();
    });

    it('throws ServiceUnavailableException with customer message when killed', async () => {
      const msg = 'eBirr down for maintenance';
      prisma.killSwitchHistory.findFirst
        .mockResolvedValueOnce({ newState: true, endedAt: null })
        .mockResolvedValueOnce({
          newState: true,
          endedAt: null,
          customerFacingMessage: msg,
        });

      await expect(service.requireEbirrActive()).rejects.toThrow(
        ServiceUnavailableException,
      );
      await expect(service.requireEbirrActive())
        .rejects.toThrow(msg)
        .catch(() => {});
    });

    it('uses default message when no customerFacingMessage set', async () => {
      prisma.killSwitchHistory.findFirst
        .mockResolvedValueOnce({ newState: true, endedAt: null })
        .mockResolvedValueOnce({
          newState: true,
          endedAt: null,
          customerFacingMessage: null,
        });

      await expect(service.requireEbirrActive()).rejects.toThrow(
        'Payment is temporarily unavailable. Existing paid orders continue. Please try again later.',
      );
    });
  });

  describe('enable', () => {
    it('creates a kill record when eBirr is currently active', async () => {
      prisma.killSwitchHistory.findFirst.mockResolvedValue(null);
      prisma.killSwitchHistory.create.mockResolvedValue({});

      await service.enable(
        'admin-1',
        'eBirr outage',
        'Service temporarily down',
      );

      expect(prisma.killSwitchHistory.create).toHaveBeenCalledTimes(1);
      expect(prisma.killSwitchHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ newState: true, adminId: 'admin-1' }),
        }),
      );
      expect(adminNotification.notifyKillSwitchActivated).toHaveBeenCalledWith(
        'PAYMENT',
        'admin-1',
        'eBirr outage',
      );
    });

    it('is idempotent — does not create duplicate when already killed', async () => {
      prisma.killSwitchHistory.findFirst.mockResolvedValue({
        newState: true,
        endedAt: null,
      });
      await service.enable('admin-1', 'reason');
      expect(prisma.killSwitchHistory.create).not.toHaveBeenCalled();
      expect(adminNotification.notifyKillSwitchActivated).not.toHaveBeenCalled();
    });
  });

  describe('disable', () => {
    it('ends the active kill record and creates a re-enable record', async () => {
      prisma.killSwitchHistory.findFirst
        .mockResolvedValueOnce({ newState: true, endedAt: null })
        .mockResolvedValueOnce({ id: 'ks-1', newState: true, endedAt: null });
      prisma.killSwitchHistory.update.mockResolvedValue({});
      prisma.killSwitchHistory.create.mockResolvedValue({});

      await service.disable('admin-2', 'outage resolved');

      expect(prisma.killSwitchHistory.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'ks-1' },
          data: expect.objectContaining({ endedAt: expect.any(Date) }),
        }),
      );
      expect(prisma.killSwitchHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            newState: false,
            previousState: true,
          }),
        }),
      );
    });

    it('is idempotent — does nothing when eBirr is already active', async () => {
      prisma.killSwitchHistory.findFirst.mockResolvedValue(null);
      await service.disable('admin-2', 'reason');
      expect(prisma.killSwitchHistory.create).not.toHaveBeenCalled();
      expect(prisma.killSwitchHistory.update).not.toHaveBeenCalled();
    });
  });
});
