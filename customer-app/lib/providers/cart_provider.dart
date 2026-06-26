import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/order.dart';

class CartState {
  final List<CartItem> items;
  final String? restaurantId;

  const CartState({this.items = const [], this.restaurantId});

  CartState copyWith({List<CartItem>? items, String? restaurantId}) =>
      CartState(items: items ?? this.items, restaurantId: restaurantId ?? this.restaurantId);
}

class CartNotifier extends Notifier<CartState> {
  @override
  CartState build() => const CartState();

  void addItem(CartItem item, String restaurantId) {
    // Clear cart if switching restaurants
    final current = state;
    if (current.restaurantId != null && current.restaurantId != restaurantId) {
      state = CartState(items: [item], restaurantId: restaurantId);
      return;
    }
    final existing = current.items.where((e) => e.menuItemId == item.menuItemId).firstOrNull;
    if (existing != null) {
      state = current.copyWith(
        items: [
          for (final e in current.items)
            if (e.menuItemId == item.menuItemId)
              CartItem(menuItemId: e.menuItemId, name: e.name, unitPrice: e.unitPrice, quantity: e.quantity + 1)
            else
              e,
        ],
        restaurantId: restaurantId,
      );
    } else {
      state = current.copyWith(items: [...current.items, item], restaurantId: restaurantId);
    }
  }

  void removeItem(String menuItemId) {
    state = state.copyWith(items: state.items.where((e) => e.menuItemId != menuItemId).toList());
  }

  void decrementItem(String menuItemId) {
    final existing = state.items.where((e) => e.menuItemId == menuItemId).firstOrNull;
    if (existing == null) return;
    if (existing.quantity <= 1) {
      removeItem(menuItemId);
    } else {
      state = state.copyWith(
        items: [
          for (final e in state.items)
            if (e.menuItemId == menuItemId)
              CartItem(menuItemId: e.menuItemId, name: e.name, unitPrice: e.unitPrice, quantity: e.quantity - 1)
            else
              e,
        ],
      );
    }
  }

  void clear() => state = const CartState();

  List<CartItem> get items => state.items;
  String? get restaurantId => state.restaurantId;
  double get subtotal => state.items.fold(0, (sum, item) => sum + item.totalPrice);
}

final cartProvider = NotifierProvider<CartNotifier, CartState>(CartNotifier.new);
