import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import '../services/api_client.dart';

class RiderOrder {
  final String id;
  final String orderNumber;
  final String status;
  final String restaurantName;
  final String restaurantAddress;
  final String deliveryAddress;
  final double totalAmount;
  final DateTime createdAt;

  const RiderOrder({
    required this.id,
    required this.orderNumber,
    required this.status,
    required this.restaurantName,
    required this.restaurantAddress,
    required this.deliveryAddress,
    required this.totalAmount,
    required this.createdAt,
  });

  factory RiderOrder.fromJson(Map<String, dynamic> json) => RiderOrder(
        id: json['id'] as String,
        orderNumber: json['orderNumber'] as String,
        status: json['status'] as String,
        restaurantName: (json['restaurant'] as Map<String, dynamic>)['name'] as String,
        restaurantAddress: (json['restaurant'] as Map<String, dynamic>)['address'] as String,
        deliveryAddress: json['deliveryAddress'] as String,
        totalAmount: (json['totalAmount'] as num).toDouble(),
        createdAt: DateTime.parse(json['createdAt'] as String),
      );
}

final assignedDeliveriesProvider = FutureProvider<List<RiderOrder>>((ref) async {
  final dio = ref.watch(apiClientProvider);
  final res = await dio.get('/orders/rider/assigned');
  return (res.data as List<dynamic>)
      .map((e) => RiderOrder.fromJson(e as Map<String, dynamic>))
      .toList();
});

class AvailableDeliveriesScreen extends ConsumerStatefulWidget {
  const AvailableDeliveriesScreen({super.key});

  @override
  ConsumerState<AvailableDeliveriesScreen> createState() => _AvailableDeliveriesScreenState();
}

class _AvailableDeliveriesScreenState extends ConsumerState<AvailableDeliveriesScreen> {
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    _refreshTimer = Timer.periodic(const Duration(seconds: 15), (_) {
      ref.invalidate(assignedDeliveriesProvider);
    });
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ordersAsync = ref.watch(assignedDeliveriesProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('My Deliveries'),
        actions: [
          IconButton(
            icon: const Icon(Icons.history),
            onPressed: () => context.go('/history'),
          ),
          IconButton(
            icon: const Icon(Icons.refresh),
            onPressed: () => ref.invalidate(assignedDeliveriesProvider),
          ),
        ],
      ),
      body: ordersAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Error: $e')),
        data: (orders) {
          final active = orders.where((o) => ['RIDER_ASSIGNED', 'RIDER_ACCEPTED', 'PICKED_UP', 'ON_THE_WAY'].contains(o.status)).toList();
          if (active.isEmpty) {
            return const Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.check_circle_outline, size: 64, color: Colors.green),
                  SizedBox(height: 16),
                  Text('No active deliveries', style: TextStyle(fontSize: 18)),
                  SizedBox(height: 8),
                  Text('New assignments will appear here'),
                ],
              ),
            );
          }

          return ListView.builder(
            padding: const EdgeInsets.all(12),
            itemCount: active.length,
            itemBuilder: (context, i) {
              final o = active[i];
              return Card(
                margin: const EdgeInsets.only(bottom: 12),
                child: InkWell(
                  onTap: () => context.go('/deliveries/${o.id}/active'),
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text('Order #${o.orderNumber}',
                                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                              decoration: BoxDecoration(
                                color: Colors.blue.shade100,
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Text(o.status.replaceAll('_', ' '),
                                  style: TextStyle(color: Colors.blue.shade800, fontSize: 12)),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Row(children: [
                          const Icon(Icons.restaurant, size: 16, color: Colors.grey),
                          const SizedBox(width: 4),
                          Text(o.restaurantName),
                        ]),
                        const SizedBox(height: 4),
                        Row(children: [
                          const Icon(Icons.location_on, size: 16, color: Colors.grey),
                          const SizedBox(width: 4),
                          Expanded(child: Text(o.deliveryAddress, maxLines: 1, overflow: TextOverflow.ellipsis)),
                        ]),
                        const SizedBox(height: 8),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(DateFormat('HH:mm').format(o.createdAt),
                                style: const TextStyle(color: Colors.grey)),
                            const Icon(Icons.chevron_right),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              );
            },
          );
        },
      ),
    );
  }
}
