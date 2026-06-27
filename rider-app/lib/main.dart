// DEMO/DEBUG: Firebase init is wrapped in try-catch so the app runs even
// without a valid google-services.json. Push notifications are not required
// for the Mock APK Sprint internal demo.
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'services/router.dart';

@pragma('vm:entry-point')
Future<void> _firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  // DEMO/DEBUG: background handler stub — FCM not required for internal demo.
}

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // DEMO/DEBUG: Firebase may fail if google-services.json is a stub.
  // App continues without push notifications in that case.
  try {
    await Firebase.initializeApp();
    FirebaseMessaging.onBackgroundMessage(_firebaseMessagingBackgroundHandler);
  } catch (_) {
    debugPrint('[DEMO] Firebase init skipped — push notifications disabled.');
  }
  runApp(const ProviderScope(child: JigjigaRiderApp()));
}

class JigjigaRiderApp extends ConsumerWidget {
  const JigjigaRiderApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final router = ref.watch(riderRouterProvider);
    return MaterialApp.router(
      title: 'Jigjiga Rider',
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF1565C0)),
        useMaterial3: true,
      ),
      routerConfig: router,
    );
  }
}
