import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  initializeApp,
  getApps,
  cert,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';

export type FcmPayload = {
  title: string;
  body: string;
  data?: Record<string, string>;
};

@Injectable()
export class FcmNotificationService implements OnModuleInit {
  private readonly logger = new Logger(FcmNotificationService.name);
  private initialized = false;

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    const raw = this.config.get<string>('FIREBASE_SERVICE_ACCOUNT_JSON');
    if (!raw) {
      this.logger.warn(
        'FIREBASE_SERVICE_ACCOUNT_JSON not set — FCM notifications disabled',
      );
      return;
    }

    if (getApps().length === 0) {
      try {
        const serviceAccount = JSON.parse(raw) as ServiceAccount;
        initializeApp({ credential: cert(serviceAccount) });
        this.initialized = true;
        this.logger.log('Firebase Admin SDK initialized');
      } catch (err) {
        this.logger.error('Failed to initialize Firebase Admin SDK', err);
      }
    } else {
      this.initialized = true;
    }
  }

  async sendToDevice(fcmToken: string, payload: FcmPayload): Promise<boolean> {
    if (!this.initialized) {
      this.logger.debug(`[FCM STUB] to ${fcmToken}: ${payload.title}`);
      return false;
    }

    try {
      await getMessaging().send({
        token: fcmToken,
        notification: { title: payload.title, body: payload.body },
        data: payload.data,
        android: { priority: 'high' },
        apns: { payload: { aps: { contentAvailable: true } } },
      });
      return true;
    } catch (err) {
      this.logger.error(
        `FCM send failed for token ${fcmToken.slice(0, 12)}...`,
        err,
      );
      return false;
    }
  }

  async sendToMultiple(
    fcmTokens: string[],
    payload: FcmPayload,
  ): Promise<{ success: number; failure: number }> {
    if (!this.initialized || fcmTokens.length === 0) {
      this.logger.debug(
        `[FCM STUB] multicast to ${fcmTokens.length} devices: ${payload.title}`,
      );
      return { success: 0, failure: fcmTokens.length };
    }

    try {
      const response = await getMessaging().sendEachForMulticast({
        tokens: fcmTokens,
        notification: { title: payload.title, body: payload.body },
        data: payload.data,
        android: { priority: 'high' },
        apns: { payload: { aps: { contentAvailable: true } } },
      });
      return { success: response.successCount, failure: response.failureCount };
    } catch (err) {
      this.logger.error('FCM multicast failed', err);
      return { success: 0, failure: fcmTokens.length };
    }
  }
}
