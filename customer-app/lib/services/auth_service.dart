import 'package:dio/dio.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'api_client.dart';

const _storage = FlutterSecureStorage();

class AuthService {
  final Dio _dio;
  AuthService(this._dio);

  Future<Map<String, dynamic>> login(String email, String password) async {
    final res = await _dio.post('/auth/login', data: {
      'email': email,
      'password': password,
    });
    final token = res.data['accessToken'] as String;
    await _storage.write(key: 'jwt_token', value: token);
    await _registerFcmToken();
    return res.data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> register({
    required String name,
    required String email,
    required String phone,
    required String password,
  }) async {
    final res = await _dio.post('/auth/register', data: {
      'name': name,
      'email': email,
      'phone': phone,
      'password': password,
      'role': 'CUSTOMER',
    });
    final token = res.data['accessToken'] as String;
    await _storage.write(key: 'jwt_token', value: token);
    await _registerFcmToken();
    return res.data as Map<String, dynamic>;
  }

  Future<void> logout() async {
    await _storage.delete(key: 'jwt_token');
  }

  Future<bool> isLoggedIn() async {
    final token = await _storage.read(key: 'jwt_token');
    return token != null;
  }

  Future<void> _registerFcmToken() async {
    try {
      final messaging = FirebaseMessaging.instance;
      await messaging.requestPermission();
      final fcmToken = await messaging.getToken();
      if (fcmToken != null) {
        await _dio.patch('/auth/fcm-token', data: {'fcmToken': fcmToken});
      }
      // Refresh token when rotated
      messaging.onTokenRefresh.listen((newToken) {
        _dio.patch('/auth/fcm-token', data: {'fcmToken': newToken});
      });
    } catch (_) {
      // FCM registration failure is non-fatal
    }
  }
}

final authServiceProvider = Provider<AuthService>(
  (ref) => AuthService(ref.watch(apiClientProvider)),
);

final isLoggedInProvider = FutureProvider<bool>(
  (ref) => ref.watch(authServiceProvider).isLoggedIn(),
);
