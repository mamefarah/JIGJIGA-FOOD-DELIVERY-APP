import 'package:flutter_test/flutter_test.dart';
import 'package:jigjiga_customer/models/order.dart';
import 'package:jigjiga_customer/screens/order_tracking_screen.dart';

OrderDetail _order({
  required String status,
  required DateTime createdAt,
  DateTime? paymentInitiatedAt,
}) {
  return OrderDetail(
    id: 'order-1',
    orderNumber: 'JFD-001',
    status: status,
    totalAmount: 100,
    createdAt: createdAt,
    restaurantName: 'Test Kitchen',
    items: const [],
    deliveryFee: 10,
    subtotal: 90,
    deliveryAddress: 'Zone 4',
    paymentInitiatedAt: paymentInitiatedAt,
  );
}

void main() {
  group('verificationMessageFor', () {
    final reference = DateTime(2026, 1, 1, 12, 0, 0);

    test('0-30s shows the "checking" message', () {
      final order = _order(
        status: 'AWAITING_VERIFICATION',
        createdAt: reference,
      );
      final message = verificationMessageFor(
        order,
        reference.add(const Duration(seconds: 15)),
      );
      expect(message, 'We are checking your eBirr payment.');
    });

    test('30s-2m shows the "safe to leave" message', () {
      final order = _order(
        status: 'AWAITING_VERIFICATION',
        createdAt: reference,
      );
      final message = verificationMessageFor(
        order,
        reference.add(const Duration(seconds: 45)),
      );
      expect(message, 'You can safely leave this screen. We will notify you.');
    });

    test('past 2m shows the "do not pay again" message', () {
      final order = _order(
        status: 'AWAITING_VERIFICATION',
        createdAt: reference,
      );
      final message = verificationMessageFor(
        order,
        reference.add(const Duration(minutes: 3)),
      );
      expect(message, 'Do not pay again. Verification is still in progress.');
    });

    test('uses paymentInitiatedAt over order createdAt when present', () {
      final order = _order(
        status: 'AWAITING_VERIFICATION',
        createdAt: reference.subtract(const Duration(minutes: 10)),
        paymentInitiatedAt: reference,
      );
      final message = verificationMessageFor(
        order,
        reference.add(const Duration(seconds: 10)),
      );
      expect(message, 'We are checking your eBirr payment.');
    });

    test('EXPIRED status shows the refund-recheck message', () {
      final order = _order(status: 'EXPIRED', createdAt: reference);
      final message = verificationMessageFor(
        order,
        reference.add(const Duration(minutes: 40)),
      );
      expect(
        message,
        'If money was deducted, the system will re-check and process a refund if required.',
      );
    });

    test('returns null for statuses with no verification copy', () {
      final order = _order(status: 'CONFIRMED', createdAt: reference);
      final message = verificationMessageFor(order, reference);
      expect(message, isNull);
    });
  });
}
