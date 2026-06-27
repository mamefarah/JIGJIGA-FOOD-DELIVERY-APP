import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../screens/login_screen.dart';
import '../screens/register_screen.dart';
import '../screens/restaurant_list_screen.dart';
import '../screens/restaurant_menu_screen.dart';
import '../screens/cart_screen.dart';
import '../screens/checkout_screen.dart';
import '../screens/order_tracking_screen.dart';
import '../screens/order_history_screen.dart';
import '../screens/mock_payment_screen.dart';
import 'auth_service.dart';

final routerProvider = Provider<GoRouter>((ref) {
  final isLoggedInAsync = ref.watch(isLoggedInProvider);

  return GoRouter(
    initialLocation: '/restaurants',
    redirect: (context, state) {
      final loggedIn = isLoggedInAsync.valueOrNull ?? false;
      final onAuth = state.matchedLocation == '/login' ||
          state.matchedLocation == '/register';
      if (!loggedIn && !onAuth) return '/login';
      if (loggedIn && onAuth) return '/restaurants';
      return null;
    },
    routes: [
      GoRoute(path: '/login', builder: (_, __) => const LoginScreen()),
      GoRoute(path: '/register', builder: (_, __) => const RegisterScreen()),
      GoRoute(
        path: '/restaurants',
        builder: (_, __) => const RestaurantListScreen(),
      ),
      GoRoute(
        path: '/restaurants/:id/menu',
        builder: (_, state) =>
            RestaurantMenuScreen(restaurantId: state.pathParameters['id']!),
      ),
      GoRoute(path: '/cart', builder: (_, __) => const CartScreen()),
      GoRoute(path: '/checkout', builder: (_, __) => const CheckoutScreen()),
      // DEMO/DEBUG: shown when MockEbirrAdapter returns a mock-ebirr.local URL
      GoRoute(
        path: '/mock-payment',
        builder: (_, state) {
          final extra = state.extra as Map<String, dynamic>? ?? {};
          return MockPaymentScreen(
            orderId: extra['orderId'] as String? ?? '',
            approvedUrl: extra['approvedUrl'] as String? ?? '',
          );
        },
      ),
      GoRoute(
        path: '/orders',
        builder: (_, __) => const OrderHistoryScreen(),
      ),
      GoRoute(
        path: '/orders/:id/tracking',
        builder: (_, state) =>
            OrderTrackingScreen(orderId: state.pathParameters['id']!),
      ),
    ],
  );
});
