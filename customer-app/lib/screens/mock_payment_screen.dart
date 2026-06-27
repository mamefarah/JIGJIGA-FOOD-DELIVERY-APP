// DEMO/DEBUG ONLY — This screen simulates the eBirr payment flow for internal
// testing. It is shown when approvedUrl contains 'mock-ebirr.local', which the
// MockEbirrAdapter returns. Do NOT ship this flow to production.
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

class MockPaymentScreen extends StatefulWidget {
  final String orderId;
  final String approvedUrl;

  const MockPaymentScreen({
    super.key,
    required this.orderId,
    required this.approvedUrl,
  });

  @override
  State<MockPaymentScreen> createState() => _MockPaymentScreenState();
}

class _MockPaymentScreenState extends State<MockPaymentScreen> {
  _Phase _phase = _Phase.processing;

  @override
  void initState() {
    super.initState();
    _simulatePayment();
  }

  Future<void> _simulatePayment() async {
    // DEMO: backend verification worker confirms PAID within ~5s
    await Future.delayed(const Duration(seconds: 5));
    if (!mounted) return;
    setState(() => _phase = _Phase.success);
    await Future.delayed(const Duration(seconds: 2));
    if (!mounted) return;
    context.go('/orders/${widget.orderId}/tracking');
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF5F5F5),
      appBar: AppBar(
        title: const Text('eBirr Payment'),
        automaticallyImplyLeading: false,
      ),
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              // DEMO badge
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                decoration: BoxDecoration(
                  color: Colors.orange.shade100,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: Colors.orange.shade400),
                ),
                child: const Text(
                  'DEMO / INTERNAL TEST',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.bold,
                    color: Colors.deepOrange,
                  ),
                ),
              ),
              const SizedBox(height: 32),
              if (_phase == _Phase.processing) ...[
                const CircularProgressIndicator(),
                const SizedBox(height: 24),
                const Text(
                  'Simulating eBirr payment...',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w500),
                ),
                const SizedBox(height: 8),
                Text(
                  'Ref: ${Uri.parse(widget.approvedUrl).queryParameters['ref'] ?? 'MOCK'}',
                  style: const TextStyle(fontSize: 12, color: Colors.grey),
                ),
                const SizedBox(height: 16),
                const Text(
                  'In production this screen would open the real eBirr app.\n'
                  'The backend verifies payment independently — do not trust this redirect.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 11, color: Colors.grey),
                ),
              ] else ...[
                const Icon(Icons.check_circle, color: Colors.green, size: 72),
                const SizedBox(height: 24),
                const Text(
                  'Payment Confirmed (Mock)',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: Colors.green),
                ),
                const SizedBox(height: 8),
                const Text(
                  'Navigating to order tracking...',
                  style: TextStyle(fontSize: 13, color: Colors.grey),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

enum _Phase { processing, success }
