import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import '../models/order.dart';
import '../services/api_client.dart';

final myOrdersProvider = FutureProvider<List<OrderSummary>>((ref) async {
  final dio = ref.watch(apiClientProvider);
  final res = await dio.get('/orders/my');
  return (res.data as List<dynamic>)
      .map((e) => OrderSummary.fromJson(e as Map<String, dynamic>))
      .toList();
});

class OrderHistoryScreen extends ConsumerWidget {
  const OrderHistoryScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ordersAsync = ref.watch(myOrdersProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('My Orders')),
      body: ordersAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Error: $e')),
        data: (orders) => orders.isEmpty
            ? const Center(child: Text('No orders yet'))
            : ListView.builder(
                padding: const EdgeInsets.all(12),
                itemCount: orders.length,
                itemBuilder: (context, i) {
                  final o = orders[i];
                  return Card(
                    margin: const EdgeInsets.only(bottom: 12),
                    child: ListTile(
                      title: Text('Order #${o.orderNumber}'),
                      subtitle: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(o.restaurantName),
                          Text(DateFormat('dd MMM yyyy, HH:mm').format(o.createdAt)),
                          Text(o.status, style: TextStyle(color: _statusColor(o.status))),
                        ],
                      ),
                      trailing: Text('ETB ${o.totalAmount.toStringAsFixed(0)}',
                          style: const TextStyle(fontWeight: FontWeight.bold)),
                      onTap: () => context.go('/orders/${o.id}/tracking'),
                    ),
                  );
                },
              ),
      ),
    );
  }

  Color _statusColor(String status) {
    if (status == 'DELIVERED') return Colors.green;
    if (['PAYMENT_FAILED', 'CANCELLED', 'EXPIRED'].contains(status)) return Colors.red;
    return Colors.orange;
  }
}
