import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../models/restaurant.dart';
import '../models/order.dart';
import '../providers/cart_provider.dart';
import '../services/api_client.dart';

final menuProvider = FutureProvider.family<List<MenuCategory>, String>((ref, id) async {
  final dio = ref.watch(apiClientProvider);
  final res = await dio.get('/restaurants/$id/menu');
  return (res.data as List<dynamic>)
      .map((e) => MenuCategory.fromJson(e as Map<String, dynamic>))
      .toList();
});

class RestaurantMenuScreen extends ConsumerWidget {
  final String restaurantId;
  const RestaurantMenuScreen({super.key, required this.restaurantId});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final menuAsync = ref.watch(menuProvider(restaurantId));
    final cartItems = ref.watch(cartProvider).items;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Menu'),
        actions: [
          if (cartItems.isNotEmpty)
            Stack(
              alignment: Alignment.center,
              children: [
                IconButton(
                  icon: const Icon(Icons.shopping_cart),
                  onPressed: () => context.go('/cart'),
                ),
                Positioned(
                  right: 6,
                  top: 6,
                  child: CircleAvatar(
                    radius: 8,
                    backgroundColor: Colors.red,
                    child: Text('${cartItems.length}', style: const TextStyle(fontSize: 10, color: Colors.white)),
                  ),
                ),
              ],
            ),
        ],
      ),
      body: menuAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Error: $e')),
        data: (categories) => ListView.builder(
          itemCount: categories.length,
          itemBuilder: (context, i) {
            final cat = categories[i];
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                  child: Text(cat.name, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
                ),
                ...cat.menuItems.where((m) => m.isAvailable).map((item) {
                  final inCart = cartItems.where((c) => c.menuItemId == item.id).firstOrNull;
                  return ListTile(
                    title: Text(item.name),
                    subtitle: item.description != null ? Text(item.description!) : null,
                    trailing: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text('ETB ${item.price.toStringAsFixed(0)}',
                            style: const TextStyle(fontWeight: FontWeight.bold)),
                        const SizedBox(width: 8),
                        if (inCart != null) ...[
                          IconButton(
                            icon: const Icon(Icons.remove_circle_outline),
                            onPressed: () => ref.read(cartProvider.notifier).decrementItem(item.id),
                          ),
                          Text('${inCart.quantity}'),
                        ],
                        IconButton(
                          icon: const Icon(Icons.add_circle_outline),
                          onPressed: () => ref.read(cartProvider.notifier).addItem(
                            CartItem(menuItemId: item.id, name: item.name, unitPrice: item.price),
                            restaurantId,
                          ),
                        ),
                      ],
                    ),
                  );
                }),
                const Divider(),
              ],
            );
          },
        ),
      ),
      bottomNavigationBar: cartItems.isNotEmpty
          ? Padding(
              padding: const EdgeInsets.all(16),
              child: FilledButton(
                onPressed: () => context.go('/cart'),
                child: Text('View Cart (${cartItems.length} items)'),
              ),
            )
          : null,
    );
  }
}
