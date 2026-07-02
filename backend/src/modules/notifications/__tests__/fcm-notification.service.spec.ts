import { ConfigService } from '@nestjs/config';
import { FcmNotificationService } from '../fcm-notification.service';

const mockSend = jest.fn();
const mockSendEachForMulticast = jest.fn();
const mockGetMessaging = jest.fn(() => ({
  send: mockSend,
  sendEachForMulticast: mockSendEachForMulticast,
}));

const mockInitializeApp = jest.fn();
const mockGetApps = jest.fn(() => []);
const mockCert = jest.fn((sa) => sa);

jest.mock('firebase-admin/app', () => ({
  initializeApp: (...args: unknown[]) => mockInitializeApp(...args),
  getApps: () => mockGetApps(),
  cert: (sa: unknown) => mockCert(sa),
}));

jest.mock('firebase-admin/messaging', () => ({
  getMessaging: () => mockGetMessaging(),
}));

const makeConfig = (json?: string) => ({
  get: jest.fn((key: string) =>
    key === 'FIREBASE_SERVICE_ACCOUNT_JSON' ? json : undefined,
  ),
});

const VALID_SA_JSON = JSON.stringify({
  type: 'service_account',
  project_id: 'jigjiga-test',
  private_key_id: 'key-id',
  private_key:
    '-----BEGIN RSA PRIVATE KEY-----\ntest\n-----END RSA PRIVATE KEY-----\n',
  client_email: 'firebase@jigjiga-test.iam.gserviceaccount.com',
  client_id: '123',
  auth_uri: 'https://accounts.google.com/o/oauth2/auth',
  token_uri: 'https://oauth2.googleapis.com/token',
});

describe('FcmNotificationService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetApps.mockReturnValue([]);
  });

  describe('onModuleInit — no credentials', () => {
    it('does not initialize Firebase when FIREBASE_SERVICE_ACCOUNT_JSON is absent', () => {
      const service = new FcmNotificationService(
        makeConfig(undefined) as unknown as ConfigService,
      );
      service.onModuleInit();
      expect(mockInitializeApp).not.toHaveBeenCalled();
    });

    it('sendToDevice returns false and logs stub when not initialized', async () => {
      const service = new FcmNotificationService(
        makeConfig(undefined) as unknown as ConfigService,
      );
      service.onModuleInit();
      const result = await service.sendToDevice('token-abc', {
        title: 'Test',
        body: 'Body',
      });
      expect(result).toBe(false);
      expect(mockSend).not.toHaveBeenCalled();
    });

    it('sendToMultiple returns all failures when not initialized', async () => {
      const service = new FcmNotificationService(
        makeConfig(undefined) as unknown as ConfigService,
      );
      service.onModuleInit();
      const result = await service.sendToMultiple(['token-1', 'token-2'], {
        title: 'T',
        body: 'B',
      });
      expect(result).toEqual({ success: 0, failure: 2 });
    });
  });

  describe('onModuleInit — with credentials', () => {
    it('initializes Firebase Admin SDK with parsed service account', () => {
      const service = new FcmNotificationService(
        makeConfig(VALID_SA_JSON) as unknown as ConfigService,
      );
      service.onModuleInit();
      expect(mockInitializeApp).toHaveBeenCalledTimes(1);
      expect(mockCert).toHaveBeenCalledWith(JSON.parse(VALID_SA_JSON));
    });

    it('skips initializeApp when Firebase app already exists', () => {
      mockGetApps.mockReturnValue([{}]);
      const service = new FcmNotificationService(
        makeConfig(VALID_SA_JSON) as unknown as ConfigService,
      );
      service.onModuleInit();
      expect(mockInitializeApp).not.toHaveBeenCalled();
    });

    it('does not throw when JSON is malformed — logs error', () => {
      const service = new FcmNotificationService(
        makeConfig('not-valid-json') as unknown as ConfigService,
      );
      expect(() => service.onModuleInit()).not.toThrow();
      expect(mockInitializeApp).not.toHaveBeenCalled();
    });
  });

  describe('sendToDevice — initialized', () => {
    let service: FcmNotificationService;

    beforeEach(() => {
      service = new FcmNotificationService(
        makeConfig(VALID_SA_JSON) as unknown as ConfigService,
      );
      service.onModuleInit();
    });

    it('calls getMessaging().send() with correct payload and returns true', async () => {
      mockSend.mockResolvedValue('projects/jigjiga-test/messages/msg-1');
      const result = await service.sendToDevice('fcm-token-xyz', {
        title: 'Order Confirmed',
        body: 'Your order is confirmed.',
        data: { orderId: 'order-1', status: 'CONFIRMED' },
      });
      expect(result).toBe(true);
      expect(mockSend).toHaveBeenCalledWith(
        expect.objectContaining({
          token: 'fcm-token-xyz',
          notification: {
            title: 'Order Confirmed',
            body: 'Your order is confirmed.',
          },
          data: { orderId: 'order-1', status: 'CONFIRMED' },
          android: { priority: 'high' },
        }),
      );
    });

    it('returns false when FCM send throws', async () => {
      mockSend.mockRejectedValue(
        new Error('messaging/invalid-registration-token'),
      );
      const result = await service.sendToDevice('bad-token', {
        title: 'T',
        body: 'B',
      });
      expect(result).toBe(false);
    });
  });

  describe('sendToMultiple — initialized', () => {
    let service: FcmNotificationService;

    beforeEach(() => {
      service = new FcmNotificationService(
        makeConfig(VALID_SA_JSON) as unknown as ConfigService,
      );
      service.onModuleInit();
    });

    it('calls sendEachForMulticast and returns success/failure counts', async () => {
      mockSendEachForMulticast.mockResolvedValue({
        successCount: 2,
        failureCount: 1,
        responses: [],
      });
      const result = await service.sendToMultiple(['t1', 't2', 't3'], {
        title: 'New delivery',
        body: 'Order ready',
      });
      expect(result).toEqual({ success: 2, failure: 1 });
    });

    it('returns all failures when sendEachForMulticast throws', async () => {
      mockSendEachForMulticast.mockRejectedValue(new Error('network error'));
      const result = await service.sendToMultiple(['t1', 't2'], {
        title: 'T',
        body: 'B',
      });
      expect(result).toEqual({ success: 0, failure: 2 });
    });

    it('returns zero success/failure when token list is empty', async () => {
      const result = await service.sendToMultiple([], {
        title: 'T',
        body: 'B',
      });
      expect(result).toEqual({ success: 0, failure: 0 });
      expect(mockSendEachForMulticast).not.toHaveBeenCalled();
    });
  });
});
