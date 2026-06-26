import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../services/api_client.dart';
import '../services/location_service.dart';

const Map<String, String> _nextStatus = {
  'RIDER_ASSIGNED': 'RIDER_ACCEPTED',
  'RIDER_ACCEPTED': 'PICKED_UP',
  'PICKED_UP': 'ON_THE_WAY',
  'ON_THE_WAY': 'DELIVERED',
};

const Map<String, String> _actionLabel = {
  'RIDER_ASSIGNED': 'Accept Delivery',
  'RIDER_ACCEPTED': 'Confirm Pickup from Restaurant',
  'PICKED_UP': 'Started Delivery',
  'ON_THE_WAY': 'Mark as Delivered',
};

class ActiveDeliveryScreen extends ConsumerStatefulWidget {
  final String orderId;
  const ActiveDeliveryScreen({super.key, required this.orderId});

  @override
  ConsumerState<ActiveDeliveryScreen> createState() => _ActiveDeliveryScreenState();
}

class _ActiveDeliveryScreenState extends ConsumerState<ActiveDeliveryScreen> {
  Map<String, dynamic>? _order;
  bool _loading = true;
  bool _updating = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadOrder();
  }

  Future<void> _loadOrder() async {
    try {
      final dio = ref.read(apiClientProvider);
      final res = await dio.get('/orders/${widget.orderId}/rider');
      setState(() { _order = res.data as Map<String, dynamic>; _loading = false; });

      // Start GPS tracking when we load an active delivery
      final status = _order?['status'] as String? ?? '';
      if (['RIDER_ACCEPTED', 'PICKED_UP', 'ON_THE_WAY'].contains(status)) {
        ref.read(locationServiceProvider).startTracking(widget.orderId, ref.read(apiClientProvider));
      }
    } catch (e) {
      setState(() { _error = e.toString(); _loading = false; });
    }
  }

  Future<void> _advanceStatus() async {
    final status = _order?['status'] as String?;
    if (status == null) return;
    final next = _nextStatus[status];
    if (next == null) return;

    setState(() => _updating = true);
    try {
      final dio = ref.read(apiClientProvider);
      await dio.patch('/orders/${widget.orderId}/status', data: {'status': next});

      if (next == 'RIDER_ACCEPTED') {
        ref.read(locationServiceProvider).startTracking(widget.orderId, ref.read(apiClientProvider));
      }
      if (next == 'DELIVERED') {
        ref.read(locationServiceProvider).stopTracking();
        if (mounted) context.go('/deliveries');
        return;
      }
      await _loadOrder();
    } catch (e) {
      setState(() => _error = 'Update failed: $e');
    } finally {
      if (mounted) setState(() => _updating = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    if (_error != null && _order == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Delivery')),
        body: Center(child: Text('Error: $_error')),
      );
    }

    final status = _order?['status'] as String? ?? '';
    final restaurant = _order?['restaurant'] as Map<String, dynamic>? ?? {};
    final items = (_order?['items'] as List<dynamic>?) ?? [];
    final nextLabel = _actionLabel[status];

    return Scaffold(
      appBar: AppBar(title: Text('Order #${_order?[\'orderNumber\']}}')),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Card(
              color: Theme.of(context).colorScheme.primaryContainer,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Status: ${status.replaceAll(\'_\', \' \')}',
                        style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 8),
                    Text('Restaurant: ${restaurant[\'name\'] ?? \'\'}'),
                    Text('Address: ${restaurant[\'address\'] ?? \'\'}'),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            const Text('Items to deliver:', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
            const SizedBox(height: 8),
            ...items.map((item) {
              final m = item as Map<String, dynamic>;
              return Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Row(
                  children: [
                    Text('${m[\'quantity\']}x '),
                    Text(m[\'name\'] as String),
                  ],
                ),
              );
            }),
            const SizedBox(height: 16),
            const Text('Deliver to:', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
            const SizedBox(height: 8),
            Text(_order?[\'deliveryAddress\'] as String? ?? \'\'),
            if (_error != null) ...[
              const SizedBox(height: 12),
              Text(_error!, style: const TextStyle(color: Colors.red)),
            ],
          ],
        ),
      ),
      bottomNavigationBar: nextLabel != null
          ? Padding(
              padding: const EdgeInsets.all(16),
              child: FilledButton(
                onPressed: _updating ? null : _advanceStatus,
                child: _updating
                    ? const SizedBox(height: 20, width: 20, child: CircularProgressIndicator(strokeWidth: 2))
                    : Text(nextLabel),
              ),
            )
          : null,
    );
  }
}
