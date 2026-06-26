import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/order.dart';

class CartNotifier extends Notifier<List<CartItem>> {
  @override
  List<CartItem> build() => [];

  void addItem(CartItem item) {
    final existing = state.where((e) => e.menuItemId == item.menuItemId).firstOrNull;
    if (existing != null) {
      state = [
        for (final e in state)
          if (e.menuItemId == item.menuItemId)
            CartItem(
              menuItemId: e.menuItemId,
              name: e.name,
              unitPrice: e.unitPrice,
              quantity: e.quantity + 1,
            )
          else
            e,
      ];
    } else {
      state = [...state, item];
    }
  }

  void removeItem(String menuItemId) {
    state = state.where((e) => e.menuItemId != menuItemId).toList();
  }

  void decrementItem(String menuItemId) {
    final existing = state.where((e) => e.menuItemId == menuItemId).firstOrNull;
    if (existing == null) return;
    if (existing.quantity <= 1) {
      removeItem(menuItemId);
    } else {
      state = [
        for (final e in state)
          if (e.menuItemId == menuItemId)
            CartItem(
              menuItemId: e.menuItemId,
              name: e.name,
              unitPrice: e.unitPrice,
              quantity: e.quantity - 1,
            )
          else
            e,
      ];
    }
  }

  void clear() => state = [];

  double get subtotal =>
      state.fold(0, (sum, item) => sum + item.totalPrice);
}

final cartProvider = NotifierProvider<CartNotifier, List<CartItem>>(CartNotifier.new);
