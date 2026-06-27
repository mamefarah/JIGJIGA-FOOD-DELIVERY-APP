import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import '../providers/cart_provider.dart';
import '../services/api_client.dart';

class CheckoutScreen extends ConsumerStatefulWidget {
  const CheckoutScreen({super.key});

  @override
  ConsumerState<CheckoutScreen> createState() => _CheckoutScreenState();
}

class _CheckoutScreenState extends ConsumerState<CheckoutScreen> with WidgetsBindingObserver {
  final _addressCtrl = TextEditingController();
  bool _loading = false;
  String? _error;

  // Tracks the orderId after it is created so onResume can poll status (PRD §5.4)
  String? _pendingOrderId;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _addressCtrl.dispose();
    super.dispose();
  }

  /// Called when the app returns to foreground (PRD §5.4).
  /// If payment was launched but we are still on this screen, navigate to
  /// tracking so the polling loop there can show the verified status.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && _pendingOrderId != null && mounted) {
      final orderId = _pendingOrderId!;
      _pendingOrderId = null;
      context.go('/orders/$orderId/tracking');
    }
  }

  Future<void> _placeOrder() async {
    if (_addressCtrl.text.trim().isEmpty) {
      setState(() => _error = 'Please enter a delivery address.');
      return;
    }

    setState(() { _loading = true; _error = null; });

    try {
      final cartState = ref.read(cartProvider);
      final restaurantId = cartState.restaurantId;
      if (restaurantId == null || cartState.items.isEmpty) {
        setState(() => _error = 'Your cart is empty.');
        return;
      }

      final dio = ref.read(apiClientProvider);

      // 1. Create order
      final orderRes = await dio.post('/orders', data: {
        'restaurantId': restaurantId,
        'items': cartState.items.map((c) => {'menuItemId': c.menuItemId, 'quantity': c.quantity}).toList(),
        'deliveryAddress': _addressCtrl.text.trim(),
      });
      final orderId = orderRes.data['orderId'] as String;

      // 2. Initiate eBirr payment
      final paymentRes = await dio.post('/payments/initiate', data: {'orderId': orderId});
      final approvedUrl = paymentRes.data['approvedUrl'] as String?;

      if (approvedUrl != null) {
        final uri = Uri.parse(approvedUrl);

        ref.read(cartProvider.notifier).clear();

        // DEMO/DEBUG: MockEbirrAdapter returns mock-ebirr.local URLs which
        // cannot be opened on a device. Show in-app simulation screen instead.
        if (uri.host == 'mock-ebirr.local') {
          if (mounted) {
            context.go(
              '/mock-payment',
              extra: {'orderId': orderId, 'approvedUrl': approvedUrl},
            );
          }
        } else {
          // Production path: launch real eBirr URL in external browser/app.
          // Backend verifies via polling — never trust redirect or app resume event.
          _pendingOrderId = orderId;
          if (await canLaunchUrl(uri)) {
            await launchUrl(uri, mode: LaunchMode.externalApplication);
          }
          if (mounted) context.go('/orders/$orderId/tracking');
        }
      } else {
        setState(() => _error = 'Payment initiation failed. Please try again.');
      }
    } catch (e) {
      final msg = e.toString();
      setState(() => _error = msg.contains('503')
          ? 'eBirr payment is temporarily unavailable. Please try again later.'
          : 'Order failed. Please try again.');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cartState = ref.watch(cartProvider);
    final cart = cartState.items;
    final subtotal = ref.read(cartProvider.notifier).subtotal;

    return Scaffold(
      appBar: AppBar(title: const Text('Checkout')),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('Order Summary', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
            const SizedBox(height: 12),
            ...cart.map((item) => Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text('${item.name} x${item.quantity}'),
                  Text('ETB ${item.totalPrice.toStringAsFixed(0)}'),
                ],
              ),
            )),
            const Divider(),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text('Subtotal'),
                Text('ETB ${subtotal.toStringAsFixed(0)}'),
              ],
            ),
            const SizedBox(height: 24),
            const Text('Delivery Address', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
            const SizedBox(height: 12),
            TextField(
              controller: _addressCtrl,
              decoration: const InputDecoration(
                labelText: 'Enter your delivery address',
                border: OutlineInputBorder(),
                hintText: 'e.g. Zone 4, near the market',
              ),
              maxLines: 2,
            ),
            const SizedBox(height: 12),
            if (_error != null) ...[
              Text(_error!, style: const TextStyle(color: Colors.red)),
              const SizedBox(height: 12),
            ],
            const Card(
              child: Padding(
                padding: EdgeInsets.all(12),
                child: Row(
                  children: [
                    Icon(Icons.security, color: Colors.green),
                    SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Payment is processed securely via eBirr. Your order is confirmed only after payment verification.',
                        style: TextStyle(fontSize: 12),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: _loading ? null : _placeOrder,
              child: _loading
                  ? const SizedBox(height: 20, width: 20, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Text('Pay with eBirr'),
            ),
          ],
        ),
      ),
    );
  }
}
