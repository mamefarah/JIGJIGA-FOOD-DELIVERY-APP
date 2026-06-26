import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'api_client.dart';

class LocationService {
  StreamSubscription<Position>? _sub;

  Future<void> startTracking(String orderId, Ref ref) async {
    final permission = await Geolocator.requestPermission();
    if (permission == LocationPermission.denied ||
        permission == LocationPermission.deniedForever) return;

    const settings = LocationSettings(
      accuracy: LocationAccuracy.high,
      distanceFilter: 20, // only send update if moved >20m
    );

    _sub = Geolocator.getPositionStream(locationSettings: settings).listen((pos) async {
      try {
        final dio = ref.read(apiClientProvider);
        await dio.patch('/gps/update', data: {
          'orderId': orderId,
          'lat': pos.latitude,
          'lng': pos.longitude,
        });
      } catch (_) {
        // Location updates are best-effort; silent on network failure
      }
    });
  }

  void stopTracking() {
    _sub?.cancel();
    _sub = null;
  }
}

final locationServiceProvider = Provider<LocationService>((ref) {
  final service = LocationService();
  ref.onDispose(service.stopTracking);
  return service;
});
