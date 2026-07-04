import { AdminNotificationService } from '../admin-notification.service';

const makeAdmins = (tokens: (string | null)[] = ['admin-token-1']) =>
  tokens.map((fcmToken) => ({ fcmToken }));

const makePrisma = (admins: ReturnType<typeof makeAdmins> = makeAdmins()) => ({
  user: {
    findMany: jest.fn().mockResolvedValue(admins),
  },
});

const makeFcm = () => ({
  sendToDevice: jest.fn().mockResolvedValue(true),
  sendToMultiple: jest.fn().mockResolvedValue({ success: 1, failure: 0 }),
});

describe('AdminNotificationService', () => {
  let service: AdminNotificationService;
  let prisma: ReturnType<typeof makePrisma>;
  let fcm: ReturnType<typeof makeFcm>;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma = makePrisma();
    fcm = makeFcm();
    service = new AdminNotificationService(prisma as any, fcm as any);
  });

  it('queries only active admin/super-admin users with a registered token', async () => {
    await service.notifyVerificationStuck('order-1', 'JFD-001', 7);
    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: {
        role: { in: ['ADMIN', 'SUPER_ADMIN'] },
        isActive: true,
        fcmToken: { not: null },
      },
      select: { fcmToken: true },
    });
  });

  describe('notifyVerificationStuck', () => {
    it('broadcasts a stuck-verification alert', async () => {
      await service.notifyVerificationStuck('order-1', 'JFD-001', 7);
      expect(fcm.sendToMultiple).toHaveBeenCalledWith(
        ['admin-token-1'],
        expect.objectContaining({
          title: 'Payment Verification Stuck',
          data: {
            orderId: 'order-1',
            orderNumber: 'JFD-001',
            type: 'VERIFICATION_STUCK',
          },
        }),
      );
    });
  });

  describe('notifyLateConfirmedPayment', () => {
    it('broadcasts a late-confirmed alert', async () => {
      await service.notifyLateConfirmedPayment('order-1', 'JFD-001');
      expect(fcm.sendToMultiple).toHaveBeenCalledWith(
        ['admin-token-1'],
        expect.objectContaining({
          title: 'Late-Confirmed Payment',
          data: { orderId: 'order-1', orderNumber: 'JFD-001', type: 'LATE_CONFIRMED' },
        }),
      );
    });
  });

  describe('notifyRefundFailed', () => {
    it('broadcasts a refund-failed alert', async () => {
      await service.notifyRefundFailed('order-1', 'JFD-001', 'refund-1');
      expect(fcm.sendToMultiple).toHaveBeenCalledWith(
        ['admin-token-1'],
        expect.objectContaining({
          title: 'Refund Failed',
          data: {
            orderId: 'order-1',
            orderNumber: 'JFD-001',
            refundId: 'refund-1',
            type: 'REFUND_FAILED',
          },
        }),
      );
    });
  });

  describe('notifyRefundRiskThreshold', () => {
    it('broadcasts a risk-threshold alert', async () => {
      await service.notifyRefundRiskThreshold('admin-1', 4);
      expect(fcm.sendToMultiple).toHaveBeenCalledWith(
        ['admin-token-1'],
        expect.objectContaining({
          title: 'Refund Risk Threshold Exceeded',
          data: {
            adminId: 'admin-1',
            refundCountToday: '4',
            type: 'REFUND_RISK_THRESHOLD',
          },
        }),
      );
    });
  });

  describe('notifySuspiciousRefund', () => {
    it('broadcasts a suspicious-refund alert', async () => {
      await service.notifySuspiciousRefund('order-1', 'JFD-001', 'ON_THE_WAY');
      expect(fcm.sendToMultiple).toHaveBeenCalledWith(
        ['admin-token-1'],
        expect.objectContaining({
          title: 'Suspicious Refund Pattern',
          data: {
            orderId: 'order-1',
            orderNumber: 'JFD-001',
            orderStatus: 'ON_THE_WAY',
            type: 'SUSPICIOUS_REFUND',
          },
        }),
      );
    });
  });

  describe('notifyKillSwitchActivated', () => {
    it('broadcasts a kill-switch alert', async () => {
      await service.notifyKillSwitchActivated('PAYMENT', 'admin-1', 'eBirr outage');
      expect(fcm.sendToMultiple).toHaveBeenCalledWith(
        ['admin-token-1'],
        expect.objectContaining({
          title: 'Kill Switch Activated',
          data: { feature: 'PAYMENT', adminId: 'admin-1', type: 'KILL_SWITCH_ACTIVATED' },
        }),
      );
    });
  });

  describe('when no admin has a registered token', () => {
    it('skips the FCM call without throwing', async () => {
      prisma.user.findMany.mockResolvedValue([]);
      await expect(
        service.notifyKillSwitchActivated('PAYMENT', 'admin-1', 'test'),
      ).resolves.not.toThrow();
      expect(fcm.sendToMultiple).not.toHaveBeenCalled();
    });
  });
});
