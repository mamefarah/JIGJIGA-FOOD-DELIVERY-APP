import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:go_router/go_router.dart';
import '../screens/login_screen.dart';
import '../screens/available_deliveries_screen.dart';
import '../screens/active_delivery_screen.dart';
import '../screens/delivery_history_screen.dart';

const _storage = FlutterSecureStorage();

final riderRouterProvider = Provider<GoRouter>((ref) {
  return GoRouter(
    initialLocation: '/deliveries',
    redirect: (context, state) async {
      final token = await _storage.read(key: 'rider_jwt_token');
      final loggedIn = token != null;
      final onLogin = state.matchedLocation == '/login';
      if (!loggedIn && !onLogin) return '/login';
      if (loggedIn && onLogin) return '/deliveries';
      return null;
    },
    routes: [
      GoRoute(path: '/login', builder: (_, __) => const RiderLoginScreen()),
      GoRoute(path: '/deliveries', builder: (_, __) => const AvailableDeliveriesScreen()),
      GoRoute(
        path: '/deliveries/:id/active',
        builder: (_, state) =>
            ActiveDeliveryScreen(orderId: state.pathParameters['id']!),
      ),
      GoRoute(path: '/history', builder: (_, __) => const DeliveryHistoryScreen()),
    ],
  );
});
