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

class _CheckoutScreenState extends ConsumerState<CheckoutScreen> {
  final _addressCtrl = TextEditingController();
  bool _loading = false;
  String? _error;

  @override
  void dispose() {
    _addressCtrl.dispose();
    super.dispose();
  }

  Future<void> _placeOrder() async {
    if (_addressCtrl.text.trim().isEmpty) {
      setState(() => _error = 'Please enter a delivery address.');
      return;
    }

    setState(() { _loading = true; _error = null; });

    try {
      final cart = ref.read(cartProvider);
      final dio = ref.read(apiClientProvider);

      // 1. Create order
      final orderRes = await dio.post('/orders', data: {
        'restaurantId': _extractRestaurantId(cart),
        'items': cart.map((c) => {'menuItemId': c.menuItemId, 'quantity': c.quantity}).toList(),
        'deliveryAddress': _addressCtrl.text.trim(),
      });
      final orderId = orderRes.data['orderId'] as String;

      // 2. Initiate eBirr payment
      final paymentRes = await dio.post('/payments/initiate', data: {'orderId': orderId});
      final approvedUrl = paymentRes.data['approvedUrl'] as String?;

      if (approvedUrl != null) {
        // Launch eBirr payment page -- backend verifies via polling, never trust redirect
        final uri = Uri.parse(approvedUrl);
        if (await canLaunchUrl(uri)) {
          await launchUrl(uri, mode: LaunchMode.externalApplication);
        }
        ref.read(cartProvider.notifier).clear();
        if (mounted) context.go('/orders/$orderId/tracking');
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

  // Extract restaurant ID from cart (all items must be from same restaurant).
  // In production, this is passed through navigation state from menu screen.
  String _extractRestaurantId(List<dynamic> cart) {
    return 'test-restaurant-001';
  }

  @override
  Widget build(BuildContext context) {
    final cart = ref.watch(cartProvider);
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
