import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import '../services/api_client.dart';

class DeliveryHistoryScreen extends ConsumerWidget {
  const DeliveryHistoryScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final historyAsync = ref.watch(_historyProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Delivery History')),
      body: historyAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Error: $e')),
        data: (orders) => orders.isEmpty
            ? const Center(child: Text('No completed deliveries yet'))
            : ListView.builder(
                padding: const EdgeInsets.all(12),
                itemCount: orders.length,
                itemBuilder: (context, i) {
                  final o = orders[i] as Map<String, dynamic>;
                  return Card(
                    margin: const EdgeInsets.only(bottom: 8),
                    child: ListTile(
                      title: Text('Order #${o["orderNumber"]}'),
                      subtitle: Text(DateFormat('dd MMM yyyy').format(
                          DateTime.parse(o['createdAt'] as String))),
                      trailing: Text(o['status'] as String,
                          style: const TextStyle(color: Colors.green)),
                    ),
                  );
                },
              ),
      ),
    );
  }
}

final _historyProvider = FutureProvider<List<dynamic>>((ref) async {
  final dio = ref.watch(apiClientProvider);
  final res = await dio.get('/orders/rider/history');
  return res.data as List<dynamic>;
});
