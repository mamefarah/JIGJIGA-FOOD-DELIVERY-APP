import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import '../models/order.dart';
import '../services/api_client.dart';

final orderDetailProvider = FutureProvider.family<OrderDetail, String>((ref, id) async {
  final dio = ref.watch(apiClientProvider);
  final res = await dio.get('/orders/$id');
  return OrderDetail.fromJson(res.data as Map<String, dynamic>);
});

class _RiderLocation {
  final double lat;
  final double lng;
  const _RiderLocation(this.lat, this.lng);
}

const Map<String, String> _statusLabels = {
  'PENDING_PAYMENT': 'Awaiting payment',
  'AWAITING_VERIFICATION': 'Verifying payment',
  'CONFIRMED': 'Order confirmed',
  'RESTAURANT_NOTIFIED': 'Restaurant notified',
  'RESTAURANT_PREPARING': 'Being prepared',
  'READY_FOR_PICKUP': 'Ready for pickup',
  'RIDER_ASSIGNED': 'Rider assigned',
  'RIDER_ACCEPTED': 'Rider on the way to restaurant',
  'PICKED_UP': 'Order picked up',
  'ON_THE_WAY': 'On the way to you',
  'DELIVERED': 'Delivered',
  'PAYMENT_FAILED': 'Payment failed',
  'CANCELLED': 'Cancelled',
  'EXPIRED': 'Verification expired',
  'REFUNDED': 'Refunded',
};

/// Verification UX copy per PRD-v2.1 §6.1. The backend is the sole source of
/// truth for payment state — this only stages *how long to keep showing the
/// "checking" copy* on top of whatever status the backend last reported.
String? verificationMessageFor(OrderDetail order, DateTime now) {
  if (order.status == 'AWAITING_VERIFICATION') {
    final reference = order.paymentInitiatedAt ?? order.createdAt;
    final elapsed = now.difference(reference);
    if (elapsed <= const Duration(seconds: 30)) {
      return 'We are checking your eBirr payment.';
    }
    if (elapsed <= const Duration(minutes: 2)) {
      return 'You can safely leave this screen. We will notify you.';
    }
    return 'Do not pay again. Verification is still in progress.';
  }
  if (order.status == 'EXPIRED') {
    return 'If money was deducted, the system will re-check and process a refund if required.';
  }
  return null;
}

class OrderTrackingScreen extends ConsumerStatefulWidget {
  final String orderId;
  const OrderTrackingScreen({super.key, required this.orderId});

  @override
  ConsumerState<OrderTrackingScreen> createState() => _OrderTrackingScreenState();
}

class _OrderTrackingScreenState extends ConsumerState<OrderTrackingScreen> {
  Timer? _pollingTimer;
  Timer? _locationTimer;
  Timer? _verificationTicker;
  _RiderLocation? _riderLocation;
  GoogleMapController? _mapController;
  DateTime _now = DateTime.now();

  static const _jigjiga = LatLng(9.3516, 42.7945);

  @override
  void initState() {
    super.initState();
    // Poll order status every 10 seconds (supplemented by FCM push)
    _pollingTimer = Timer.periodic(const Duration(seconds: 10), (_) {
      ref.invalidate(orderDetailProvider(widget.orderId));
    });
    // Poll rider location every 5 seconds when order is in active delivery
    _locationTimer = Timer.periodic(const Duration(seconds: 5), (_) {
      _fetchRiderLocation();
    });
    _fetchRiderLocation();
    // Ticks the verification message through its 0-30s / 30s-2m / >2m stages
    // without waiting on a network refresh (PRD §6.1).
    _verificationTicker = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() => _now = DateTime.now());
    });
  }

  Future<void> _fetchRiderLocation() async {
    try {
      final dio = ref.read(apiClientProvider);
      final res = await dio.get('/gps/orders/${widget.orderId}/rider-location');
      final data = res.data as Map<String, dynamic>;
      if (data['available'] == true && data['lat'] != null && data['lng'] != null) {
        final loc = _RiderLocation(
          (data['lat'] as num).toDouble(),
          (data['lng'] as num).toDouble(),
        );
        if (mounted) {
          setState(() => _riderLocation = loc);
          _mapController?.animateCamera(CameraUpdate.newLatLng(LatLng(loc.lat, loc.lng)));
        }
      }
    } catch (_) {
      // Location is best-effort; silent on error
    }
  }

  @override
  void dispose() {
    _pollingTimer?.cancel();
    _locationTimer?.cancel();
    _verificationTicker?.cancel();
    _mapController?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final orderAsync = ref.watch(orderDetailProvider(widget.orderId));

    return Scaffold(
      appBar: AppBar(title: const Text('Track Order')),
      body: orderAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Error loading order: $e')),
        data: (order) => SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Order #${order.orderNumber}',
                          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                            decoration: BoxDecoration(
                              color: _statusColor(order.status).withOpacity(0.15),
                              borderRadius: BorderRadius.circular(16),
                            ),
                            child: Text(
                              _statusLabels[order.status] ?? order.status,
                              style: TextStyle(
                                color: _statusColor(order.status),
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              if (verificationMessageFor(order, _now) case final message?) ...[
                const SizedBox(height: 12),
                Card(
                  color: Colors.blue.withOpacity(0.08),
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(Icons.info_outline, color: Colors.blue, size: 20),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(message, style: const TextStyle(fontSize: 13)),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
              const SizedBox(height: 16),
              if (['PICKED_UP', 'ON_THE_WAY'].contains(order.status)) ...[
                const Text('Live Location', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                SizedBox(
                  height: 250,
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(12),
                    child: GoogleMap(
                      initialCameraPosition: CameraPosition(
                        target: _riderLocation != null
                            ? LatLng(_riderLocation!.lat, _riderLocation!.lng)
                            : _jigjiga,
                        zoom: 15,
                      ),
                      onMapCreated: (c) => _mapController = c,
                      myLocationEnabled: true,
                      zoomControlsEnabled: false,
                      markers: _riderLocation != null
                          ? {
                              Marker(
                                markerId: const MarkerId('rider'),
                                position: LatLng(_riderLocation!.lat, _riderLocation!.lng),
                                infoWindow: const InfoWindow(title: 'Your rider'),
                                icon: BitmapDescriptor.defaultMarkerWithHue(
                                  BitmapDescriptor.hueAzure,
                                ),
                              ),
                            }
                          : const {},
                    ),
                  ),
                ),
                const SizedBox(height: 16),
              ],
              const Text('Items', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
              const SizedBox(height: 8),
              ...order.items.map((item) => Padding(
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
                  const Text('Delivery fee'),
                  Text('ETB ${order.deliveryFee.toStringAsFixed(0)}'),
                ],
              ),
              const SizedBox(height: 4),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('Total', style: TextStyle(fontWeight: FontWeight.bold)),
                  Text('ETB ${order.totalAmount.toStringAsFixed(0)}',
                      style: const TextStyle(fontWeight: FontWeight.bold)),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Color _statusColor(String status) {
    if (status == 'DELIVERED') return Colors.green;
    if (['PAYMENT_FAILED', 'CANCELLED', 'EXPIRED'].contains(status)) return Colors.red;
    if (['PICKED_UP', 'ON_THE_WAY'].contains(status)) return Colors.blue;
    return Colors.orange;
  }
}
